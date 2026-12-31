"use client";

import type { ReactNode } from "react";

export function Pill({ tone = "", children }: { tone?: "" | "ok" | "warn" | "bad" | "info"; children: ReactNode }) {
  return <span className={`pill ${tone}`}>{children}</span>;
}

export function Card({ title, right, children }: { title?: ReactNode; right?: ReactNode; children: ReactNode }) {
  return (
    <section className="card">
      {(title || right) && (
        <div className="card-head">
          {typeof title === "string" ? <h2>{title}</h2> : title}
          {right}
        </div>
      )}
      {children}
    </section>
  );
}

export function Btn(props: {
  children: ReactNode; onClick?: () => void; disabled?: boolean;
  tone?: "primary" | "ghost" | "danger" | "ok" | "" ; small?: boolean; block?: boolean; href?: string;
}) {
  const cls = `btn ${props.tone || ""} ${props.small ? "small" : ""} ${props.block ? "block" : ""}`;
  if (props.href) return <a className={cls} href={props.href}>{props.children}</a>;
  return <button type="button" className={cls} onClick={props.onClick} disabled={props.disabled}>{props.children}</button>;
}

export function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <div className="field">
      <label>{label}</label>
      {children}
      {hint && <span className="hint">{hint}</span>}
    </div>
  );
}

export function Seg<T extends string>({ options, value, onChange }: { options: { key: T; label: string }[]; value: T; onChange: (v: T) => void }) {
  return (
    <div className="seg">
      {options.map((o) => (
        <button key={o.key} className={value === o.key ? "on" : ""} onClick={() => onChange(o.key)}>{o.label}</button>
      ))}
    </div>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <p className="muted" style={{ padding: "6px 0" }}>{children}</p>;
}

/** Shimmering placeholder shown while data is loading. */
export function Skeleton({ style, className = "" }: { style?: React.CSSProperties; className?: string }) {
  return <div className={`skeleton ${className}`} style={style} aria-hidden="true" />;
}

/** A clear empty-state block with an optional icon and hint. */
export function EmptyState({ icon, title, hint }: { icon?: string; title: string; hint?: string }) {
  return (
    <div className="empty-state">
      {icon && <span className="ico" aria-hidden="true">{icon}</span>}
      <div style={{ fontWeight: 600, color: "var(--text)", marginBottom: 4 }}>{title}</div>
      {hint && <div className="hint">{hint}</div>}
    </div>
  );
}
