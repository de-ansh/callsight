"""Workspace invitation acceptance and platform-admin session authorization."""

from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Request, Response

from . import auth, store
from .config import Settings
from .deps import database_url
from .schemas import InvitationAcceptRequest

router = APIRouter(include_in_schema=False)


@router.post("/auth/invitations/accept")
def accept_invitation(body: InvitationAcceptRequest, response: Response) -> dict[str, bool]:
    settings = Settings.from_env()
    with store.connect(database_url(settings)) as conn:
        invitation = store.accept_workspace_invitation(conn, auth.hash_key(body.token))
        if invitation is None:
            raise HTTPException(status_code=400, detail="This invitation is invalid, expired, or already used")
        email = invitation["email"]
        org_id = invitation["org_id"]
        store.platform_audit(conn, email, "invitation.accept", str(invitation["id"]), {
            "org_id": str(org_id), "email": email, "role": invitation["role"],
        })
    response.headers["Cache-Control"] = "no-store"
    return {"accepted": True}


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
