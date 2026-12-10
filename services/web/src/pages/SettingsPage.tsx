import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { api } from "../api/endpoints";
import { AccessCard } from "../components/settings/AccessCard";
import { CompetitorsCard } from "../components/settings/CompetitorsCard";
import { ConnectorsCard } from "../components/settings/ConnectorsCard";
import { GeminiCard } from "../components/settings/GeminiCard";
import { PlaybookCard } from "../components/settings/PlaybookCard";
import { ReanalyzeAllCard } from "../components/settings/ReanalyzeAllCard";
import { ScorecardCard } from "../components/settings/ScorecardCard";
import { TrackersCard } from "../components/settings/TrackersCard";
import { useAuth } from "../context/AuthContext";
import type { OrgSettings } from "../types/api";

export function SettingsPage() {
  const { me, handleAuthError } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const [settings, setSettings] = useState<OrgSettings | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [meetResult, setMeetResult] = useState<string | null>(null);

  useEffect(() => {
    const meetParam = searchParams.get("meet");
    if (meetParam) {
      setMeetResult(meetParam);
      const next = new URLSearchParams(searchParams);
      next.delete("meet");
      setSearchParams(next, { replace: true });
    }
  }, [searchParams, setSearchParams]);

  useEffect(() => {
    let active = true;
    api
      .getSettings()
      .then((s) => {
        if (active) {
          setSettings(s);
          setError(null);
        }
      })
      .catch((err) => {
        if (active && !handleAuthError(err)) {
          setError(err instanceof Error ? err.message : "Failed to load settings");
        }
      });
    return () => {
      active = false;
    };
  }, [handleAuthError]);

  if (error) return <p className="error">{error}</p>;
  if (!settings) return <p className="meta">Loading…</p>;

  return (
    <>
      <div className="page-head">
        <h1>Settings</h1>
      </div>
      <div className="settings-grid">
        <CompetitorsCard initialCompetitors={settings.competitors} />
        <TrackersCard initialTrackers={settings.trackers} />
        <GeminiCard />
        <ScorecardCard />
        <PlaybookCard />
        {me?.admin && <ReanalyzeAllCard />}
        <ConnectorsCard meetResult={meetResult} />
        <AccessCard />
      </div>
    </>
  );
}
