import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { apiUrl } from "../api/client";
import { api } from "../api/endpoints";
import { Chip } from "../components/Chip";
import { ConfirmDialog, type ConfirmState } from "../components/ConfirmDialog";
import { StatusTag } from "../components/StatusTag";
import { useAuth } from "../context/AuthContext";
import type { CallDetail, DealSummary, InsightItem, Severity } from "../types/api";
import { formatActor, fmtDate, fmtTime, shortId } from "../utils/format";

const GROUPS: Array<[string, Severity[]]> = [
  ["Needs attention", ["high"]],
  ["Watch", ["medium"]],
  ["Notes", ["low", "info"]],
];

export function CallDetailPage() {
  const { id } = useParams();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const { me, handleAuthError } = useAuth();

  const [call, setCall] = useState<CallDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [deals, setDeals] = useState<DealSummary[]>([]);

  const [actionError, setActionError] = useState("");
  const [rerunBusy, setRerunBusy] = useState(false);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [confirmState, setConfirmState] = useState<ConfirmState | null>(null);

  // Selection & comments
  const [sel, setSel] = useState<{ from: number; to: number } | null>(null);
  const [hitSegId, setHitSegId] = useState<number | null>(null);
  const [noteBody, setNoteBody] = useState("");
  const [commentBusy, setCommentBusy] = useState(false);
  const [selMsg, setSelMsg] = useState<{ text: string; isError: boolean }>({ text: "", isError: false });
  const [fallbackClipUrl, setFallbackClipUrl] = useState<string | null>(null);

  // Follow-up email
  const [fuDraft, setFuDraft] = useState<string | null>(null);
  const [fuBusy, setFuBusy] = useState(false);
  const [fuMsg, setFuMsg] = useState<{ text: string; isError: boolean }>({ text: "", isError: false });

  // Deal link
  const [selectedDealId, setSelectedDealId] = useState<string>("");
  const [dealMsg, setDealMsg] = useState<{ text: string; isError: boolean }>({ text: "", isError: false });

  // Speaker renames
  const [speakerNames, setSpeakerNames] = useState<Record<string, string>>({});
  const [repSpeaker, setRepSpeaker] = useState<string>("");
  const [spkBusy, setSpkBusy] = useState(false);
  const [spkMsg, setSpkMsg] = useState<{ text: string; isError: boolean }>({ text: "", isError: false });

  const audioRef = useRef<HTMLAudioElement>(null);
  const fuBoxRef = useRef<HTMLTextAreaElement>(null);
  const segRefs = useRef<Map<number, HTMLDivElement>>(new Map());
  const clipEndRef = useRef<number | null>(null);
  const pollRef = useRef<number | null>(null);
  const deepLinkedRef = useRef<string | null>(null);

  const syncFromCall = useCallback((loaded: CallDetail) => {
    setCall(loaded);
    setSelectedDealId(loaded.deal?.id || "");
    const spks = loaded.speakers || [];
    const initialNames: Record<string, string> = {};
    for (const s of spks) initialNames[s] = s;
    setSpeakerNames(initialNames);
    setRepSpeaker(loaded.rep_speaker || spks[0] || "");
  }, []);

  const loadCall = useCallback(async () => {
    if (!id) return;
    if (pollRef.current !== null) {
      window.clearTimeout(pollRef.current);
      pollRef.current = null;
    }
    try {
      const loaded = await api.getCall(id);
      syncFromCall(loaded);
      setError(null);
      if (loaded.status === "queued" || loaded.status === "processing") {
        pollRef.current = window.setTimeout(() => {
          void loadCall();
        }, 4000);
      }
    } catch (err) {
      if (!handleAuthError(err)) {
        setError(err instanceof Error ? err.message : "Failed to load call");
      }
    }
  }, [id, handleAuthError, syncFromCall]);

  useEffect(() => {
    deepLinkedRef.current = null;
    setSel(null);
    setHitSegId(null);
    setFuDraft(null);
    setFuMsg({ text: "", isError: false });
    setDealMsg({ text: "", isError: false });
    setSpkMsg({ text: "", isError: false });
    void loadCall();
    return () => {
      if (pollRef.current !== null) {
        window.clearTimeout(pollRef.current);
        pollRef.current = null;
      }
    };
  }, [loadCall]);

  useEffect(() => {
    api
      .listDeals()
      .then(setDeals)
      .catch((err) => {
        handleAuthError(err);
      });
  }, [handleAuthError]);

  const jump = useCallback((segId: number, startSeconds: number, play = true) => {
    setHitSegId(segId);
    const node = segRefs.current.get(segId);
    if (node && typeof node.scrollIntoView === "function") {
      node.scrollIntoView({ block: "center", behavior: "smooth" });
    }
    const audio = audioRef.current;
    if (audio) {
      audio.currentTime = startSeconds;
      if (play) {
        void audio.play().catch(() => {});
      }
    }
  }, []);

  // Apply ?line= or ?clip= deep links once call segments load
  useEffect(() => {
    if (!call || call.status !== "done") return;
    const key = `${call.id}:${searchParams.toString()}`;
    if (deepLinkedRef.current === key) return;
    deepLinkedRef.current = key;

    const lineParam = searchParams.get("line");
    if (lineParam !== null) {
      const lineNum = Number(lineParam);
      const hit = call.segments.find((s) => s.id === lineNum);
      if (hit) jump(hit.id, hit.start_s, false);
    }

    const clipParam = searchParams.get("clip");
    if (clipParam) {
      const m = clipParam.match(/^(\d+)-(\d+)$/);
      if (m) {
        const a = Number(m[1]);
        const b = Number(m[2]);
        if (call.segments[a]) {
          const to = Math.min(b, call.segments.length - 1);
          const from = Math.min(a, to);
          setSel({ from, to });
          jump(from, call.segments[from].start_s, false);
          clipEndRef.current = call.segments[to + 1]?.start_s ?? null;
        }
      }
    }
  }, [call, searchParams, jump]);

  const selectRange = (from: number | null, to = from) => {
    if (from === null || to === null) {
      setSel(null);
      setSelMsg({ text: "", isError: false });
      setFallbackClipUrl(null);
      return;
    }
    setSel({ from: Math.min(from, to), to: Math.max(from, to) });
    setSelMsg({ text: "", isError: false });
    setFallbackClipUrl(null);
  };

  if (error) {
    return (
      <>
        <Link to="/">← All calls</Link>
        <p className="error">{error}</p>
      </>
    );
  }
  if (!call) return <p className="meta">Loading…</p>;

  const speakers = call.speakers || [];
  const spkIndex = (name: string) => Math.max(0, speakers.indexOf(name)) % 2;
  const spkVar = (name: string) => (spkIndex(name) === 0 ? "var(--spk-a)" : "var(--spk-b)");
  const shareEntries = Object.entries(call.talk_share || {});

  const handleRerun = async () => {
    setRerunBusy(true);
    setActionError("");
    try {
      const updated = await api.reanalyzeCall(call.id);
      syncFromCall(updated);
    } catch (err) {
      if (!handleAuthError(err)) {
        setActionError(err instanceof Error ? err.message : "Re-analysis failed");
      }
    } finally {
      setRerunBusy(false);
    }
  };

  const handleDeleteCall = () => {
    setConfirmState({
      title: "Delete call?",
      message: "Delete this call, its transcript, insights and recording? This cannot be undone.",
      confirmLabel: "Delete call",
      danger: true,
      onConfirm: async () => {
        setDeleteBusy(true);
        try {
          await api.deleteCall(call.id);
          navigate("/");
        } catch (err) {
          if (!handleAuthError(err)) {
            setActionError(err instanceof Error ? err.message : "Delete failed");
            setDeleteBusy(false);
          }
        }
      },
    });
  };

  const handleAddComment = async () => {
    if (!sel || !noteBody.trim()) return;
    setCommentBusy(true);
    try {
      const c = await api.addComment(call.id, sel.from, noteBody);
      setCall((prev) => (prev ? { ...prev, comments: [...prev.comments, c] } : prev));
      setNoteBody("");
      setSelMsg({ text: "Comment added.", isError: false });
    } catch (err) {
      if (!handleAuthError(err)) {
        setSelMsg({ text: err instanceof Error ? err.message : "Failed to add comment", isError: true });
      }
    } finally {
      setCommentBusy(false);
    }
  };

  const handleDeleteComment = (commentId: string) => {
    setConfirmState({
      title: "Delete comment?",
      message: "Delete this comment?",
      confirmLabel: "Delete",
      danger: true,
      onConfirm: async () => {
        try {
          await api.deleteComment(call.id, commentId);
          setCall((prev) =>
            prev ? { ...prev, comments: prev.comments.filter((c) => c.id !== commentId) } : prev,
          );
        } catch (err) {
          if (!handleAuthError(err)) {
            setSelMsg({ text: err instanceof Error ? err.message : "Delete failed", isError: true });
          }
        }
      },
    });
  };

  const handleCopyClip = async () => {
    if (!sel) return;
    const url = `${window.location.origin}${window.location.pathname}#/calls/${encodeURIComponent(call.id)}?clip=${sel.from}-${sel.to}`;
    try {
      await navigator.clipboard.writeText(url);
      setFallbackClipUrl(null);
      setSelMsg({ text: "Clip link copied. People in your organization can open it.", isError: false });
    } catch {
      setFallbackClipUrl(url);
    }
  };

  const handleDealChange = async (dealId: string) => {
    setSelectedDealId(dealId);
    setDealMsg({ text: "Saving…", isError: false });
    try {
      const r = await api.linkCallDeal(call.id, dealId || null);
      setCall((prev) =>
        prev
          ? {
              ...prev,
              deal: r.deal ? { id: r.deal.id, name: r.deal.name } : null,
            }
          : prev,
      );
      setDealMsg({
        text: !r.deal
          ? "Unlinked."
          : r.crm_note === "logged"
            ? "Linked; summary logged in the CRM."
            : r.crm_note
              ? `Linked, but the CRM note ${r.crm_note}`
              : "Linked.",
        isError: Boolean(r.crm_note?.startsWith("failed")),
      });
    } catch (err) {
      if (!handleAuthError(err)) {
        setDealMsg({ text: err instanceof Error ? err.message : "Failed to update deal", isError: true });
      }
    }
  };

  const handleDraftFollowUp = async () => {
    setFuBusy(true);
    setFuMsg({ text: "Drafting…", isError: false });
    try {
      const r = await api.followUp(call.id);
      setFuDraft(r.email);
      setFuMsg({
        text:
          r.source === "llm"
            ? "Written by the model from the transcript. Check it before sending."
            : "Built from the insights. Edit before sending.",
        isError: false,
      });
    } catch (err) {
      if (!handleAuthError(err)) {
        setFuMsg({ text: err instanceof Error ? err.message : "Failed to draft email", isError: true });
      }
    } finally {
      setFuBusy(false);
    }
  };

  const handleCopyFollowUp = async () => {
    if (fuDraft === null) return;
    try {
      await navigator.clipboard.writeText(fuDraft);
      setFuMsg({ text: "Copied.", isError: false });
    } catch {
      fuBoxRef.current?.select();
      setFuMsg({ text: "Press Ctrl/Cmd+C to copy.", isError: false });
    }
  };

  const handleSaveSpeakers = async (e: FormEvent) => {
    e.preventDefault();
    const names: Record<string, string> = {};
    for (const orig of speakers) {
      const next = (speakerNames[orig] || "").trim();
      if (next && next !== orig) names[orig] = next;
    }
    const effectiveRep = (speakerNames[repSpeaker] || "").trim() || repSpeaker;
    setSpkBusy(true);
    setSpkMsg({ text: "Saving…", isError: false });
    try {
      const updated = await api.updateSpeakers(call.id, { names, rep: effectiveRep || null });
      syncFromCall(updated);
      setSpkMsg({ text: "", isError: false });
    } catch (err) {
      if (!handleAuthError(err)) {
        setSpkMsg({ text: err instanceof Error ? err.message : "Failed to save speakers", isError: true });
      }
    } finally {
      setSpkBusy(false);
    }
  };

  const renderInsightCard = (item: Pick<InsightItem, "title" | "detail" | "severity" | "evidence">, idx: number) => (
    <div key={`${item.title}-${idx}`} className={`insight s-${item.severity}`}>
      <div className="title">{item.title}</div>
      {item.detail && <div className="why">{item.detail}</div>}
      {item.evidence.map((ev, evIdx) => (
        <button
          key={`${ev.segment_id}-${evIdx}`}
          type="button"
          className="ev"
          aria-label={`Jump to ${fmtTime(ev.start_s)}, ${ev.speaker}`}
          onClick={() => jump(ev.segment_id, ev.start_s)}
        >
          <span className="ts">{fmtTime(ev.start_s)}</span>{" "}
          <span className={`speaker spk-${spkIndex(ev.speaker)}`}>{`${ev.speaker}:`}</span>
          {`“${ev.quote}”`}
        </button>
      ))}
    </div>
  );

  const st = call.stats;
  const selStartSegment = sel ? call.segments[sel.from] : null;
  const selEndSegment = sel ? call.segments[sel.to] : null;

  return (
    <>
      <div>
        <Link to="/" className="no-print">
          ← All calls
        </Link>
        <div className="page-head" style={{ marginTop: 8 }}>
          <h1>{call.call_id || shortId(call.id)}</h1>
          <StatusTag status={call.status} />
          <span className="spacer" />
          <span className="no-print" style={{ display: "contents" }}>
            {actionError && <span className="msg error">{actionError}</span>}
            {call.status === "done" && (
              <button className="btn" type="button" onClick={() => window.print()}>
                Print
              </button>
            )}
            {call.status === "done" && (
              <button
                className="btn"
                type="button"
                disabled={rerunBusy}
                title="Apply current settings (competitor list, rules, LLM) to this call"
                onClick={handleRerun}
              >
                {rerunBusy ? "Re-analyzing…" : "Re-run analysis"}
              </button>
            )}
            <button className="btn danger" type="button" disabled={deleteBusy} onClick={handleDeleteCall}>
              Delete call
            </button>
          </span>
        </div>
        <p className="meta" style={{ margin: "-8px 0 16px" }}>
          {`${call.source} · ${call.duration_s == null ? "length unknown" : fmtTime(call.duration_s)} · added ${fmtDate(call.created_at)}`}
        </p>
      </div>

      {call.status !== "done" ? (
        <div className="panel">
          {call.status === "failed" ? (
            <p className="error">{call.error || "Processing failed."}</p>
          ) : (
            <p>Transcribing and analyzing in the background. This page refreshes by itself.</p>
          )}
        </div>
      ) : (
        <div className="detail">
          <div>
            <section className="panel summary" aria-label="Summary">
              <h2>Summary</h2>
              <p>{call.summary}</p>

              {shareEntries.length > 0 && (
                <div>
                  <h2 style={{ marginTop: 4 }}>Talk share</h2>
                  <div
                    className="talk"
                    role="img"
                    aria-label={shareEntries.map(([w, v]) => `${w} ${Math.round(v * 100)}%`).join(", ")}
                  >
                    {shareEntries.map(([who, v]) => (
                      <span
                        key={who}
                        style={{ width: `${(v * 100).toFixed(1)}%`, background: spkVar(who) }}
                      />
                    ))}
                  </div>
                  <div className="legend">
                    {shareEntries.map(([who, v]) => (
                      <span key={who}>
                        <i style={{ background: spkVar(who) }} />
                        {`${who} ${Math.round(v * 100)}%`}
                      </span>
                    ))}
                  </div>
                </div>
              )}

              {st && st.rubric && (
                <div>
                  <h2 style={{ marginTop: 4 }}>{`Call score ${st.score}/100`}</h2>
                  <p className="help" style={{ margin: "-6px 0 8px" }}>
                    {`${st.rep}: longest monologue ${fmtTime(st.longest_monologue_s)}, ${st.questions} question${st.questions === 1 ? "" : "s"}, ${st.switches_per_min} speaker switches a minute.`}
                  </p>
                  <table className="rubric">
                    <tbody>
                      {st.rubric.map((r) => (
                        <tr key={r.label}>
                          <td>{r.label}</td>
                          <td className="meta" style={{ textAlign: "right", whiteSpace: "nowrap" }}>
                            {`${r.points} / ${r.weight}`}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              <div>
                <h2 style={{ marginTop: 4 }}>Deal</h2>
                <div className="row-actions" style={{ marginTop: 0 }}>
                  <select
                    id="call-deal"
                    aria-label="Deal"
                    value={selectedDealId}
                    onChange={(e) => void handleDealChange(e.target.value)}
                  >
                    <option value="">No deal</option>
                    {deals.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.source === "manual" ? d.name : `${d.name} (${d.source})`}
                      </option>
                    ))}
                  </select>
                  {call.deal && <Link to={`/deals/${encodeURIComponent(call.deal.id)}`}>Open deal</Link>}
                  <span className={dealMsg.isError ? "msg error" : "msg"} role="status">
                    {dealMsg.text}
                  </span>
                </div>
              </div>

              {call.segments.length > 0 && (
                <div>
                  <h2 style={{ marginTop: 4 }}>Follow-up</h2>
                  {fuDraft !== null && (
                    <textarea
                      ref={fuBoxRef}
                      aria-label="Follow-up email draft"
                      style={{ minHeight: 220, fontFamily: "inherit", marginTop: 8 }}
                      value={fuDraft}
                      onChange={(e) => setFuDraft(e.target.value)}
                    />
                  )}
                  <div className="row-actions">
                    <button className="btn" type="button" disabled={fuBusy} onClick={handleDraftFollowUp}>
                      Draft follow-up email
                    </button>
                    {fuDraft !== null && (
                      <button className="btn" type="button" onClick={handleCopyFollowUp}>
                        Copy
                      </button>
                    )}
                    <span className={fuMsg.isError ? "msg error" : "msg"} role="status">
                      {fuMsg.text}
                    </span>
                  </div>
                </div>
              )}

              {speakers.length > 0 && (
                <form className="speakers" onSubmit={handleSaveSpeakers}>
                  <h2>Speakers</h2>
                  <p className="help" style={{ margin: "-6px 0 8px" }}>
                    {call.rep_speaker
                      ? "Rename speakers or change who the rep is."
                      : "Who is the rep? (Guessed: whoever spoke first.)"}
                  </p>
                  {speakers.map((orig, i) => (
                    <div key={orig} className="spk-row">
                      <input
                        type="text"
                        id={`spk-name-${i}`}
                        aria-label={`Name for ${orig}`}
                        maxLength={40}
                        value={speakerNames[orig] ?? orig}
                        onChange={(e) =>
                          setSpeakerNames((prev) => ({
                            ...prev,
                            [orig]: e.target.value,
                          }))
                        }
                      />
                      <label>
                        <input
                          type="radio"
                          name="rep"
                          value={orig}
                          checked={repSpeaker === orig}
                          onChange={() => setRepSpeaker(orig)}
                        />
                        Rep
                      </label>
                    </div>
                  ))}
                  <div className="row-actions">
                    <button className="btn" type="submit" disabled={spkBusy}>
                      Save and re-analyze
                    </button>
                    <span className={spkMsg.isError ? "msg error" : "msg"} role="status">
                      {spkMsg.text}
                    </span>
                  </div>
                </form>
              )}
            </section>

            {call.insights.length ? (
              <div>
                {GROUPS.map(([title, sevs]) => {
                  const items = call.insights.filter((i) => sevs.includes(i.severity));
                  if (!items.length) return null;
                  return (
                    <section key={title} className="group" aria-label={title}>
                      <h2 className="group-title">
                        {title}
                        <Chip severity={sevs[0]}>{String(items.length)}</Chip>
                      </h2>
                      {items.map(renderInsightCard)}
                    </section>
                  );
                })}
              </div>
            ) : (
              <p className="empty">No insights for this call.</p>
            )}

            {call.trackers.length > 0 && (
              <section className="group" aria-label="Trackers">
                <h2 className="group-title">
                  Trackers
                  <Chip severity="info">{String(call.trackers.length)}</Chip>
                </h2>
                {call.trackers.map((t, idx) =>
                  renderInsightCard(
                    {
                      title: `${t.name}: ${t.count} mention${t.count === 1 ? "" : "s"}`,
                      detail: null,
                      severity: "info",
                      evidence: t.hits,
                    },
                    idx,
                  ),
                )}
              </section>
            )}
          </div>

          <section className="panel" aria-label="Recording and transcript">
            {call.recording_link && (
              <div className="player">
                <audio
                  ref={audioRef}
                  controls
                  preload="metadata"
                  src={apiUrl(call.recording_link)}
                  onTimeUpdate={() => {
                    const audio = audioRef.current;
                    if (audio && clipEndRef.current != null && audio.currentTime >= clipEndRef.current) {
                      audio.pause();
                      clipEndRef.current = null;
                    }
                  }}
                />
              </div>
            )}

            {sel && selStartSegment && selEndSegment && (
              <div className="selbar no-print">
                <div className="row-actions">
                  <span className="meta">
                    {sel.from === sel.to
                      ? `Line at ${fmtTime(selStartSegment.start_s)}`
                      : `Lines ${fmtTime(selStartSegment.start_s)}–${fmtTime(selEndSegment.start_s)}`}
                  </span>
                  <span className="spacer" />
                  <button type="button" className="link" onClick={() => selectRange(null)}>
                    Clear
                  </button>
                </div>
                <textarea
                  aria-label="Comment"
                  maxLength={2000}
                  style={{ minHeight: 70, fontFamily: "inherit" }}
                  placeholder="Coaching note on this line, e.g. “Good discovery question; next time ask about budget too.”"
                  value={noteBody}
                  onChange={(e) => setNoteBody(e.target.value)}
                />
                <div className="row-actions">
                  <button
                    type="button"
                    className="btn primary"
                    disabled={commentBusy}
                    onClick={handleAddComment}
                  >
                    {sel.from === sel.to ? "Comment" : `Comment on ${fmtTime(selStartSegment.start_s)}`}
                  </button>
                  <button type="button" className="btn" onClick={handleCopyClip}>
                    Copy clip link
                  </button>
                  <span className={selMsg.isError ? "msg error" : "msg"} role="status">
                    {selMsg.text}
                  </span>
                </div>
                {fallbackClipUrl && (
                  <div style={{ marginTop: 8 }}>
                    <label htmlFor="clip-fallback-url" style={{ marginTop: 0 }}>
                      Copy this clip link:
                    </label>
                    <input
                      id="clip-fallback-url"
                      type="text"
                      readOnly
                      value={fallbackClipUrl}
                      onFocus={(e) => e.target.select()}
                    />
                  </div>
                )}
              </div>
            )}

            <div className="transcript" tabIndex={0} aria-label="Transcript">
              {call.segments.map((s) => {
                const segComments = call.comments.filter((c) => c.segment_id === s.id);
                const isPicked = Boolean(sel && s.id >= sel.from && s.id <= sel.to);
                const isHit = hitSegId === s.id;
                return (
                  <div
                    key={s.id}
                    id={`seg-${s.id}`}
                    ref={(node) => {
                      if (node) segRefs.current.set(s.id, node);
                      else segRefs.current.delete(s.id);
                    }}
                    className={`seg${isHit ? " hit" : ""}${isPicked ? " picked" : ""}`}
                  >
                    <button
                      className="ts"
                      type="button"
                      title={`${call.recording_link ? "Play from here" : "Select"}. Shift-click another line to select a range.`}
                      onClick={(e) => {
                        selectRange(e.shiftKey && sel ? sel.from : s.id, s.id);
                        jump(s.id, s.start_s, !e.shiftKey);
                      }}
                    >
                      {fmtTime(s.start_s)}
                    </button>
                    <div>
                      <span className={`speaker spk-${spkIndex(s.speaker)}`}>{`${s.speaker}:`}</span>
                      {s.text}
                      {segComments.length > 0 && (
                        <div className="comments">
                          {segComments.map((c) => {
                            const canDelete = Boolean(me && (me.actor === c.author || me.admin));
                            return (
                              <div key={c.id} className="comment">
                                <div className="meta">
                                  {`${formatActor(c.author)} · ${fmtDate(c.created_at)} `}
                                  {canDelete && (
                                    <button
                                      type="button"
                                      className="link"
                                      aria-label="Delete comment"
                                      onClick={() => handleDeleteComment(c.id)}
                                    >
                                      Delete
                                    </button>
                                  )}
                                </div>
                                <div>{c.body}</div>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        </div>
      )}

      <ConfirmDialog state={confirmState} onClose={() => setConfirmState(null)} />
    </>
  );
}
