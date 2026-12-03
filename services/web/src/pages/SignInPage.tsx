import { useEffect, useState, type FormEvent } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { apiUrl } from "../api/client";
import { api } from "../api/endpoints";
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
      // Clear error from URL bar after capturing it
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
    <section className="panel narrow" style={{ margin: "40px auto" }}>
      <h1 style={{ marginBottom: 12 }}>Sign in to Callsight</h1>
      {reason && <p className="error">{reason}</p>}
      {ssoConfig.sso && (
        <>
          <a className="btn primary" href={apiUrl("/auth/login")} style={{ display: "inline-block" }}>
            {ssoConfig.google ? "Sign in with Google" : "Sign in with SSO"}
          </a>
          <p className="help">
            Use your company account. Your email domain must be enabled by an administrator.
          </p>
        </>
      )}
      <form onSubmit={handleSubmit}>
        <label htmlFor="apikey">{ssoConfig.sso ? "Or use an API key" : "API key"}</label>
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
        <p className="help">
          Ask your administrator for a key, or create one with{" "}
          <code>{"python -m callsight.admin create-key --org <name> --name <you>"}</code>.
        </p>
        <div style={{ marginTop: 12 }}>
          <button className={ssoConfig.sso ? "btn" : "btn primary"} type="submit" disabled={busy}>
            Continue with key
          </button>
        </div>
      </form>
    </section>
  );
}
