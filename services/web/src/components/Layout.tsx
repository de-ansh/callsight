import type { ReactNode } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import { formatActor } from "../utils/format";

const NAV_ITEMS = [
  { key: "calls", to: "/", label: "Calls" },
  { key: "deals", to: "/deals", label: "Deals" },
  { key: "trends", to: "/trends", label: "Trends" },
  { key: "audit", to: "/audit", label: "Audit log" },
  { key: "settings", to: "/settings", label: "Settings" },
] as const;

function activeNavKey(pathname: string): string {
  if (pathname === "/deals" || pathname.startsWith("/deals/")) return "deals";
  if (pathname === "/trends") return "trends";
  if (pathname === "/audit") return "audit";
  if (pathname === "/settings") return "settings";
  if (pathname === "/signin") return "";
  return "calls";
}

export function Layout({ children }: { children: ReactNode }) {
  const { me, version, signOut } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const current = me ? activeNavKey(location.pathname) : "";

  const handleSignOut = async () => {
    await signOut();
    navigate("/signin");
  };

  return (
    <>
      <header className="site-header">
        <Link className="brand" to="/">
          <span className="dot" aria-hidden="true" />
          Callsight
        </Link>
        <nav aria-label="Main">
          {NAV_ITEMS.map((item) => (
            <Link
              key={item.key}
              to={item.to}
              aria-current={current === item.key ? "page" : undefined}
            >
              {item.label}
            </Link>
          ))}
        </nav>
        <span className="spacer" />
        {version && <span className="version">{version}</span>}
        {me && <span className="version">{formatActor(me.actor)}</span>}
        {me && (
          <button type="button" className="linklike" onClick={handleSignOut}>
            Sign out
          </button>
        )}
      </header>
      <main aria-live="polite">{children}</main>
    </>
  );
}
