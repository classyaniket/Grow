"use client";

import { AppShell, useApp } from "@/components/AppShell";
import { Card, Empty, Pill } from "@/components/ui";

export default function LimitsPage() {
  const { state } = useApp();
  return (
    <AppShell title="Free services and limits">
      <Card title="Estimate from your stored data">
        <p className="hint" style={{ marginBottom: 8 }}>These numbers come from your own rows and files. They are estimates, not live billing data. Check the provider dashboard for exact usage.</p>
        {(state?.usage || []).map((u) => (
          <div className="log-row" key={u.label}>
            <div className="row between"><span>{u.label}</span><span className="hint">{u.value}</span></div>
            {u.pct != null && (
              <div style={{ height: 6, borderRadius: 4, background: "#1c2028", marginTop: 4 }}>
                <div style={{ height: 6, borderRadius: 4, width: `${Math.max(2, Math.min(100, u.pct))}%`, background: u.pct > 80 ? "#fb7185" : u.pct > 50 ? "#fbbf24" : "#34d399" }} />
              </div>
            )}
          </div>
        ))}
      </Card>

      {(state?.services || []).length === 0 && <Card><Empty>Loading services…</Empty></Card>}
      {(state?.services || []).map((s) => (
        <Card key={s.name} title={s.name}>
          <p><b>What it is for:</b> {s.use}</p>
          <p><b>Free limit:</b> {s.free_limit}</p>
          <p style={{ marginBottom: 6 }}><b>Closest limit to watch:</b> {s.watch}</p>
          <div className="row">
            <Pill>Free tier</Pill>
            <span className="hint mono">{s.where}</span>
          </div>
        </Card>
      ))}
    </AppShell>
  );
}
