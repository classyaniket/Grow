"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { useApp } from "./useApp";
import { useTheme } from "./useTheme";

const TABS = [
  { href: "/", label: "Home", ico: "◎" },
  { href: "/library", label: "Library", ico: "▶" },
  { href: "/dm", label: "DM", ico: "✉" },
  { href: "/stats", label: "Stats", ico: "↗" },
  { href: "/more", label: "More", ico: "⋯" },
];

function ThemeToggle() {
  const { theme, toggle } = useTheme();
  return (
    <button
      type="button"
      className="theme-toggle"
      onClick={toggle}
      aria-label={`Switch to ${theme === "dark" ? "light" : "dark"} theme`}
      title={`Switch to ${theme === "dark" ? "light" : "dark"} theme`}
    >
      {theme === "dark" ? "☀" : "☾"}
    </button>
  );
}

export function AppShell({ title, children, plain }: { title: string; children: ReactNode; plain?: boolean }) {
  const path = usePathname();
  if (plain) return <div className="shell"><div className="topbar"><div className="brand"><span className="dot" />{title}</div><ThemeToggle /></div>{children}</div>;
  return (
    <div className="shell">
      <header className="topbar">
        <div className="brand"><span className="dot" />{title}</div>
        <ThemeToggle />
      </header>
      <AppBody>{children}</AppBody>
      <nav className="nav">
        <div className="nav-inner">
          {TABS.map((t) => (
            <Link key={t.href} href={t.href} className={path === t.href ? "active" : ""}>
              <span className="ico">{t.ico}</span>
              <span>{t.label}</span>
            </Link>
          ))}
        </div>
      </nav>
    </div>
  );
}

function AppBody({ children }: { children: ReactNode }) {
  const { state, flash, busy, loadError, setFlash } = useApp();
  return (
    <>
      {state?.mock && (
        <div className="banner-mock">
          <b>Mock mode is ON.</b> Demo data only. No real YouTube, Instagram or Gemini call is made. Turn it off by removing <span className="mono">MOCK_MODE</span> in Vercel and redeploying.
        </div>
      )}
      {loadError && <div className="flash bad">{loadError}</div>}
      {flash && (
        <div className={`flash ${flash.bad ? "bad" : ""}`} onClick={() => setFlash(null)}>
          {flash.text}
          <div className="hint" style={{ marginTop: 4 }}>Tap to close.</div>
        </div>
      )}
      {busy && <div className="hint" style={{ marginBottom: 8 }}>Working…</div>}
      {children}
    </>
  );
}

/** Small shared hook for pages that live inside AppShell. `useApp` returns fresh state per component. */
export { useApp };
