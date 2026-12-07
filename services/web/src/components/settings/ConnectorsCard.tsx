import { useCallback, useEffect, useState, type FormEvent } from "react";
import { api } from "../../api/endpoints";
import { useAuth } from "../../context/AuthContext";
import type { ConnectorsStatus } from "../../types/api";
import { formatActor, fmtShortDateTime } from "../../utils/format";
import { Chip } from "../Chip";
import { ConfirmDialog, type ConfirmState } from "../ConfirmDialog";

export function ConnectorsCard({ meetResult }: { meetResult: string | null }) {
  const { me, handleAuthError } = useAuth();
  const [status, setStatus] = useState<ConnectorsStatus | null>(null);
  const [zoomSecret, setZoomSecret] = useState("");
  const [hsToken, setHsToken] = useState("");
  const [connectBusy, setConnectBusy] = useState(false);
  const [syncBusy, setSyncBusy] = useState(false);
  const [confirmState, setConfirmState] = useState<ConfirmState | null>(null);
  const [msg, setMsg] = useState<{ text: string; isError: boolean }>(() => ({
    text:
      meetResult === "connected"
        ? "Google account connected. Meetings with a transcript will appear within a few minutes."
        : meetResult || "",
    isError: Boolean(meetResult && meetResult !== "connected"),
  }));

  const fail = useCallback(
    (err: unknown) => {
      if (!handleAuthError(err)) {
        setMsg({ text: err instanceof Error ? err.message : "Request failed", isError: true });
      }
    },
    [handleAuthError],
  );

  const load = useCallback(async () => {
    try {
      const c = await api.connectors();
      setStatus(c);
    } catch (err) {
      fail(err);
    }
  }, [fail]);

  useEffect(() => {
    void load();
  }, [load]);

  const saveZoom = async (value: string) => {
    setMsg({ text: "Saving…", isError: false });
    try {
      await api.setZoomSecret(value);
      setZoomSecret("");
      setMsg({ text: value ? "Zoom secret saved." : "Zoom connector turned off.", isError: false });
      await load();
    } catch (err) {
      fail(err);
    }
  };

  const handleZoomSubmit = (e: FormEvent) => {
    e.preventDefault();
    void saveZoom(zoomSecret.trim());
  };

  const saveHubSpot = async (value: string) => {
    setMsg({ text: value ? "Checking with HubSpot…" : "Saving…", isError: false });
    try {
      await api.setHubspotToken(value);
      setHsToken("");
      setMsg({
        text: value ? "HubSpot connected. Sync to import deals." : "HubSpot disconnected.",
        isError: false,
      });
      await load();
    } catch (err) {
      fail(err);
    }
  };

  const handleHubspotSubmit = (e: FormEvent) => {
    e.preventDefault();
    void saveHubSpot(hsToken.trim());
  };

  const handleHubspotSync = async () => {
    setSyncBusy(true);
    setMsg({ text: "Importing deals…", isError: false });
    try {
      const r = await api.syncHubspot();
      setMsg({ text: `Imported ${r.created} new deal(s), updated ${r.updated}.`, isError: false });
    } catch (err) {
      fail(err);
    } finally {
      setSyncBusy(false);
    }
  };

  const handleGoogleConnect = async () => {
    setConnectBusy(true);
    try {
      const r = await api.connectGoogle();
      window.location.href = r.url;
    } catch (err) {
      fail(err);
      setConnectBusy(false);
    }
  };

  const g = status?.google_meet;

  return (
    <section className="panel settings-span-2" aria-label="Connectors">
      {!status ? (
        <p className="meta">Loading…</p>
      ) : (
        <div className="connectors-grid">
          <div className="subcard">
            <h2>
              Zoom {status.zoom.configured ? <Chip severity="info">on</Chip> : null}
            </h2>
            <p className="help">
              In a Zoom webhook app, subscribe to “All Recordings have completed” (or “Recording transcript files have
              completed”, not both) and use this endpoint URL. ReplayCue imports the transcript when Zoom has made one,
              otherwise the audio.
            </p>
            <input
              type="text"
              readOnly
              value={status.zoom.webhook_url}
              aria-label="Zoom endpoint URL"
              onFocus={(e) => e.target.select()}
            />
            {me?.admin ? (
              <form style={{ marginTop: 8 }} onSubmit={handleZoomSubmit}>
                <label htmlFor="zoom-secret">Secret Token</label>
                <input
                  type="password"
                  id="zoom-secret"
                  maxLength={200}
                  autoComplete="off"
                  value={zoomSecret}
                  onChange={(e) => setZoomSecret(e.target.value)}
                  placeholder={
                    status.zoom.configured ? "Saved. Paste a new one to replace it" : "Secret Token from your Zoom app"
                  }
                />
                <div className="row-actions">
                  <button className="btn" type="submit">
                    Save
                  </button>
                  {status.zoom.configured && (
                    <button
                      className="btn"
                      type="button"
                      onClick={() =>
                        setConfirmState({
                          title: "Turn off Zoom connector?",
                          message: "Stop accepting Zoom recordings?",
                          confirmLabel: "Turn off",
                          danger: true,
                          onConfirm: () => saveZoom(""),
                        })
                      }
                    >
                      Turn off
                    </button>
                  )}
                </div>
              </form>
            ) : (
              <p className="meta">
                {status.zoom.configured ? "Set up by an administrator." : "An administrator can turn this on."}
              </p>
            )}
          </div>

          <div className="subcard">
            <h2>Google Meet</h2>
            {g && g.configured ? (
              <div>
                <p className="help">
                  Connect your Google account and ReplayCue imports the transcripts of your meetings every few minutes.
                  Meet must be set to make transcripts.
                </p>
                {g.connections.length > 0 && (
                  <div className="table-wrapper" role="region" tabIndex={0} aria-label="Connected Google accounts">
                    <table>
                      <thead>
                        <tr>
                          <th>Connected by</th>
                          <th>Last checked</th>
                          <th />
                        </tr>
                      </thead>
                      <tbody>
                        {g.connections.map((x) => (
                          <tr key={x.id}>
                            <td>{formatActor(x.actor)}</td>
                            <td>
                              {fmtShortDateTime(x.last_synced_at)}
                              {x.last_error && <span className="sub error">{x.last_error}</span>}
                            </td>
                            <td>
                              <button
                                className="btn"
                                type="button"
                                aria-label={`Disconnect ${x.actor}`}
                                onClick={() =>
                                  setConfirmState({
                                    title: "Disconnect Google account?",
                                    message: "Disconnect this Google account? Calls already imported stay.",
                                    confirmLabel: "Disconnect",
                                    danger: true,
                                    onConfirm: async () => {
                                      try {
                                        await api.disconnectGoogle(x.id);
                                        setMsg({ text: "Disconnected.", isError: false });
                                        await load();
                                      } catch (err) {
                                        fail(err);
                                      }
                                    },
                                  })
                                }
                              >
                                Disconnect
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
                <div className="row-actions">
                  <button className="btn" type="button" disabled={connectBusy} onClick={handleGoogleConnect}>
                    Connect Google Meet
                  </button>
                </div>
              </div>
            ) : (
              <p className="help">
                Not set up on this server. An operator sets CALLSIGHT_GOOGLE_CLIENT_ID, CALLSIGHT_GOOGLE_CLIENT_SECRET
                and CALLSIGHT_SECRET_KEY, with {g?.redirect_uri} as the OAuth redirect URI.
              </p>
            )}
          </div>

          <div className="subcard">
            <h2>
              HubSpot {status.hubspot.configured ? <Chip severity="info">on</Chip> : null}
            </h2>
            <p className="help">
              Imports your HubSpot deals. Linking a call to one logs the call summary as a note on the deal. Create a
              private app with the deal read and write scopes and paste its token.
            </p>
            {me?.admin ? (
              <form onSubmit={handleHubspotSubmit}>
                <label htmlFor="hubspot-token">Access token</label>
                <input
                  type="password"
                  id="hubspot-token"
                  maxLength={200}
                  autoComplete="off"
                  value={hsToken}
                  onChange={(e) => setHsToken(e.target.value)}
                  placeholder={
                    status.hubspot.configured ? "Saved. Paste a new one to replace it" : "Private app access token"
                  }
                />
                <div className="row-actions">
                  <button className="btn" type="submit">
                    Save
                  </button>
                  {status.hubspot.configured && (
                    <button className="btn" type="button" disabled={syncBusy} onClick={handleHubspotSync}>
                      Sync deals now
                    </button>
                  )}
                  {status.hubspot.configured && (
                    <button
                      className="btn"
                      type="button"
                      onClick={() =>
                        setConfirmState({
                          title: "Disconnect HubSpot?",
                          message: "Disconnect HubSpot? Imported deals stay.",
                          confirmLabel: "Disconnect",
                          danger: true,
                          onConfirm: () => saveHubSpot(""),
                        })
                      }
                    >
                      Disconnect
                    </button>
                  )}
                </div>
              </form>
            ) : (
              <p className="meta">
                {status.hubspot.configured ? "Connected by an administrator." : "An administrator can connect HubSpot."}
              </p>
            )}
          </div>
        </div>
      )}
      <div className={msg.isError ? "msg error" : "msg"} role="status">
        {msg.text}
      </div>
      <ConfirmDialog state={confirmState} onClose={() => setConfirmState(null)} />
    </section>
  );
}
