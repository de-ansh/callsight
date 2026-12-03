import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from "react";
import { api } from "../../api/endpoints";
import { useAuth } from "../../context/AuthContext";
import type { AccessOverview } from "../../types/api";
import { fmtDate, fmtDay } from "../../utils/format";
import { ConfirmDialog, type ConfirmState } from "../ConfirmDialog";

export function AccessCard() {
  const { me, handleAuthError } = useAuth();
  const isAdmin = Boolean(me?.admin);

  const [overview, setOverview] = useState<AccessOverview | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [statusNode, setStatusNode] = useState<{ content: ReactNode; isError: boolean }>({
    content: null,
    isError: false,
  });
  const [confirmState, setConfirmState] = useState<ConfirmState | null>(null);

  const [newKeyName, setNewKeyName] = useState("");
  const [newKeyAdmin, setNewKeyAdmin] = useState(false);
  const [newAdminEmail, setNewAdminEmail] = useState("");

  const load = useCallback(async () => {
    try {
      const a = await api.accessOverview();
      setOverview(a);
      setLoadError(null);
    } catch (err) {
      if (!handleAuthError(err)) {
        setLoadError(err instanceof Error ? err.message : "Failed to load access settings");
      }
    }
  }, [handleAuthError]);

  useEffect(() => {
    void load();
  }, [load]);

  const runAction = async (run: () => Promise<ReactNode>) => {
    setStatusNode({ content: "Working…", isError: false });
    try {
      const content = await run();
      setStatusNode({ content, isError: false });
      await load();
    } catch (err) {
      if (!handleAuthError(err)) {
        setStatusNode({
          content: err instanceof Error ? err.message : "Action failed",
          isError: true,
        });
      }
    }
  };

  const handleCreateKey = (e: FormEvent) => {
    e.preventDefault();
    const name = newKeyName.trim();
    const admin = newKeyAdmin;
    void runAction(async () => {
      const r = await api.createKey({ name, admin });
      setNewKeyName("");
      setNewKeyAdmin(false);
      return (
        <>
          {"Key created. Copy it now, it won't be shown again: "}
          <code>{r.key}</code>
        </>
      );
    });
  };

  const handleGrantAdmin = (e: FormEvent) => {
    e.preventDefault();
    const email = newAdminEmail.trim();
    void runAction(async () => {
      const r = await api.grantAdmin(email);
      setNewAdminEmail("");
      return `${r.email} is now an admin.`;
    });
  };

  return (
    <section className="panel narrow" style={{ marginTop: 16 }} aria-label="Access">
      <h2>Access</h2>
      <p className="help">
        {isAdmin
          ? "Who can get into this organization. You are an admin."
          : "Who can get into this organization. Read-only for you."}
      </p>
      <div className={statusNode.isError ? "msg error" : "msg"} role="status">
        {statusNode.content}
      </div>

      {loadError ? (
        <p className="error">{loadError}</p>
      ) : !overview ? (
        <p className="meta">Loading…</p>
      ) : (
        <div>
          <h2 style={{ marginTop: 8 }}>API keys</h2>
          {overview.keys.length ? (
            <div className="table-wrapper" role="region" tabIndex={0} aria-label="API keys">
              <table>
                <thead>
                  <tr>
                    <th>Name</th>
                    <th>Role</th>
                    <th>Created</th>
                    <th>Status</th>
                    {isAdmin && <th />}
                  </tr>
                </thead>
                <tbody>
                  {overview.keys.map((k) => (
                    <tr key={k.id}>
                      <td>{k.name}</td>
                      <td>{k.admin ? "admin" : "member"}</td>
                      <td>{fmtDay(k.created_at)}</td>
                      <td>
                        {k.revoked_at ? (
                          <span className="meta">{`revoked ${fmtDay(k.revoked_at)}`}</span>
                        ) : (
                          <span className="status st-done">active</span>
                        )}
                      </td>
                      {isAdmin && (
                        <td>
                          {!k.revoked_at && (
                            <button
                              className="btn"
                              type="button"
                              aria-label={`Revoke key ${k.name}`}
                              onClick={() =>
                                setConfirmState({
                                  title: `Revoke “${k.name}”?`,
                                  message: `Revoke the key “${k.name}”? Anything using it stops working at once.`,
                                  confirmLabel: "Revoke",
                                  danger: true,
                                  onConfirm: () =>
                                    runAction(async () => {
                                      await api.revokeKey(k.id);
                                      return `Revoked “${k.name}”.`;
                                    }),
                                })
                              }
                            >
                              Revoke
                            </button>
                          )}
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="meta">No keys.</p>
          )}

          {isAdmin && (
            <form style={{ marginTop: 8 }} onSubmit={handleCreateKey}>
              <label htmlFor="new-key-name">New key name</label>
              <input
                type="text"
                id="new-key-name"
                maxLength={80}
                placeholder="e.g. ci-bot or a person's name"
                required
                value={newKeyName}
                onChange={(e) => setNewKeyName(e.target.value)}
              />
              <label style={{ display: "block", marginTop: 8 }}>
                <input
                  type="checkbox"
                  id="new-key-admin"
                  checked={newKeyAdmin}
                  onChange={(e) => setNewKeyAdmin(e.target.checked)}
                />{" "}
                Admin (can manage access)
              </label>
              <div style={{ marginTop: 8 }}>
                <button className="btn primary" type="submit">
                  Create key
                </button>
              </div>
            </form>
          )}

          <h2 style={{ marginTop: 16 }}>Single sign-on domains</h2>
          {overview.domains.length ? (
            <div className="table-wrapper" role="region" tabIndex={0} aria-label="Single sign-on domains">
              <table>
                <thead>
                  <tr>
                    <th>Domain</th>
                    <th>Since</th>
                    {isAdmin && <th />}
                  </tr>
                </thead>
                <tbody>
                  {overview.domains.map((d) => (
                    <tr key={d.domain}>
                      <td>{`@${d.domain}`}</td>
                      <td>{fmtDay(d.created_at)}</td>
                      {isAdmin && (
                        <td>
                          <button
                            className="btn"
                            type="button"
                            aria-label={`Remove domain ${d.domain}`}
                            onClick={() =>
                              setConfirmState({
                                title: `Remove @${d.domain}?`,
                                message: `Stop sign-in for @${d.domain}? People signed in with it are signed out at once.`,
                                confirmLabel: "Remove",
                                danger: true,
                                onConfirm: () =>
                                  runAction(async () => {
                                    await api.removeDomain(d.domain);
                                    return `Removed @${d.domain}.`;
                                  }),
                              })
                            }
                          >
                            Remove
                          </button>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="meta">None. People can only use API keys.</p>
          )}

          <h2 style={{ marginTop: 16 }}>Admins who sign in</h2>
          {overview.admins.length ? (
            <div className="table-wrapper" role="region" tabIndex={0} aria-label="Admins who sign in">
              <table>
                <thead>
                  <tr>
                    <th>Person</th>
                    <th>Since</th>
                    {isAdmin && <th />}
                  </tr>
                </thead>
                <tbody>
                  {overview.admins.map((u) => (
                    <tr key={u.email}>
                      <td>{u.email}</td>
                      <td>{fmtDay(u.created_at)}</td>
                      {isAdmin && (
                        <td>
                          {me?.actor === `user:${u.email}` ? (
                            <span className="meta">you</span>
                          ) : (
                            <button
                              className="btn"
                              type="button"
                              aria-label={`Remove admin ${u.email}`}
                              onClick={() =>
                                setConfirmState({
                                  title: `Remove ${u.email}?`,
                                  message: `Remove ${u.email} as an admin?`,
                                  confirmLabel: "Remove",
                                  danger: true,
                                  onConfirm: () =>
                                    runAction(async () => {
                                      await api.revokeAdmin(u.email);
                                      return `${u.email} is no longer an admin.`;
                                    }),
                                })
                              }
                            >
                              Remove
                            </button>
                          )}
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="meta">None. Admin API keys are listed above.</p>
          )}

          {isAdmin && (
            <form style={{ marginTop: 8 }} onSubmit={handleGrantAdmin}>
              <label htmlFor="new-admin-email">Make an admin (they sign in with SSO)</label>
              <input
                type="email"
                id="new-admin-email"
                placeholder="name@company.com"
                required
                value={newAdminEmail}
                onChange={(e) => setNewAdminEmail(e.target.value)}
              />
              <div style={{ marginTop: 8 }}>
                <button className="btn" type="submit">
                  Add admin
                </button>
              </div>
            </form>
          )}

          <h2 style={{ marginTop: 16 }}>Recent sign-ins</h2>
          {overview.sign_ins.length ? (
            <div className="table-wrapper" role="region" tabIndex={0} aria-label="Recent sign-ins">
              <table>
                <thead>
                  <tr>
                    <th>Person</th>
                    <th>Last signed in</th>
                    <th>Sign-ins</th>
                  </tr>
                </thead>
                <tbody>
                  {overview.sign_ins.map((u) => (
                    <tr key={u.email}>
                      <td>{u.email}</td>
                      <td>{fmtDate(u.last_sign_in)}</td>
                      <td>{u.sign_ins}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="meta">No single sign-on sign-ins yet.</p>
          )}

          <p className="help" style={{ marginTop: 12 }}>
            {isAdmin ? (
              <>
                Adding a sign-in domain stays on the server: <code>python -m callsight.admin allow-domain</code>.
              </>
            ) : (
              <>
                Only an admin can change access. The server operator can run{" "}
                <code>python -m callsight.admin grant-admin</code>.
              </>
            )}
          </p>
        </div>
      )}
      <ConfirmDialog state={confirmState} onClose={() => setConfirmState(null)} />
    </section>
  );
}
