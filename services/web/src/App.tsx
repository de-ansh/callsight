import type { ReactNode } from "react";
import { HashRouter, Navigate, Route, Routes } from "react-router-dom";
import { Layout } from "./components/Layout";
import { AuthProvider, useAuth } from "./context/AuthContext";
import { AuditPage } from "./pages/AuditPage";
import { CallDetailPage } from "./pages/CallDetailPage";
import { CallsPage } from "./pages/CallsPage";
import { DealDetailPage } from "./pages/DealDetailPage";
import { DealsPage } from "./pages/DealsPage";
import { ImportsPage } from "./pages/ImportsPage";
import { EmailLinkPage } from "./pages/EmailLinkPage";
import { OverviewPage } from "./pages/OverviewPage";
import { PlatformAdminPage } from "./pages/PlatformAdminPage";
import { ReviewInboxPage } from "./pages/ReviewInboxPage";
import { SettingsPage } from "./pages/SettingsPage";
import { SignInPage } from "./pages/SignInPage";
import { TrendsPage } from "./pages/TrendsPage";

function RequireAuth({ children }: { children: ReactNode }) {
  const { me, loading } = useAuth();
  if (loading) return <p className="meta">Loading…</p>;
  if (!me) return <Navigate to="/signin" replace />;
  if (me.super_admin) return <Navigate to="/platform" replace />;
  return <>{children}</>;
}

function RequirePlatformAdmin({ children }: { children: ReactNode }) {
  const { me, loading } = useAuth();
  if (loading) return <p className="meta">Loading…</p>;
  if (!me) return <Navigate to="/signin" replace />;
  if (!me.super_admin) return <Navigate to="/overview" replace />;
  return <>{children}</>;
}

export function AppRoutes() {
  return (
    <Layout>
      <Routes>
        <Route path="/signin" element={<SignInPage />} />
        <Route path="/email-verify" element={<EmailLinkPage />} />
        <Route path="/accept-invitation" element={<EmailLinkPage invitation />} />
        <Route path="/platform" element={<RequirePlatformAdmin><PlatformAdminPage /></RequirePlatformAdmin>} />
        <Route
          path="/"
          element={
            <RequireAuth>
              <CallsPage />
            </RequireAuth>
          }
        />
        <Route path="/overview" element={<RequireAuth><OverviewPage /></RequireAuth>} />
        <Route path="/reviews" element={<RequireAuth><ReviewInboxPage /></RequireAuth>} />
        <Route path="/imports" element={<RequireAuth><ImportsPage /></RequireAuth>} />
        <Route
          path="/calls/:id"
          element={
            <RequireAuth>
              <CallDetailPage />
            </RequireAuth>
          }
        />
        <Route
          path="/deals"
          element={
            <RequireAuth>
              <DealsPage />
            </RequireAuth>
          }
        />
        <Route
          path="/deals/:id"
          element={
            <RequireAuth>
              <DealDetailPage />
            </RequireAuth>
          }
        />
        <Route
          path="/trends"
          element={
            <RequireAuth>
              <TrendsPage />
            </RequireAuth>
          }
        />
        <Route
          path="/audit"
          element={
            <RequireAuth>
              <AuditPage />
            </RequireAuth>
          }
        />
        <Route
          path="/settings"
          element={
            <RequireAuth>
              <SettingsPage />
            </RequireAuth>
          }
        />
        <Route
          path="*"
          element={
            <RequireAuth>
              <CallsPage />
            </RequireAuth>
          }
        />
      </Routes>
    </Layout>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <HashRouter>
        <AppRoutes />
      </HashRouter>
    </AuthProvider>
  );
}
