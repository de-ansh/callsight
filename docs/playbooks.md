# Team playbooks

Workspace admins can publish one active team playbook from **Settings → Team playbook**. A playbook has a name and 1–12 criteria. Each criterion contains a label, written scoring guidance, and a weight; all weights must add up to 100.

## Scoring behavior

When a workspace analysis model is configured, ReplayCue evaluates the playbook against the transcript and asks the model to return `met`, `partially met`, `not met`, or `not applicable` for each criterion. A completed rating includes a short explanation and transcript segment citations. ReplayCue validates citations against the call's stored segment IDs and uses the stored transcript text for the quote. Invalid or incomplete model output leaves the call analysis intact and marks the playbook `not evaluated`. Transcripts over 30,000 characters are not scored, so the model never grades only a partial transcript.

`met` earns the full criterion weight, `partially met` earns half, and `not met` earns zero. `not applicable` is excluded from the denominator, so the final score is normalized over applicable criteria. If every criterion is not applicable, no numeric score is shown. Without a configured analysis model, the call still receives its normal rule-based analysis and the playbook is marked `not evaluated`.

The model provider configured for the workspace receives the playbook criteria and transcript during scoring. Use a local provider if call content must remain on your own infrastructure.

## Preview and versions

Use **Preview draft** to evaluate the current, unsaved criteria against a finished call. Preview does not update that call. Publishing creates a new monotonically increasing playbook version. Newly imported and re-analyzed calls use the current version; each call's analysis snapshot records the version, criteria, ratings, and citations used for its latest analysis. Re-analyzing a call replaces its previous analysis snapshot.

Workspace admins can record a manager rating and feedback for each criterion on the call page. That correction is stored separately from the model result, tied to the scored playbook version, and included in the audit log. The displayed total remains the AI score; manager ratings are shown alongside it. Choosing **Use AI rating** removes the manager override. Disabling a playbook stops future evaluations but leaves past results and manager reviews intact.

This release supports one workspace-wide playbook. Call-type and deal-stage-specific playbook assignment remains future work.

## API

- `GET /v1/settings/playbook` returns the active playbook or `null`.
- `PUT /v1/settings/playbook` publishes the next version (workspace admin).
- `POST /v1/settings/playbook/preview` evaluates a draft against a finished call without changing it (workspace admin).
- `DELETE /v1/settings/playbook` disables the active playbook (workspace admin).
- `PUT /v1/calls/{call_id}/playbook-reviews/{criterion_key}` saves or removes a manager correction. The request includes the playbook `version`; stale-version writes are rejected.
