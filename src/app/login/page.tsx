"use client";

import { useState } from "react";

export default function LoginPage() {
  const [pass, setPass] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit() {
    setBusy(true);
    setErr(null);
    try {
      const r = await fetch("/api/auth/login", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ passphrase: pass }) });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) { setErr(d.error || "Could not log in."); return; }
      window.location.href = "/";
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Network error");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="login-wrap">
      <main className="card login-card">
        <div className="brand" style={{ marginBottom: 14 }}><span className="dot" />Creator Hub</div>
        <p className="muted">Use the passphrase you saved as <span className="mono">APP_PASSPHRASE</span> in Vercel.</p>
        <form onSubmit={(e) => { e.preventDefault(); submit(); }}>
          <div className="field">
            <label htmlFor="p">Passphrase</label>
            <input id="p" type="password" value={pass} onChange={(e) => setPass(e.target.value)} autoComplete="current-password" autoFocus />
          </div>
          {err && <p className="error-text">{err}</p>}
          <button className="btn primary block" type="submit" disabled={busy || !pass}>{busy ? "Checking…" : "Log in"}</button>
        </form>
        <p className="hint" style={{ marginTop: 14 }}>In mock mode the passphrase is <b>demo</b> unless you set your own.</p>
      </main>
    </div>
  );
}
