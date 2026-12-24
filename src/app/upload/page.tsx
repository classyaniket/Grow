"use client";

import { useCallback, useEffect, useState } from "react";

const MAX_MB = 100;

type TokenState =
  | { phase: "loading" }
  | { phase: "bad"; reason: string }
  | { phase: "ready"; valid: boolean; reason?: string; note?: string | null; expires_at?: string; mock?: boolean };

export default function UploadPage() {
  const [token, setToken] = useState("");
  const [info, setInfo] = useState<TokenState>({ phase: "loading" });
  const [title, setTitle] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<{ id: string; title: string; mb: string } | null>(null);

  const loadToken = useCallback(async (t: string) => {
    setInfo({ phase: "loading" });
    try {
      const r = await fetch(`/api/upload-token?t=${encodeURIComponent(t)}`, { cache: "no-store" });
      const d = await r.json().catch(() => ({}));
      if (!r.ok || !d.ok) {
        setInfo({ phase: "ready", valid: false, reason: String(d.reason || d.error || "This upload link is not valid.") });
        return;
      }
      setInfo({ phase: "ready", valid: Boolean(d.valid), reason: d.reason, note: d.note, expires_at: d.expires_at, mock: Boolean(d.mock) });
      if (d.note && !title) setTitle(String(d.note));
    } catch {
      setInfo({ phase: "bad", reason: "Could not check the link. Check your internet and open the link again." });
    }
  }, [title]);

  useEffect(() => {
    const t = new URLSearchParams(window.location.search).get("t") || "";
    setToken(t);
    if (!t) { setInfo({ phase: "bad", reason: "No upload token in the link. Ask Claude for a new upload link." }); return; }
    loadToken(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function pickFile(f: File | null) {
    setFileError(null);
    setError(null);
    if (!f) { setFile(null); return; }
    if (f.size > MAX_MB * 1024 * 1024) {
      setFile(null);
      setFileError(`This file is ${(f.size / 1048576).toFixed(1)} MB. The Cloudinary free plan accepts up to ${MAX_MB} MB per video. Pick a smaller file, or compress it on your phone first.`);
      return;
    }
    setFile(f);
    if (!title) setTitle(f.name.replace(/\.[^.]+$/, ""));
  }

  async function upload() {
    if (!file) { setError("Pick a video file first."); return; }
    if (!title.trim()) { setError("Add a title for the video."); return; }
    setError(null);
    try {
      setBusy("1 of 2: getting a signed upload from the app…");
      const r1 = await fetch("/api/videos", {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: "upload", upload_token: token, title: title.trim(), size: file.size, mime: file.type || "video/mp4" }),
      });
      const d1 = await r1.json().catch(() => ({}));
      if (!r1.ok || !d1.ok) throw new Error(String(d1.error || `The app said HTTP ${r1.status}.`));

      if (d1.mock) {
        setBusy("Mock mode: saving a demo video…");
        const r3 = await fetch("/api/videos", {
          method: "POST", headers: { "content-type": "application/json" },
          body: JSON.stringify({ action: "complete", upload_token: token, id: d1.id }),
        });
        const d3 = await r3.json().catch(() => ({}));
        if (!r3.ok || !d3.ok) throw new Error(String(d3.error || "Mock save failed."));
      } else {
        if (!d1.upload) throw new Error("The app did not return Cloudinary upload details.");
        setBusy("2 of 2: uploading the video straight to Cloudinary. Keep this page open…");
        const form = new FormData();
        form.set("file", file);
        form.set("api_key", d1.upload.apiKey);
        form.set("timestamp", d1.upload.timestamp);
        form.set("folder", d1.upload.folder);
        form.set("signature", d1.upload.signature);
        const put = await fetch(d1.upload.uploadUrl, { method: "POST", body: form });
        const up = await put.json().catch(() => ({}));
        if (!put.ok || !up.public_id) throw new Error(String(up?.error?.message || `Cloudinary said HTTP ${put.status}.`));
        if (Number(up.bytes || 0) > MAX_MB * 1024 * 1024) {
          throw new Error(`This file is ${(Number(up.bytes) / 1048576).toFixed(1)} MB. The limit is ${MAX_MB} MB per video.`);
        }
        setBusy("Saving the video record…");
        const r3 = await fetch("/api/videos", {
          method: "POST", headers: { "content-type": "application/json" },
          body: JSON.stringify({ action: "complete", upload_token: token, id: d1.id, public_id: up.public_id, secure_url: up.secure_url, bytes: Number(up.bytes || file.size) }),
        });
        const d3 = await r3.json().catch(() => ({}));
        if (!r3.ok || !d3.ok) throw new Error(String(d3.error || "The app could not save the video record."));
      }
      setDone({ id: d1.id, title: title.trim(), mb: (file.size / 1048576).toFixed(1) });
      setBusy(null);
    } catch (e) {
      setBusy(null);
      setError(e instanceof Error ? e.message : "Upload failed.");
    }
  }

  return (
    <div className="shell">
      <header className="topbar"><div className="brand"><span className="dot" />Upload a video</div></header>
      <main className="page" style={{ maxWidth: 560 }}>
        {info.phase === "loading" && <div className="card"><p>Checking the link…</p></div>}

        {info.phase === "bad" && <div className="card"><div className="error-text">{info.reason}</div></div>}

        {info.phase === "ready" && !info.valid && (
          <div className="card">
            <div className="error-text">{info.reason || "This upload link cannot be used."}</div>
            <p className="hint" style={{ marginTop: 10 }}>Go back to Claude and ask for a new upload link.</p>
          </div>
        )}

        {info.phase === "ready" && info.valid && done && (
          <div className="card">
            <h2>Ho gayi!</h2>
            <p><b>{done.title}</b> ({done.mb} MB) is now in the library.</p>
            <p className="hint">Go back to Claude and say &quot;ho gayi&quot;. Claude will check the upload and then post it where you tell it.</p>
            <p className="hint">The video file is on Cloudinary now. It deletes itself 3 days after it is posted on all its platforms, unless you turn on &quot;keep the file&quot;.</p>
          </div>
        )}

        {info.phase === "ready" && info.valid && !done && (
          <div className="card">
            {info.mock && <div className="banner-mock" style={{ marginBottom: 10 }}><b>Mock mode.</b> No real file is sent. A demo video record is added.</div>}
            <div className="field">
              <label>Video file</label>
              <input type="file" accept="video/*" onChange={(e) => pickFile(e.target.files?.[0] || null)} />
              <span className="hint">Up to {MAX_MB} MB. The file goes straight from your phone to Cloudinary. It does not pass through the app server.</span>
              {file && <span className="hint">{file.name} · {(file.size / 1048576).toFixed(1)} MB</span>}
              {fileError && <span className="error-text">{fileError}</span>}
            </div>
            <div className="field">
              <label>Title</label>
              <input type="text" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="For example: 3-ingredient pasta" />
            </div>
            {error && <div className="error-text" style={{ marginBottom: 8 }}>{error}</div>}
            <button type="button" className="btn primary block" onClick={upload} disabled={Boolean(busy) || !file}>
              {busy || (info.mock ? "Add video (mock)" : "Upload video")}
            </button>
            <p className="hint" style={{ marginTop: 10 }}>This link works once and expires at {info.expires_at ? new Date(info.expires_at).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", hour12: false }) : "?"}.</p>
          </div>
        )}
      </main>
    </div>
  );
}
