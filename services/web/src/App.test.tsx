import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import App from "./App";

function jsonResponse(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json" },
  });
}

describe("Callsight React UI", () => {
  beforeEach(() => {
    localStorage.clear();
    window.location.hash = "#/";
    vi.restoreAllMocks();
  });

  it("shows sign-in form when unauthenticated and signs in with an API key", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url === "/health") return jsonResponse({ status: "ok", version: "0.7.0" });
      if (url === "/auth/config") return jsonResponse({ sso: false, google: false });
      if (url === "/auth/me") {
        const key = localStorage.getItem("callsight.apiKey");
        if (!key) return jsonResponse({ detail: "Unauthorized" }, 401);
        return jsonResponse({ actor: "key:dev", org_id: "org-1", admin: true, semantic_search: false });
      }
      if (url.startsWith("/v1/calls")) {
        return jsonResponse([
          {
            id: "c1",
            external_id: "acme-intro",
            source: "text",
            status: "done",
            duration_s: 120,
            created_at: "2026-12-01T10:00:00Z",
            score: 88,
            insight_count: 2,
            high_count: 1,
            medium_count: 0,
          },
        ]);
      }
      return jsonResponse({}, 404);
    });

    render(<App />);

    expect(await screen.findByRole("heading", { name: "Sign in to Callsight" })).toBeInTheDocument();
    const input = screen.getByLabelText("API key");
    await userEvent.type(input, "cs_test_secret");
    await userEvent.click(screen.getByRole("button", { name: "Continue with key" }));

    expect(await screen.findByRole("heading", { name: "Calls" })).toBeInTheDocument();
    expect(await screen.findByText("acme-intro")).toBeInTheDocument();
    expect(screen.getByText("1 high")).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalled();
  });

  it("shows overview metrics, links to flagged calls, and opens the add call form", async () => {
    window.location.hash = "#/overview";
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url === "/health") return jsonResponse({ status: "ok", version: "0.7.0" });
      if (url === "/auth/me") {
        return jsonResponse({ actor: "key:dev", org_id: "org-1", admin: true, semantic_search: false });
      }
      if (url === "/v1/trends?days=30") {
        return jsonResponse({
          totals: { calls: 1, avg_score: 82, calls_without_next_step: 1, calls_with_high: 1 },
          weekly: [{ week: "2026-11-30", calls: 1, calls_with_high: 1 }],
          needs_attention: [{ id: "c1", external_id: "Acme renewal", high_count: 1, medium_count: 0 }],
        });
      }
      if (url === "/v1/calls?limit=6" || url === "/v1/calls?limit=200") {
        return jsonResponse([{
          id: "c1", external_id: "Acme renewal", source: "text", status: "done", score: 82,
          created_at: "2026-12-01T10:00:00Z", high_count: 1, medium_count: 0, insight_count: 1,
        }]);
      }
      return jsonResponse({}, 404);
    });

    render(<App />);

    const attention = await screen.findByRole("region", { name: "Needs attention" });
    expect(within(attention).getByRole("link", { name: "Acme renewal" })).toHaveAttribute("href", "#/calls/c1");
    expect(within(screen.getByRole("region", { name: "Recent calls table" })).getByText("82")).toBeVisible();
    expect(screen.getByRole("link", { name: "Overview" })).toHaveAttribute("aria-current", "page");

    await userEvent.click(screen.getByRole("link", { name: "+ Add a call" }));
    expect(await screen.findByRole("tab", { name: "Paste a transcript" })).toBeVisible();
    await userEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(screen.queryByRole("tab", { name: "Paste a transcript" })).not.toBeInTheDocument();
  });

  it("renders call detail, highlights evidence on click, and confirms delete via native dialog", async () => {
    localStorage.setItem("callsight.apiKey", "cs_test");
    window.location.hash = "#/calls/call-123";
    let deleted = false;

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url === "/health") return jsonResponse({ status: "ok", version: "0.7.0" });
      if (url === "/auth/me") {
        return jsonResponse({ actor: "key:dev", org_id: "org-1", admin: true, semantic_search: false });
      }
      if (url === "/v1/deals") return jsonResponse([]);
      if (url === "/v1/calls/call-123" && init?.method === "DELETE") {
        deleted = true;
        return new Response(null, { status: 204 });
      }
      if (url === "/v1/calls/call-123") {
        return jsonResponse({
          id: "call-123",
          call_id: "pricing-review",
          source: "text",
          status: "done",
          error: null,
          has_recording: false,
          recording_link: null,
          rep_speaker: "Alex",
          created_at: "2026-12-01T10:00:00Z",
          duration_s: 90,
          speakers: ["Alex", "Priya"],
          talk_share: { Alex: 0.45, Priya: 0.55 },
          summary: "Discussed pricing and rollout.",
          stats: {
            score: 82,
            rep: "Alex",
            longest_monologue_s: 20,
            questions: 4,
            switches_per_min: 3.2,
            rubric: [{ label: "Talk balance", points: 25, weight: 25 }],
          },
          insights: [
            {
              kind: "pricing_objection",
              title: "Pricing concern raised",
              detail: "Customer flagged budget constraint.",
              severity: "high",
              evidence: [{ segment_id: 1, start_s: 12, speaker: "Priya", quote: "It is expensive." }],
            },
          ],
          segments: [
            { id: 0, start_s: 0, speaker: "Alex", text: "Hi Priya, thanks for joining." },
            { id: 1, start_s: 12, speaker: "Priya", text: "It is expensive." },
          ],
          comments: [],
          trackers: [],
          deal: null,
        });
      }
      if (url.startsWith("/v1/calls?")) return jsonResponse([]);
      return jsonResponse({}, 404);
    });

    render(<App />);

    expect(await screen.findByRole("heading", { name: "pricing-review" })).toBeInTheDocument();
    expect(screen.getByText("Call score 82/100")).toBeInTheDocument();
    expect(screen.getByLabelText("Speaker timeline")).toBeInTheDocument();

    const transcriptSearch = screen.getByLabelText("Search within transcript");
    await userEvent.type(transcriptSearch, "expensive");
    expect(document.getElementById("seg-0")).toBeNull();
    expect(document.getElementById("seg-1")).toBeInTheDocument();
    await userEvent.clear(transcriptSearch);
    expect(document.getElementById("seg-0")).toBeInTheDocument();

    const evidenceBtn = screen.getByRole("button", { name: "Jump to 00:12, Priya" });
    await userEvent.click(evidenceBtn);
    await waitFor(() => {
      expect(document.getElementById("seg-1")).toHaveClass("hit");
    });

    await userEvent.click(screen.getByRole("button", { name: "Comments" }));
    expect(screen.getByLabelText("Add coaching note")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Highlights" }));
    expect(screen.getByRole("button", { name: "Jump to 00:12, Priya" })).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "Delete call" }));
    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getByRole("heading", { name: "Delete call?" })).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole("button", { name: "Delete call" }));

    await waitFor(() => expect(deleted).toBe(true));
  });

  it("toggles Trends chart/table view and saves competitors in Settings", async () => {
    localStorage.setItem("callsight.apiKey", "cs_test");
    window.location.hash = "#/trends";
    let savedCompetitors: string[] = [];

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url === "/health") return jsonResponse({ status: "ok", version: "0.7.0" });
      if (url === "/auth/me") {
        return jsonResponse({ actor: "key:dev", org_id: "org-1", admin: false, semantic_search: false });
      }
      if (url.startsWith("/v1/trends")) {
        return jsonResponse({
          days: 30,
          totals: { calls: 4, avg_score: 79, calls_without_next_step: 1, calls_with_high: 2 },
          kinds: [{ kind: "pricing_objection", calls: 2 }],
          competitors: [{ name: "Gong", calls: 1 }],
          trackers: [],
          weekly: [{ week: "2026-11-23", calls: 4, calls_with_high: 2 }],
          needs_attention: [],
          reps: [],
        });
      }
      if (url === "/v1/settings" && init?.method === "PUT") {
        const body = JSON.parse(String(init.body));
        savedCompetitors = body.competitors;
        return jsonResponse({ competitors: savedCompetitors, trackers: [] });
      }
      if (url === "/v1/settings") {
        return jsonResponse({ competitors: ["Gong"], trackers: [] });
      }
      if (url === "/v1/settings/gemini") {
        return jsonResponse({
          configured: false,
          env_configured: false,
          model: "gemini-3-flash-preview",
          default_model: "gemini-3-flash-preview",
        });
      }
      if (url === "/v1/connectors") {
        return jsonResponse({
          zoom: { configured: false, webhook_url: "http://localhost:8000/v1/orgs/1/connectors/zoom/webhook" },
          google_meet: { configured: false, redirect_uri: "http://localhost:8000/v1/connectors/google/callback", connections: [] },
          hubspot: { configured: false },
        });
      }
      if (url === "/v1/access") {
        return jsonResponse({ keys: [], domains: [], admins: [], sign_ins: [] });
      }
      return jsonResponse({}, 404);
    });

    render(<App />);

    expect(await screen.findByRole("heading", { name: "Trends" })).toBeInTheDocument();
    const toggleButtons = screen.getAllByRole("button", { name: "Show as table" });
    await userEvent.click(toggleButtons[0]);
    expect(screen.getByRole("button", { name: "Show as chart" })).toBeInTheDocument();

    await userEvent.click(screen.getByRole("link", { name: "Settings" }));
    const compBox = await screen.findByLabelText("Competitor names");
    await userEvent.clear(compBox);
    await userEvent.type(compBox, "Gong\nChorus");
    const saveButtons = screen.getAllByRole("button", { name: "Save" });
    await userEvent.click(saveButtons[0]);

    expect(await screen.findByText(/Saved 2 competitor name\(s\)/)).toBeInTheDocument();
    expect(savedCompetitors).toEqual(["Gong", "Chorus"]);
  });

  it("submits pasted transcript from AddCallPanel and navigates to the new call", async () => {
    localStorage.setItem("callsight.apiKey", "cs_test");
    let analyzedPayload: { call_id: string; transcript: string } | null = null;

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url === "/health") return jsonResponse({ status: "ok", version: "0.7.0" });
      if (url === "/auth/me") {
        return jsonResponse({ actor: "key:dev", org_id: "org-1", admin: false, semantic_search: false });
      }
      if (url === "/v1/analyze" && init?.method === "POST") {
        analyzedPayload = JSON.parse(String(init.body));
        return jsonResponse({ id: "new-call-1" });
      }
      if (url === "/v1/calls/new-call-1") {
        return jsonResponse({
          id: "new-call-1",
          call_id: "demo-call",
          source: "text",
          status: "done",
          error: null,
          has_recording: false,
          recording_link: null,
          rep_speaker: "Alex",
          created_at: "2026-12-01T10:00:00Z",
          duration_s: 30,
          speakers: ["Alex", "Priya"],
          talk_share: { Alex: 0.5, Priya: 0.5 },
          summary: "Quick intro.",
          stats: null,
          insights: [],
          segments: [{ id: 0, start_s: 0, speaker: "Alex", text: "Hello!" }],
          comments: [],
          trackers: [],
          deal: null,
        });
      }
      if (url === "/v1/deals") return jsonResponse([]);
      if (url.startsWith("/v1/calls?")) return jsonResponse([]);
      return jsonResponse({}, 404);
    });

    render(<App />);

    const pasteTab = await screen.findByRole("tab", { name: "Paste a transcript" });
    await userEvent.click(pasteTab);

    const pastePanel = screen.getByRole("tabpanel", { name: "Paste a transcript" });
    await userEvent.type(within(pastePanel).getByLabelText("Call name (optional)"), "demo-call");
    await userEvent.type(
      within(pastePanel).getByLabelText("Transcript: one turn per line, [mm:ss] Speaker: text"),
      "[[00:00] Alex: Hello!",
    );
    await userEvent.click(within(pastePanel).getByRole("button", { name: "Analyze transcript" }));

    expect(await screen.findByRole("heading", { name: "demo-call" })).toBeInTheDocument();
    expect(analyzedPayload).toEqual({ call_id: "demo-call", transcript: "[00:00] Alex: Hello!" });
  });

  it("allows admins to save and remove an encrypted Gemini API key in Settings", async () => {
    localStorage.setItem("callsight.apiKey", "cs_admin");
    window.location.hash = "#/settings";
    let geminiState = {
      configured: false,
      env_configured: false,
      model: "gemini-3-flash-preview",
      default_model: "gemini-3-flash-preview",
    };

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url === "/health") return jsonResponse({ status: "ok", version: "0.7.0" });
      if (url === "/auth/me") {
        return jsonResponse({ actor: "key:admin", org_id: "org-1", admin: true, semantic_search: false });
      }
      if (url === "/v1/settings") return jsonResponse({ competitors: [], trackers: [] });
      if (url === "/v1/settings/gemini" && init?.method === "PUT") {
        const body = JSON.parse(String(init.body));
        geminiState = {
          configured: body.api_key === "" ? false : Boolean(body.api_key || geminiState.configured),
          env_configured: false,
          model: body.model || geminiState.default_model,
          default_model: "gemini-3-flash-preview",
        };
        return jsonResponse(geminiState);
      }
      if (url === "/v1/settings/gemini") return jsonResponse(geminiState);
      if (url === "/v1/connectors") {
        return jsonResponse({
          zoom: { configured: false, webhook_url: "http://localhost:8000/v1/orgs/1/connectors/zoom/webhook" },
          google_meet: { configured: false, redirect_uri: "http://localhost:8000/v1/connectors/google/callback", connections: [] },
          hubspot: { configured: false },
        });
      }
      if (url === "/v1/access") return jsonResponse({ keys: [], domains: [], admins: [], sign_ins: [] });
      return jsonResponse({}, 404);
    });

    render(<App />);

    const geminiSection = await screen.findByRole("region", { name: "Gemini LLM" });
    const keyInput = await within(geminiSection).findByLabelText("Gemini API key");
    await userEvent.type(keyInput, "AIza_test_key");
    await userEvent.click(within(geminiSection).getByRole("button", { name: "Save" }));

    expect(
      await within(geminiSection).findByText(/Gemini key saved \(gemini-3-flash-preview\)/),
    ).toBeInTheDocument();

    await userEvent.click(within(geminiSection).getByRole("button", { name: "Remove key" }));
    const dialog = screen.getByRole("dialog");
    await userEvent.click(within(dialog).getByRole("button", { name: "Remove key" }));

    expect(await within(geminiSection).findByText("Gemini API key removed.")).toBeInTheDocument();
  });
});
