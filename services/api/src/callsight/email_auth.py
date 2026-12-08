"""Passwordless, invitation-only browser access using short-lived email links."""

from __future__ import annotations

import logging
import secrets

from fastapi import APIRouter, Depends, HTTPException, Request, Response

from . import auth, mailer, store
from .config import Settings
from .deps import database_url
from .schemas import EmailLoginRequest, EmailTokenRequest

log = logging.getLogger("callsight.email_auth")
router = APIRouter(include_in_schema=False)


def _generic_message() -> dict[str, str]:
    return {"message": "If this address has access, a sign-in link will be sent."}


@router.post("/auth/email/request")
def request_email_login(body: EmailLoginRequest) -> dict[str, str]:
    settings = Settings.from_env()
    try:
        email = auth.normalize_email(body.email)
    except ValueError:
        return _generic_message()
    if not mailer.enabled(settings) or not settings.database_url:
        return _generic_message()

    deliveries: list[tuple[str, str]] = []
    tokens_to_revoke: list[str] = []
    with store.connect(database_url(settings)) as conn:
        if not store.can_send_email_login(conn, email):
            return _generic_message()
        targets = store.workspace_memberships(conn, email)
        mapped_org = auth.org_for_email(conn, email)
        if mapped_org and all(item["org_id"] != mapped_org for item in targets):
            org = conn.execute("SELECT name FROM orgs WHERE id = %s", (mapped_org,)).fetchone()
            if org:
                targets.append({"org_id": mapped_org, "name": org["name"], "role": "member"})
        is_platform_admin = email in settings.super_admin_emails
        for target in targets:
            token = secrets.token_urlsafe(32)
            token_hash = auth.hash_key(token)
            tokens_to_revoke.append(token_hash)
            store.create_email_login_token(conn, email, target["org_id"], False, token_hash)
            url = f"{settings.public_url}/#/email-verify?token={token}"
            deliveries.append((target["name"], url))
        if is_platform_admin:
            token = secrets.token_urlsafe(32)
            token_hash = auth.hash_key(token)
            tokens_to_revoke.append(token_hash)
            store.create_email_login_token(conn, email, None, True, token_hash)
            url = f"{settings.public_url}/#/email-verify?token={token}"
            deliveries.append(("ReplayCue platform administration", url))

    if deliveries:
        links = "\n\n".join(f"{workspace}: {url}" for workspace, url in deliveries)
        text = (
            f"Use one of these one-time links to sign in:\n\n{links}\n\n"
            "Each link expires in 15 minutes and works once. If you did not request this email, ignore it."
        )
        try:
            mailer.send(settings, email, "Your ReplayCue sign-in links", text)
        except mailer.EmailUnavailable:
            log.error("Could not deliver an email sign-in link")
            with store.connect(database_url(settings)) as conn:
                for token_hash in tokens_to_revoke:
                    store.revoke_email_login_token(conn, token_hash)
    return _generic_message()


@router.post("/auth/email/verify")
def verify_email_login(body: EmailTokenRequest, request: Request, response: Response) -> dict[str, bool]:
    settings = Settings.from_env()
    token_hash = auth.hash_key(body.token)
    denied: tuple[int, str] | None = None
    is_super_admin = False
    with store.connect(database_url(settings)) as conn:
        token = store.consume_email_login_token(conn, token_hash)
        if token is None:
            raise HTTPException(status_code=400, detail="This sign-in link is invalid, expired, or already used")
        email = token["email"]
        if token["platform_admin"]:
            if email not in settings.super_admin_emails:
                denied = (403, "Platform administrator access has been removed")
            else:
                from .sso import SESSION_KEY

                old_workspace = request.session.get(SESSION_KEY)
                if old_workspace:
                    auth.end_browser_session(conn, old_workspace)
                old_platform = request.session.get("platform_session")
                if old_platform:
                    auth.end_platform_session(conn, old_platform)
                platform_token = auth.start_platform_session(conn, email, 8)
                request.session.clear()
                request.session["platform_session"] = platform_token
                store.platform_audit(conn, email, "admin.sign_in", email)
                is_super_admin = True
        else:
            org_id = token["org_id"]
            member_role = store.workspace_member_role(conn, org_id, email)
            domain_org = auth.org_for_email(conn, email)
            if member_role is None and domain_org != org_id:
                denied = (403, "Your workspace access has been removed")
            else:
                store.audit(conn, org_id, f"user:{email}", "user.sign_in", email, {"method": "email"})
                from .sso import _replace_session

                _replace_session(request, conn, org_id, email=email)
    if denied:
        raise HTTPException(status_code=denied[0], detail=denied[1])
    response.headers["Cache-Control"] = "no-store"
    return {"super_admin": is_super_admin}


@router.post("/auth/invitations/accept")
def accept_invitation(body: EmailTokenRequest, request: Request, response: Response) -> dict[str, bool]:
    settings = Settings.from_env()
    with store.connect(database_url(settings)) as conn:
        invitation = store.accept_workspace_invitation(conn, auth.hash_key(body.token))
        if invitation is None:
            raise HTTPException(status_code=400, detail="This invitation is invalid, expired, or already used")
        email = invitation["email"]
        org_id = invitation["org_id"]
        store.audit(conn, org_id, f"user:{email}", "user.sign_in", email, {"method": "invitation"})
        store.platform_audit(conn, email, "invitation.accept", str(invitation["id"]), {
            "org_id": str(org_id), "email": email, "role": invitation["role"],
        })
        from .sso import _replace_session

        _replace_session(request, conn, org_id, email=email)
    response.headers["Cache-Control"] = "no-store"
    return {"super_admin": False}


def require_platform_admin(request: Request) -> str:
    settings = Settings.from_env()
    token = request.session.get("platform_session")
    if not token or not settings.database_url:
        raise HTTPException(status_code=401, detail="Platform administrator sign-in required")
    with store.connect(database_url(settings)) as conn:
        email = auth.platform_session_email(conn, token)
    if not email or email not in settings.super_admin_emails:
        raise HTTPException(status_code=401, detail="Platform administrator sign-in required")
    if request.method not in {"GET", "HEAD", "OPTIONS"} and request.headers.get("x-callsight-csrf") != "1":
        raise HTTPException(status_code=403, detail="Missing X-Callsight-CSRF header")
    return email


@router.get("/auth/platform-me")
def platform_me(response: Response, email: str = Depends(require_platform_admin)) -> dict:
    response.headers["Cache-Control"] = "no-store"
    return {
        "actor": f"superadmin:{email}", "org_id": None, "admin": True,
        "super_admin": True, "semantic_search": False,
    }
