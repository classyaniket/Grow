"use client";

import { useState } from "react";
import { AppShell, useApp } from "@/components/AppShell";
import { Btn, Card, Empty, Field, Pill, Skeleton } from "@/components/ui";
import { fmtDateTime, POST_STATUS_LABEL, timeAgo } from "@/lib/format";

const MAX_MB = 100;

const STATUS_TONE: Record<string, "" | "ok" | "warn" | "bad" | "info"> = {
  scheduled: "info", working: "warn", posted: "ok", failed: "bad", cancelled: "",
};

function defaultWhen(): string {
  const d = new Date(Date.now() + 60 * 60_000);
  d.setMinutes(Math.ceil(d.getMinutes() / 5) * 5, 0, 0);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function AccountDot({ color }: { color: string }) {
  return <span style={{ display: "inline-block", width: 9, height: 9, borderRadius: 99, background: color || "#888", marginRight: 5 }} />;
}

export default function LibraryPage() {
  const { state, act, busy, setFlash } = useApp();
  const videos = state?.videos || [];
  const ready = videos.filter((v) => v.status === "ready");
  const posts = state?.posts || [];
  const accounts = state?.accounts || [];
  const posters = state?.posters || {};

  // upload
  const [file, setFile] = useState<File | null>(null);
  const [title, setTitle] = useState("");
  const [desc, setDesc] = useState("");
  const [uploading, setUploading] = useState<string | null>(null);

  // schedule
  const [videoId, setVideoId] = useState("");
  const [platform, setPlatform] = useState<"youtube" | "instagram">("instagram");
  const [accountId, setAccountId] = useState("");
  const [pTitle, setPTitle] = useState("");
  const [caption, setCaption] = useState("");
  const [hashtags, setHashtags] = useState("");
  const [keepFile, setKeepFile] = useState(false);
  const [when, setWhen] = useState(defaultWhen());
  const [captionIdea, setCaptionIdea] = useState<string | null>(null);

  const chosen = ready.find((v) => v.id === (videoId || ready[0]?.id));
  const platformAccounts = accounts.filter((a: any) => a.provider === platform && a.status === "connected");
  const chosenAccount = platformAccounts.find((a: any) => a.id === accountId) || platformAccounts[0];
  const accOf = (id: string) => accounts.find((a: any) => a.id === id);

  function pickFile(f: File | null) {
    setFile(null);
    setFlash(null);
    if (!f) return;
    if (f.size > MAX_MB * 1024 * 1024) {
      setFlash({ text: `This file is ${(f.size / 1048576).toFixed(1)} MB. The Cloudinary free plan accepts up to ${MAX_MB} MB per video. Pick a smaller file, or compress it on your phone first.`, bad: true });
      return;
    }
    setFile(f);
    if (!title) setTitle(f.name.replace(/\.[^.]+$/, ""));
  }

  async function upload() {
    if (!file) { setFlash({ text: "Pick a video file first.", bad: true }); return; }
    if (file.size > MAX_MB * 1024 * 1024) { setFlash({ text: `The limit is ${MAX_MB} MB per video.`, bad: true }); return; }
    setUploading("Saving the video record…");
    const created = await act("/api/videos", {
      action: "upload", title: title.trim() || file.name.replace(/\.[^.]+$/, ""), description: desc,
      size: file.size, mime: file.type || "video/mp4",
    }, "Video saved to the library.");
    if (!created?.ok) { setUploading(null); return; }
    if (created.upload) {
      setUploading("Uploading the file straight to Cloudinary. Keep this page open…");
      try {
        const form = new FormData();
        form.set("file", file);
        form.set("api_key", created.upload.apiKey);
        form.set("timestamp", created.upload.timestamp);
        form.set("folder", created.upload.folder);
        form.set("signature", created.upload.signature);
        const put = await fetch(created.upload.uploadUrl, { method: "POST", body: form });
        const up = await put.json().catch(() => ({}));
        if (!put.ok || !up.public_id) throw new Error(String(up?.error?.message || `Cloudinary said HTTP ${put.status}`));
        await act("/api/videos", { action: "complete", id: created.id, public_id: up.public_id, secure_url: up.secure_url, bytes: Number(up.bytes || file.size) }, "Upload finished. The video is ready to post.");
      } catch (e) {
        setUploading(null);
        setFlash({ text: `The file upload failed: ${e instanceof Error ? e.message : "unknown error"}. Check the Cloudinary keys and try again.`, bad: true });
        return;
      }
    }
    setUploading(null);
    setFile(null);
    setTitle("");
    setDesc("");
  }

  async function submitPost(now: boolean) {
    const v = chosen;
    if (!v) { setFlash({ text: "Pick a video from the library first.", bad: true }); return; }
    if (!chosenAccount) { setFlash({ text: `Connect a ${platform === "youtube" ? "YouTube" : "Instagram"} account first (More → Connections).`, bad: true }); return; }
    const whenIso = now ? new Date().toISOString() : new Date(when).toISOString();
    const created = await act("/api/posts", {
      action: "schedule", videoId: v.id, platform, accountId: chosenAccount.id, scheduledAt: whenIso,
      title: pTitle || (platform === "youtube" ? v.title : ""), caption: caption || v.description || "", hashtags, keepFile,
    }, now ? "Post created. Starting it now…" : "Post scheduled.");
    if (now && created?.ok && created.id) {
      await act("/api/posts", { action: "publish_now", id: created.id }, "Post started.");
    }
  }

  async function askCaption() {
    if (!chosen) return;
    const res = await act("/api/analysis", { kind: "caption", title: pTitle || chosen.title, description: chosen.description, platform }, "Caption idea ready.");
    if (res?.ok) setCaptionIdea(String(res.text || ""));
  }

  return (
    <AppShell title="Library and Schedule">
      <Card title="Upload a video">
        <Field label="Video file" hint={`MP4 from your phone, up to ${MAX_MB} MB. It goes straight from your phone to Cloudinary with a signed upload, not through the app server.`}>
          <input type="file" accept="video/*" onChange={(e) => pickFile(e.target.files?.[0] || null)} />
        </Field>
        <Field label="Title"><input type="text" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="For example: 3-ingredient pasta" /></Field>
        <Field label="Description (optional)"><textarea value={desc} onChange={(e) => setDesc(e.target.value)} placeholder="Short description. It becomes the default caption." /></Field>
        <Btn tone="primary" block onClick={upload} disabled={Boolean(uploading) || Boolean(busy)}>{uploading ? uploading : state?.mock ? "Add video (mock: no file is sent)" : "Upload video"}</Btn>
        <p className="hint" style={{ marginTop: 8 }}>Files delete themselves 3 days after the post succeeds on all its platforms. The record, caption, stats and post links stay. You can keep a file with the &quot;keep the file&quot; switch on a post.</p>
      </Card>

      <Card title={`Videos (${videos.filter((v) => v.status !== "deleted").length})`}>
        {!state && (
          <div className="stack">
            <Skeleton style={{ height: 60 }} />
            <Skeleton style={{ height: 60 }} />
            <Skeleton style={{ height: 60 }} />
          </div>
        )}
        {state && videos.length === 0 && <Empty>No videos yet. Upload one above.</Empty>}
        {videos.map((v: any) => (
          <div className="list-item" key={v.id}>
            <div className="row between">
              <div className="row" style={{ alignItems: "flex-start" }}>
                {v.status !== "deleted" && posters[v.id] && (
                  // Poster picture only. The app never loads the video file for playback.
                  <img src={posters[v.id]} alt="" width={54} height={72} style={{ borderRadius: 8, objectFit: "cover", background: "#1a1d24", flex: "0 0 auto" }} onError={(e) => { (e.currentTarget as HTMLImageElement).style.display = "none"; }} />
                )}
                <div className="grow">
                  <div className="title">{v.title}</div>
                  <div className="hint">{(v.size_bytes / 1048576).toFixed(1)} MB · added {timeAgo(v.created_at)}</div>
                  {v.status === "deleted" && <div className="hint">File deleted from Cloudinary {v.deleted_at ? timeAgo(v.deleted_at) : ""}. The record, captions, stats and post links stay. Upload the video again to post it on another platform.</div>}
                </div>
              </div>
              <Pill tone={v.status === "ready" ? "ok" : v.status === "uploading" ? "warn" : ""}>{v.status === "deleted" ? "file deleted" : v.status}</Pill>
            </div>
            <div className="row" style={{ marginTop: 8 }}>
              <Btn small onClick={() => { setVideoId(v.id); setPlatform("instagram"); setPTitle(""); setCaption(v.description || ""); setWhen(defaultWhen()); }} disabled={v.status !== "ready"}>Use for a post</Btn>
              <Btn small tone="danger" onClick={() => { if (confirm("Delete this video? The file is removed from Cloudinary too.")) act("/api/videos", { action: "delete", id: v.id }, "Video deleted."); }}>Delete</Btn>
            </div>
          </div>
        ))}
      </Card>

      <Card title="New post">
        <Field label="Video">
          <select value={videoId || ready[0]?.id || ""} onChange={(e) => { setVideoId(e.target.value); const v = ready.find((x) => x.id === e.target.value); if (v && platform === "instagram") setCaption(v.description || ""); }}>
            {ready.length === 0 && <option value="">No ready video</option>}
            {ready.map((v: any) => <option key={v.id} value={v.id}>{v.title}</option>)}
          </select>
        </Field>
        <Field label="Platform">
          <select value={platform} onChange={(e) => { setPlatform(e.target.value as "youtube" | "instagram"); setAccountId(""); }}>
            <option value="instagram">Instagram Reel</option>
            <option value="youtube">YouTube video</option>
          </select>
        </Field>
        <Field label="Account" hint={platformAccounts.length === 0 ? "No account connected for this platform. Connect one in More → Connections." : "Each account has its own tokens, name and colour. Up to 2 per platform."}>
          {platformAccounts.length === 0 ? (
            <select disabled><option value="">No connected account</option></select>
          ) : (
            <select value={chosenAccount?.id || ""} onChange={(e) => setAccountId(e.target.value)}>
              {platformAccounts.map((a: any) => <option key={a.id} value={a.id}>{a.name} ({a.handle})</option>)}
            </select>
          )}
        </Field>
        <Field label={platform === "youtube" ? "YouTube title" : "Title (not used on Instagram)"}>
          <input type="text" value={pTitle} onChange={(e) => setPTitle(e.target.value)} placeholder={chosen?.title || "Title"} />
        </Field>
        <Field label="Caption / description">
          <textarea value={caption} onChange={(e) => setCaption(e.target.value)} placeholder="Caption with the call to action, for example: Comment GUIDE and I will send the recipe." />
        </Field>
        <div className="row" style={{ marginBottom: 10 }}>
          <Btn small onClick={askCaption} disabled={Boolean(busy) || !chosen}>Caption idea (optional, Gemini)</Btn>
          {captionIdea && <Btn small tone="ghost" onClick={() => { setCaption(captionIdea); setCaptionIdea(null); }}>Use this idea</Btn>}
        </div>
        {captionIdea && <div className="list-item" style={{ marginBottom: 10 }}><div className="hint">Optional idea. Nothing changes until you tap &quot;Use this idea&quot;.</div><div style={{ whiteSpace: "pre-wrap" }}>{captionIdea}</div></div>}
        <Field label="Hashtags"><input type="text" value={hashtags} onChange={(e) => setHashtags(e.target.value)} placeholder="#recipe #reels" /></Field>
        <Field label="Date and time (your phone time)" hint="The scheduler starts it within about 5 minutes of this time.">
          <input type="datetime-local" value={when} onChange={(e) => setWhen(e.target.value)} />
        </Field>
        <div className="check">
          <input id="keep" type="checkbox" checked={keepFile} onChange={(e) => setKeepFile(e.target.checked)} />
          <label htmlFor="keep">Keep the file after posting (do not auto-delete it 3 days after it succeeds)</label>
        </div>
        <div className="row">
          <Btn tone="primary" onClick={() => submitPost(false)} disabled={Boolean(busy) || !chosen || !chosenAccount}>Schedule</Btn>
          <Btn onClick={() => submitPost(true)} disabled={Boolean(busy) || !chosen || !chosenAccount}>Post now</Btn>
        </div>
      </Card>

      <Card title={`Posts (${posts.length})`}>
        {posts.length === 0 && <Empty>No posts yet.</Empty>}
        {posts.map((p: any) => {
          const acc = accOf(p.account_id);
          const video = videos.find((v: any) => v.id === p.video_id);
          return (
            <div className="list-item" key={p.id}>
              <div className="row between">
                <div className="grow">
                  <div className="title">{p.title || p.caption?.slice(0, 60) || "Untitled"}</div>
                  <div className="hint">
                    <AccountDot color={acc?.color || ""} />
                    {p.platform === "youtube" ? "YouTube" : "Instagram"} · {acc ? `${acc.name} (${acc.handle})` : "account missing"} · {fmtDateTime(p.scheduled_at)} ({timeAgo(p.scheduled_at)}) · tries: {p.attempts}
                  </div>
                  {video?.status === "deleted" && <div className="hint">The video file was deleted from Cloudinary. The record and link stay.</div>}
                </div>
                <Pill tone={STATUS_TONE[p.status] || ""}>{POST_STATUS_LABEL[p.status] || p.status}</Pill>
              </div>
              {p.last_error && <div className="error-text" style={{ marginTop: 6 }}>{p.last_error}</div>}
              {p.external_url && <div style={{ marginTop: 6 }}><a href={p.external_url} target="_blank" rel="noreferrer">Open the post ↗</a></div>}
              <div className="check" style={{ marginTop: 8 }}>
                <input id={`keep_${p.id}`} type="checkbox" checked={Boolean(p.keep_file)} onChange={(e) => act("/api/posts", { action: "keep_file", id: p.id, keepFile: e.target.checked }, e.target.checked ? "File will be kept after posting." : "File will auto-delete 3 days after posting.")} />
                <label htmlFor={`keep_${p.id}`}>Keep the file (no 3-day auto-delete for this video)</label>
              </div>
              <div className="row" style={{ marginTop: 8 }}>
                {["failed", "scheduled"].includes(p.status) && <Btn small tone="primary" onClick={() => act("/api/posts", { action: "retry", id: p.id }, "Retry finished.")} disabled={Boolean(busy)}>Retry now</Btn>}
                {p.status === "scheduled" && <Btn small onClick={() => act("/api/posts", { action: "publish_now", id: p.id }, "Post started.")} disabled={Boolean(busy)}>Publish now</Btn>}
                {p.status !== "posted" && p.status !== "cancelled" && <Btn small tone="danger" onClick={() => act("/api/posts", { action: "cancel", id: p.id }, "Post cancelled.")} disabled={Boolean(busy)}>Cancel</Btn>}
              </div>
            </div>
          );
        })}
      </Card>
    </AppShell>
  );
}
