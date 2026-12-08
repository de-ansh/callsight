import { useEffect, useState, type FormEvent } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { apiUrl } from "../api/client";
import { api } from "../api/endpoints";
import replayCueMark from "../assets/replaycue-mark.svg?no-inline";
import { useAuth } from "../context/AuthContext";
import type { AuthConfig } from "../types/api";

export function SignInPage() {
  const { me, authError, requestEmailLogin, clearAuthError } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();

  const [ssoConfig, setSsoConfig] = useState<AuthConfig>({ sso: false, google: false, email: false });
  const [emailInput, setEmailInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [urlError, setUrlError] = useState<string | null>(null);
  const [linkSent, setLinkSent] = useState(false);

  useEffect(() => {
    const err = searchParams.get("error");
    if (err) {
      setUrlError(err);
      const next = new URLSearchParams(searchParams);
      next.delete("error");
      setSearchParams(next, { replace: true });
    }
  }, [searchParams, setSearchParams]);

  useEffect(() => {
    if (me) {
      navigate(me.super_admin ? "/platform" : "/", { replace: true });
    }
  }, [me, navigate]);

  useEffect(() => {
    void api.authConfig().then(setSsoConfig);
  }, []);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setUrlError(null);
    setLinkSent(false);
    clearAuthError();
    setBusy(true);
    try {
      await requestEmailLogin(emailInput);
      setLinkSent(true);
    } catch {
      // The auth provider exposes a user-safe error message through authError.
    } finally {
      setBusy(false);
    }
  };

  const reason = urlError || authError;

  return (
    <div className="signin-wrap">
      <section className="panel signin-card">
        <img className="signin-emblem" src={replayCueMark} alt="" width="44" height="44" />
        <h1 style={{ textAlign: "center", fontSize: 21, marginBottom: 14 }}>Sign in to ReplayCue</h1>
        {reason && (
          <p className="error" style={{ textAlign: "center" }}>
            {reason}
          </p>
        )}
        {ssoConfig.sso && (
          <>
            <a className="btn primary" href={apiUrl("/auth/login")} style={{ width: "100%" }}>
              {ssoConfig.google ? "Sign in with Google" : "Sign in with SSO"}
            </a>
            <p className="help" style={{ textAlign: "center" }}>
              Use your company account. Your email domain must be enabled by an administrator.
            </p>
            {ssoConfig.email && <div className="divider-text">Or get a sign-in link by email</div>}
          </>
        )}
        {ssoConfig.email ? (
          <form onSubmit={handleSubmit}>
            <label htmlFor="login-email">Work email</label>
            <input
              type="email"
              id="login-email"
              autoComplete="email"
              placeholder="you@company.com"
              value={emailInput}
              onChange={(e) => setEmailInput(e.target.value)}
              autoFocus={!ssoConfig.sso}
              required
            />
            <p className="help">We’ll email a one-time sign-in link if this address is allowed.</p>
            <div style={{ marginTop: 14 }}>
              <button className={ssoConfig.sso ? "btn" : "btn primary"} style={{ width: "100%" }}
                type="submit" disabled={busy || !emailInput.trim()}>
                {busy ? "Sending…" : "Email me a sign-in link"}
              </button>
            </div>
            {linkSent && <p className="success" role="status">If this address has access, a sign-in link will be sent.</p>}
          </form>
        ) : !ssoConfig.sso ? (
          <p className="help" role="status">Sign-in is not configured yet. Ask your ReplayCue administrator to enable email delivery or SSO.</p>
        ) : null}
      </section>
    </div>
  );
}
