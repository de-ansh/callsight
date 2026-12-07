import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { AuthError, clearLegacyKey } from "../api/client";
import { api } from "../api/endpoints";
import type { AuthMe } from "../types/api";

interface AuthContextValue {
  me: AuthMe | null;
  version: string;
  loading: boolean;
  authError: string | null;
  signInWithKey: (key: string) => Promise<void>;
  signOut: () => Promise<boolean>;
  handleAuthError: (err: unknown) => boolean;
  clearAuthError: () => void;
  refreshMe: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [me, setMe] = useState<AuthMe | null>(null);
  const [version, setVersion] = useState("");
  const [loading, setLoading] = useState(true);
  const [authError, setAuthError] = useState<string | null>(null);

  const refreshMe = useCallback(async () => {
    setLoading(true);
    try {
      const profile = await api.me();
      setMe(profile);
      setAuthError(null);
    } catch (err) {
      setMe(null);
      if (err instanceof AuthError) {
        setAuthError(null);
      } else {
        setAuthError(err instanceof Error ? err.message : "Unable to verify session");
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    clearLegacyKey();
    void refreshMe();
    api
      .health()
      .then((h) => setVersion(`v${h.version}`))
      .catch(() => {});
  }, [refreshMe]);

  const signInWithKey = useCallback(
    async (key: string) => {
      try {
        await api.signInWithKey(key.trim());
        await refreshMe();
      } catch (err) {
        setAuthError(err instanceof AuthError ? "Invalid, expired, or revoked API key." :
          err instanceof Error ? err.message : "Could not sign in.");
      }
    },
    [refreshMe],
  );

  const signOut = useCallback(async () => {
    try {
      await api.logout();
    } catch (err) {
      if (!(err instanceof AuthError)) {
        setAuthError("Could not sign out. Please try again.");
        return false;
      }
    }
    clearLegacyKey();
    setMe(null);
    setAuthError(null);
    return true;
  }, []);

  const handleAuthError = useCallback((err: unknown): boolean => {
    if (err instanceof AuthError) {
      setMe(null);
      setAuthError(err.message);
      return true;
    }
    return false;
  }, []);

  const clearAuthError = useCallback(() => setAuthError(null), []);

  return (
    <AuthContext.Provider
      value={{
        me,
        version,
        loading,
        authError,
        signInWithKey,
        signOut,
        handleAuthError,
        clearAuthError,
        refreshMe,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside AuthProvider");
  return ctx;
}
