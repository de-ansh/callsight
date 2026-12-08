"""Platform administration: organizations, invitations and platform audit."""

from __future__ import annotations

import secrets
from uuid import UUID

import psycopg
from fastapi import APIRouter, Depends, HTTPException, Query

from .. import auth, mailer, store
from ..config import Settings
from ..deps import database_url
from ..email_auth import require_platform_admin
from ..schemas import PlatformInvitationCreate, PlatformOrgCreate

router = APIRouter(prefix="/v1/platform", tags=["platform administration"])


@router.get("/orgs")
def list_orgs(actor: str = Depends(require_platform_admin)) -> list[dict]:
    settings = Settings.from_env()
    with store.connect(database_url(settings)) as conn:
        return store.platform_orgs(conn)


@router.post("/orgs", status_code=201)
def create_org(body: PlatformOrgCreate, actor: str = Depends(require_platform_admin)) -> dict:
    settings = Settings.from_env()
    with store.connect(database_url(settings)) as conn:
        org = store.create_platform_org(conn, body.name.strip())
        if org is None:
            raise HTTPException(status_code=409, detail="A workspace already uses that name")
        store.platform_audit(conn, actor, "workspace.create", str(org["id"]), {"name": org["name"]})
        return org


@router.get("/invitations")
def list_invitations(org_id: UUID, actor: str = Depends(require_platform_admin)) -> list[dict]:
    settings = Settings.from_env()
    with store.connect(database_url(settings)) as conn:
        return store.platform_invitations(conn, org_id)


@router.post("/invitations", status_code=201)
def create_invitation(body: PlatformInvitationCreate, actor: str = Depends(require_platform_admin)) -> dict:
    settings = Settings.from_env()
    if not mailer.enabled(settings):
        raise HTTPException(status_code=503, detail="Configure SMTP delivery before inviting people")
    try:
        email = auth.normalize_email(body.email)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail="Enter a valid email address") from exc

    token = secrets.token_urlsafe(32)
    try:
        with store.connect(database_url(settings)) as conn:
            if not conn.execute("SELECT 1 FROM orgs WHERE id = %s", (body.org_id,)).fetchone():
                raise HTTPException(status_code=404, detail="Workspace not found")
            if store.workspace_member_role(conn, body.org_id, email):
                raise HTTPException(status_code=409, detail="This person already belongs to the workspace")
            invitation = store.create_workspace_invitation(
                conn, body.org_id, email, body.role, auth.hash_key(token), actor,
            )
            org_name = conn.execute("SELECT name FROM orgs WHERE id = %s", (body.org_id,)).fetchone()["name"]
            store.platform_audit(conn, actor, "invitation.create", str(invitation["id"]), {
                "org_id": str(body.org_id), "email": email, "role": body.role,
            })
    except psycopg.errors.UniqueViolation as exc:
        raise HTTPException(status_code=409, detail="An active invitation already exists for this email") from exc

    invite_url = f"{settings.public_url}/#/accept-invitation?token={token}"
    text = (
        f"You have been invited to join {org_name} on ReplayCue as a {body.role}.\n\n"
        f"Accept the invitation: {invite_url}\n\n"
        "The link expires in 7 days and can only be used once. If you were not expecting this invitation, ignore this email."
    )
    try:
        mailer.send(settings, email, f"You are invited to {org_name} on ReplayCue", text)
    except mailer.EmailUnavailable as exc:
        with store.connect(database_url(settings)) as conn:
            store.revoke_workspace_invitation(conn, invitation["id"], actor)
            store.platform_audit(conn, actor, "invitation.delivery_failed", str(invitation["id"]), {"email": email})
        raise HTTPException(status_code=503, detail="Invitation email could not be delivered") from exc
    return {"id": invitation["id"], "email": email, "role": body.role, "expires_at": invitation["expires_at"]}


@router.delete("/invitations/{invitation_id}", status_code=204)
def revoke_invitation(invitation_id: UUID, actor: str = Depends(require_platform_admin)) -> None:
    settings = Settings.from_env()
    with store.connect(database_url(settings)) as conn:
        invitation = store.revoke_workspace_invitation(conn, invitation_id, actor)
        if invitation is None:
            raise HTTPException(status_code=404, detail="No pending invitation found")
        store.platform_audit(conn, actor, "invitation.revoke", str(invitation_id), {"email": invitation["email"]})


@router.get("/audit")
def list_platform_audit(
    limit: int = Query(100, ge=1, le=200), actor: str = Depends(require_platform_admin),
) -> list[dict]:
    settings = Settings.from_env()
    with store.connect(database_url(settings)) as conn:
        return store.platform_audit_entries(conn, limit)
