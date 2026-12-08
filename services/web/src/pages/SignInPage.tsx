import { useEffect, useState, type FormEvent } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { apiUrl } from "../api/client";
import { api } from "../api/endpoints";
import replayCueMark from "../assets/replaycue-mark.svg?no-inline";
import { useAuth } from "../context/AuthContext";
import type { AuthConfig } from "../types/api";

export function SignInPage() {
  const { me, authError, signInWithKey, clearAuthError } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();

  const [ssoConfig, setSsoConfig] = useState<AuthConfig>({ sso: false, google: false });
  const [keyInput, setKeyInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [urlError, setUrlError] = useState<string | null>(null);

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
      navigate("/", { replace: true });
    }
  }, [me, navigate]);

  useEffect(() => {
    void api.authConfig().then(setSsoConfig);
  }, []);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setUrlError(null);
    clearAuthError();
    setBusy(true);
    try {
      await signInWithKey(keyInput);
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
            <div className="divider-text">Or use an API key</div>
          </>
        )}
        <form onSubmit={handleSubmit}>
          <label htmlFor="apikey">{ssoConfig.sso ? "API key" : "API key"}</label>
          <input
            type="text"
            id="apikey"
            autoComplete="off"
            spellCheck={false}
            placeholder="cs_…"
            value={keyInput}
            onChange={(e) => setKeyInput(e.target.value)}
            autoFocus={!ssoConfig.sso}
          />
          <p className="help">Ask your organization administrator for an API key.</p>
          <div style={{ marginTop: 14 }}>
            <button
              className={ssoConfig.sso ? "btn" : "btn primary"}
              style={{ width: "100%" }}
              type="submit"
              disabled={busy}
            >
              Continue with key
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}
