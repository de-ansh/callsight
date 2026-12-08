import { useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { api } from "../api/endpoints";
import { useAuth } from "../context/AuthContext";

export function EmailLinkPage({ invitation = false }: { invitation?: boolean }) {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const { refreshMe } = useAuth();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const token = searchParams.get("token") ?? "";

  async function continueWithLink() {
    if (!token || busy) return;
    setBusy(true);
    setError("");
    try {
      const result = invitation
        ? await api.acceptInvitation(token)
        : await api.verifyEmailLogin(token);
      await refreshMe();
      navigate(result.super_admin ? "/platform" : "/", { replace: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : "This link could not be used. Request a new one.");
      setBusy(false);
    }
  }

  return (
    <div className="signin-wrap">
      <section className="panel signin-card">
        <h1 style={{ textAlign: "center", fontSize: 21, marginBottom: 10 }}>
          {invitation ? "Accept your ReplayCue invitation" : "Sign in to ReplayCue"}
        </h1>
        <p className="help" style={{ textAlign: "center" }}>
          {invitation
            ? "Accepting will add this email address to the invited workspace."
            : "Continue to your workspace using this one-time email link."}
        </p>
        {error && <p className="error" role="alert">{error}</p>}
        {!token && <p className="error" role="alert">This link is missing its token. Request a new email link.</p>}
        <button className="btn primary" style={{ width: "100%", marginTop: 12 }} type="button"
          onClick={() => void continueWithLink()} disabled={!token || busy}>
          {busy ? "Checking link…" : invitation ? "Accept invitation" : "Continue to ReplayCue"}
        </button>
        <button className="btn" style={{ width: "100%", marginTop: 8 }} type="button"
          onClick={() => navigate("/signin", { replace: true })}>
          Back to sign in
        </button>
      </section>
    </div>
  );
}
