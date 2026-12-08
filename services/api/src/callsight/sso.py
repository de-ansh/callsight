"""Single sign-on with any OpenID Connect provider (Google Workspace, Microsoft Entra ID, Okta, Auth0,
Keycloak, Authentik, ...).

Authorization-code flow with PKCE, done by Authlib: it checks state and nonce and validates the ID
token's signature (against the provider's published keys), issuer, audience and expiry. Who may
sign in is decided here: a *verified* email whose domain an admin linked to an organization
(`python -m callsight.admin allow-domain`). The session is a signed cookie; API keys keep working.
"""

from __future__ import annotations

import logging
from urllib.parse import quote

from authlib.integrations.starlette_client import OAuth, OAuthError
from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import RedirectResponse, Response

from . import auth, store
from .config import GOOGLE_ISSUER, Settings
from .mailer import enabled as email_enabled

log = logging.getLogger("callsight.sso")
SESSION_KEY = "session_token"
SESSION_HOURS = 8
router = APIRouter(include_in_schema=False)
_clients: dict[tuple[str, str], OAuth] = {}


def enabled(settings: Settings) -> bool:
    return bool(settings.oidc_issuer and settings.oidc_client_id)


def _client(settings: Settings):
    key = (settings.oidc_issuer, settings.oidc_client_id)
    if key not in _clients:
        oauth = OAuth()
        oauth.register(
            "oidc",
            server_metadata_url=f"{settings.oidc_issuer}/.well-known/openid-configuration",
            client_id=settings.oidc_client_id,
            client_secret=settings.oidc_client_secret,
            client_kwargs={"scope": "openid email profile", "code_challenge_method": "S256"},
        )
        _clients[key] = oauth
    return _clients[key].oidc


def _back_to_ui(error: str | None = None) -> RedirectResponse:
    return RedirectResponse("/#/signin" + (f"?error={quote(error)}" if error else ""), status_code=303)


def session_principal(request: Request) -> auth.Principal | None:
    """The signed-in user's organization, if the session is valid and their domain is still allowed."""
    token = (request.scope.get("session") or {}).get(SESSION_KEY)
    if not token:
        return None
    settings = Settings.from_env()
    with store.connect(settings.database_url) as conn:
        return auth.browser_principal(conn, token=token)


def _replace_session(request: Request, conn, org_id, **identity) -> None:
    old = request.session.get(SESSION_KEY)
    if old:
        auth.end_browser_session(conn, old)
    old_platform = request.session.get("platform_session")
    if old_platform:
        auth.end_platform_session(conn, old_platform)
    token = auth.start_browser_session(conn, org_id, SESSION_HOURS, **identity)
    request.session.clear()
    request.session[SESSION_KEY] = token


@router.post("/auth/key", status_code=204)
def sign_in_with_key(request: Request) -> Response:
    settings = Settings.from_env()
    if not settings.database_url:
        raise HTTPException(status_code=503, detail="Browser sessions require a database")
    if request.headers.get("x-callsight-csrf") != "1":
        raise HTTPException(status_code=403, detail="Missing X-Callsight-CSRF header")
    header = request.headers.get("authorization", "")
    key = header[7:].strip() if header.lower().startswith("bearer ") else ""
    if not key:
        raise HTTPException(status_code=401, detail="Enter a valid workspace API key")
    with store.connect(settings.database_url) as conn:
        principal = auth.principal_for_key(conn, key)
        if principal is None:
            raise HTTPException(status_code=401, detail="Invalid, expired, or revoked API key")
        if principal.purpose != "workspace":
            raise HTTPException(status_code=403, detail="This integration key cannot sign in to the workspace")
        _replace_session(request, conn, principal.org_id, key_id=principal.key_id)
    return Response(status_code=204)


@router.get("/auth/config")
def config() -> dict:
    settings = Settings.from_env()
    return {
        "sso": enabled(settings), "google": settings.oidc_issuer == GOOGLE_ISSUER,
        "email": email_enabled(settings) and bool(settings.database_url),
    }


@router.get("/auth/login")
async def login(request: Request):
    settings = Settings.from_env()
    if not enabled(settings):
        raise HTTPException(status_code=404, detail="Single sign-on is not configured")
    return await _client(settings).authorize_redirect(request, f"{settings.public_url}/auth/callback")


@router.get("/auth/callback")
async def callback(request: Request):
    settings = Settings.from_env()
    if not enabled(settings):
        raise HTTPException(status_code=404, detail="Single sign-on is not configured")
    try:
        token = await _client(settings).authorize_access_token(request)
    except OAuthError as exc:
        log.warning("sign-in failed: %s", exc.error)
        return _back_to_ui("Sign-in failed or was cancelled. Please try again.")
    claims = token.get("userinfo") or {}
    email = str(claims.get("email") or "").strip().lower()
    if not email or claims.get("email_verified") is not True:
        return _back_to_ui("Your identity provider did not confirm a verified email address.")
    with store.connect(settings.database_url) as conn:
        org_id = auth.org_for_email(conn, email)
        if org_id is None:
            memberships = store.workspace_memberships(conn, email)
            if len(memberships) == 1:
                org_id = memberships[0]["org_id"]
        if org_id is None:
            log.info("sign-in refused for %s: domain not allowed", email)
            return _back_to_ui(
                "This account is not allowed to sign in to a workspace. Ask an administrator for an invitation."
            )
        store.audit(conn, org_id, f"user:{email}", "user.sign_in", email)
        _replace_session(request, conn, org_id, email=email)
    return RedirectResponse("/", status_code=303)


@router.post("/auth/logout", status_code=204)
def logout(request: Request) -> Response:
    token = request.session.get(SESSION_KEY)
    platform_token = request.session.get("platform_session")
    if token or platform_token:
        if request.headers.get("x-callsight-csrf") != "1":
            raise HTTPException(status_code=403, detail="Missing X-Callsight-CSRF header")
        settings = Settings.from_env()
        with store.connect(settings.database_url) as conn:
            if token:
                auth.end_browser_session(conn, token)
            if platform_token:
                auth.end_platform_session(conn, platform_token)
    request.session.clear()
    return Response(status_code=204)
