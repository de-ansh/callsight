import { useEffect, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { apiUrl } from "../api/client";
import { api } from "../api/endpoints";
import replayCueMark from "../assets/replaycue-mark.svg?no-inline";
import { useAuth } from "../context/AuthContext";
import type { AuthConfig } from "../types/api";

export function SignInPage() {
  const { me, authError } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  const [ssoConfig, setSsoConfig] = useState<AuthConfig>({ sso: false, google: false });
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
    if (me) navigate(me.super_admin ? "/platform" : "/", { replace: true });
  }, [me, navigate]);

  useEffect(() => {
    void api.authConfig().then(setSsoConfig);
  }, []);

  const reason = urlError || authError;

  return (
    <div className="signin-wrap">
      <section className="panel signin-card">
        <img className="signin-emblem" src={replayCueMark} alt="" width="44" height="44" />
        <h1 style={{ textAlign: "center", fontSize: 21, marginBottom: 14 }}>Sign in to ReplayCue</h1>
        {reason && <p className="error" style={{ textAlign: "center" }}>{reason}</p>}
        {ssoConfig.sso ? (
          <>
            <a className="btn primary" href={apiUrl("/auth/login")} style={{ width: "100%" }}>
              {ssoConfig.google ? "Sign in with Google" : "Sign in with SSO"}
            </a>
            <p className="help" style={{ textAlign: "center" }}>
              Use the Google account address that received your workspace invitation.
            </p>
          </>
        ) : (
          <p className="help" role="status">Google sign-in is not configured. Ask your ReplayCue administrator for help.</p>
        )}
      </section>
    </div>
  );
}
