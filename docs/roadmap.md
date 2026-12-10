# Roadmap

## Done (v0.1–v0.7)

- Text and audio calls: upload to MinIO, a background worker with faster-whisper, stereo channels
  as speakers, opt-in speaker separation for mono recordings (pyannote).
- Analysis: rule-based analyzers and an optional local LLM (Ollama), every insight linked to the
  transcript lines behind it. A 30-call labelled eval set with published precision and recall
  ([evals/README.md](../evals/README.md)).
- Web UI: call list, transcript with click-to-jump evidence and audio seek, Trends, re-analysis,
  CSV export, printable summaries, opt-in search by meaning.
- Integrations: a signed generic webhook (transcript or recording URL).
- Operations: invitation-only Google sign-in, workspace invitations, platform-admin provisioning,
  integration API keys, workspace roles, audit logs, retention, and
  production backups.

## Next

- **Measure on real calls.** Start with the [first pilot runbook](first-pilot.md). The published
  numbers come from synthetic calls. Use approved, de-identified real transcripts to check whether
  ReplayCue saves review time without missing material findings.
- **Try the Zoom and Google Meet connectors on real accounts.** Both are built from the vendors'
  documentation and tested only against fixtures ([connectors.md](connectors.md)). The HubSpot sync too. A dialer connector and Salesforce would follow.
- **Analysis quality:** pricing recall (70%) and authority objections (75%) are the weakest numbers
  with the default 8B model; "doubts the need" objections are not reported because no model tried
  so far gets them right often enough.

## Later, if users ask

- Languages beyond English: Whisper and the LLM already handle many languages; the rules don't.
- An approximate-nearest-neighbour index for search by meaning, once organizations pass about
  100,000 transcript lines.

## Open questions

- Open-core boundary (what, if anything, goes in a commercial `ee/`).
- Which meeting/telephony sources to support first.
- Privacy and consent requirements for recording in target markets.

## Product feature backlog

Ordered by what would make the existing call review workflow more useful.

| Priority | Feature | What it adds |
| --- | --- | --- |
| Built | Saved searches and views | Personal views stay in this browser. Admins can publish and remove workspace views; every workspace member can apply them. Both support text/Meaning search, processing status, source, rep, date range, tracker, and severity. |
| Built | Review inbox | Assign flagged calls, set follow-up dates, and mark reviews complete. Open, Assigned to me, and Reviewed queues are available from Overview and the sidebar. |
| Built in part | Import history and retries | Track calls accepted from uploads or connectors, show processing events and failure categories, and requeue failed imports with a retained source without creating another call. Connector errors before CallSight accepts a call and refreshing expired provider links remain open. |
| Built in part | Configurable scorecards | Workspace admins can adjust or disable existing criteria, and call details explain the points awarded. Team-level rubrics and custom criteria remain open. |
| Later | Clip library and coaching playlists | Save and organize existing clip links into collections for onboarding and coaching. |
| Later | CRM workflow | Map HubSpot stages to friendly labels, schedule incremental sync, and link calls to deals with a review step. Evaluate Salesforce after that workflow is stable. |
| Later | Evidence-linked workspace Q&A | Answer questions across calls and cite transcript timestamps. Reuse semantic search and respect organization access controls. |
| Later | Multilingual review | Detect spoken language and validate language-specific rules, summaries, and search before enabling each supported language. |
| Later | Recording controls | Add configurable redaction and exports with review, and allow different retention policies by source when needed. |
