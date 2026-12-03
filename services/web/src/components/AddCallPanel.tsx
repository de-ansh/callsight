import { useId, useRef, useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import { api } from "../api/endpoints";
import { useAuth } from "../context/AuthContext";

type AddMode = "upload" | "paste";

export function AddCallPanel({ onAdded }: { onAdded: () => void }) {
  const { handleAuthError } = useAuth();
  const navigate = useNavigate();

  const [mode, setMode] = useState<AddMode>("upload");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ text: string; isError: boolean }>({ text: "", isError: false });

  // Upload form state
  const fileRef = useRef<HTMLInputElement>(null);
  const [audioName, setAudioName] = useState("");
  const [repName, setRepName] = useState("");
  const [customerName, setCustomerName] = useState("");
  const [repChannel, setRepChannel] = useState<"left" | "right">("left");

  // Paste form state
  const [textName, setTextName] = useState("");
  const [transcript, setTranscript] = useState("");

  const uploadTabId = useId();
  const pasteTabId = useId();
  const fileId = useId();
  const audioNameId = useId();
  const repNameId = useId();
  const customerNameId = useId();
  const repChannelId = useId();
  const textNameId = useId();
  const transcriptId = useId();

  const handleUpload = async (e: FormEvent) => {
    e.preventDefault();
    const file = fileRef.current?.files?.[0];
    if (!file) {
      setMsg({ text: "Choose a recording first.", isError: true });
      return;
    }
    setBusy(true);
    setMsg({ text: "Working…", isError: false });
    try {
      const form = new FormData();
      form.append("file", file);
      if (audioName.trim()) form.append("call_id", audioName.trim());
      form.append("rep_name", repName.trim());
      form.append("customer_name", customerName.trim());
      form.append("rep_channel", repChannel);
      await api.uploadRecording(form);
      if (fileRef.current) fileRef.current.value = "";
      setAudioName("");
      setMsg({
        text: "Uploaded. Transcription runs in the background; the list updates by itself.",
        isError: false,
      });
      onAdded();
    } catch (err) {
      if (!handleAuthError(err)) {
        setMsg({ text: err instanceof Error ? err.message : "Upload failed", isError: true });
      }
    } finally {
      setBusy(false);
    }
  };

  const handlePaste = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setMsg({ text: "Working…", isError: false });
    try {
      const res = await api.analyzeText({
        call_id: textName.trim() || "pasted",
        transcript,
      });
      setMsg({ text: "Analyzed.", isError: false });
      onAdded();
      navigate(`/calls/${encodeURIComponent(res.id)}`);
    } catch (err) {
      if (!handleAuthError(err)) {
        setMsg({ text: err instanceof Error ? err.message : "Analysis failed", isError: true });
      }
    } finally {
      setBusy(false);
    }
  };

  const switchMode = (next: AddMode) => {
    setMode(next);
    setMsg({ text: "", isError: false });
  };

  return (
    <section className="panel add" aria-label="Add a call">
      <div className="tabs" role="tablist" aria-label="Add call method">
        <button
          id={uploadTabId}
          type="button"
          className="tab"
          role="tab"
          aria-selected={mode === "upload"}
          onClick={() => switchMode("upload")}
        >
          Upload a recording
        </button>
        <button
          id={pasteTabId}
          type="button"
          className="tab"
          role="tab"
          aria-selected={mode === "paste"}
          onClick={() => switchMode("paste")}
        >
          Paste a transcript
        </button>
      </div>

      <div role="tabpanel" aria-labelledby={uploadTabId} hidden={mode !== "upload"}>
        <form onSubmit={handleUpload}>
          <div className="add-row">
            <div>
              <label htmlFor={fileId}>Recording (wav, mp3, m4a, ogg, flac, webm, mp4)</label>
              <input
                ref={fileRef}
                type="file"
                id={fileId}
                accept=".wav,.mp3,.m4a,.ogg,.flac,.webm,.mp4"
              />
            </div>
            <div>
              <label htmlFor={audioNameId}>Call name (optional)</label>
              <input
                type="text"
                id={audioNameId}
                value={audioName}
                onChange={(e) => setAudioName(e.target.value)}
                placeholder="e.g. acme-discovery-1"
              />
            </div>
            <button className="btn primary" type="submit" disabled={busy}>
              Upload and analyze
            </button>
          </div>
          <div className="add-row">
            <div>
              <label htmlFor={repNameId}>Rep's name (optional)</label>
              <input
                type="text"
                id={repNameId}
                value={repName}
                onChange={(e) => setRepName(e.target.value)}
                placeholder="e.g. Alex"
                maxLength={40}
              />
            </div>
            <div>
              <label htmlFor={customerNameId}>Customer's name (optional)</label>
              <input
                type="text"
                id={customerNameId}
                value={customerName}
                onChange={(e) => setCustomerName(e.target.value)}
                placeholder="e.g. Priya"
                maxLength={40}
              />
            </div>
            <div style={{ flex: "0 0 auto", minWidth: 150 }}>
              <label htmlFor={repChannelId}>Rep is on the</label>
              <select
                id={repChannelId}
                value={repChannel}
                onChange={(e) => setRepChannel(e.target.value as "left" | "right")}
              >
                <option value="left">Left channel</option>
                <option value="right">Right channel</option>
              </select>
            </div>
          </div>
          <p className="help">
            Stereo phone recordings get one speaker per channel, and the names above label those channels. For mono
            recordings, rename speakers on the call page afterwards. Nothing leaves your servers.
          </p>
        </form>
      </div>

      <div role="tabpanel" aria-labelledby={pasteTabId} hidden={mode !== "paste"}>
        <form onSubmit={handlePaste}>
          <label htmlFor={textNameId}>Call name (optional)</label>
          <input
            type="text"
            id={textNameId}
            value={textName}
            onChange={(e) => setTextName(e.target.value)}
            placeholder="e.g. acme-discovery-1"
          />
          <label htmlFor={transcriptId}>Transcript: one turn per line, [mm:ss] Speaker: text</label>
          <textarea
            id={transcriptId}
            value={transcript}
            onChange={(e) => setTranscript(e.target.value)}
            placeholder={"[00:00] Alex: Thanks for joining\n[00:05] Priya: The price is too high"}
          />
          <div style={{ marginTop: 10 }}>
            <button className="btn primary" type="submit" disabled={busy}>
              Analyze transcript
            </button>
          </div>
        </form>
      </div>

      <div className={msg.isError ? "msg error" : "msg"} role="status">
        {msg.text}
      </div>
    </section>
  );
}
