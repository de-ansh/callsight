# ReplayCue’s first pilot

**Question:** Can a sales manager check a call faster with ReplayCue, without missing a material objection, commitment, or next-step problem?

Start with a manual transcript upload. That exercises ReplayCue’s core workflow without depending on live Zoom or Google Meet integrations. Use an isolated test workspace, not a customer workspace.

## 1. Dry run before recruiting anyone

1. Use a test Google account you control. From the test environment, send one workspace invitation and check that it arrives, that the Google account can accept it, and that it lands in the intended workspace.
2. Paste a fictional transcript using the product’s transcript input. Use [this pricing and next-step scenario](../examples/pilot-pricing.txt).
3. Open the review. Check that a pricing finding points to the buyer at **00:18**, not the rep at **00:31**. Check that the rep’s commitment to send a breakdown is distinct from the buyer accepting a next meeting. A missed or misplaced finding is a result to record, not something to correct in the transcript.
4. Assign the call in the Review Inbox, check that it appears in the assignee’s queue, and complete it. Try a fresh recording you made yourself if audio upload is in scope. Record the path and any blockers in a private copy of the [scorecard](first-pilot-scorecard.csv).

You can rehearse sign-in, import, evidence review, and assignment with fictional calls. These runs do **not** establish real-call accuracy. No invites or external test messages are sent by these instructions automatically.

**CLI baseline for this fixture:** pricing at 00:18, rep commitment at 00:31, and “Next step discussed” at 00:43. The buyer has not accepted the meeting at 00:50. Do not count “discussed” as “agreed” in the review.

## 2. Validate on 8–12 eligible real calls

- Use calls approved for this specific evaluation. Get the relevant recording and reuse permissions before importing anything. Prefer de-identified transcripts over audio for this phase. Remove names, company identifiers, contact details, and other sensitive data that the review does not need. Choose an approved isolated environment and processing configuration; do not send the material to unapproved model providers. Keep transcripts, label keys, and completed scorecards outside this repository. Delete the copies from the test environment on the agreed date.
- Include clean calls and calls with pricing, timing, unclear ownership, or ambiguous next steps. Pick the set and label it before looking at ReplayCue’s output. Have a second reviewer check labels where possible. Freeze the set for evaluation; use a different set for tuning.
- Use the [existing eval format](../evals/README.md) for timestamp-level labels and call-level next-step labels. Run the rules baseline locally:

  ```sh
  cd services/api
  PYTHONPATH=src python -m callsight eval /absolute/private/path/to/labeled-transcripts -v
  ```

  Record the revision and analyzer configuration. If testing an approved local model, run it separately on the same held-out inputs. Report counts alongside precision and recall; a missing category is unmeasured, not perfect.
- Time the same review task manually and with ReplayCue. When two reviewers are available, have them swap methods across calls so each reviewer sees a given call once. If there’s only one reviewer, alternate methods across comparable calls and treat the comparison as directional. Stop the timer when the reviewer records the objection, the commitment or next step, and the timestamp supporting each. Track any import failures separately rather than hiding them in the timing sample.

## 3. Decide whether to widen the pilot

Working targets, not product claims:

- All invited test participants can get into the intended workspace and complete a review.
- Median active review time is at least 25% lower with ReplayCue under comparable conditions.
- No increase in missed material findings compared with the manual review. Investigate unsupported findings and incorrect timestamps before widening.
- Keep real and fictional results separate. If the sample has too few positive examples in a category, extend the pilot before making claims about it.

If the result is promising, try **one** meeting source on an approved test account. Compare what arrives through that connector with what worked through manual import before adding another provider.
