import type { SVGProps } from 'react';

type P = SVGProps<SVGSVGElement>;
const base = { fill: 'none', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const };

export const Icon = {
  Dashboard: (p: P) => (
    <svg width="20" height="20" viewBox="0 0 24 24" {...base} {...p}><rect x="3" y="3" width="7.5" height="7.5" rx="1.5"/><rect x="13.5" y="3" width="7.5" height="7.5" rx="1.5"/><rect x="3" y="13.5" width="7.5" height="7.5" rx="1.5"/><rect x="13.5" y="13.5" width="7.5" height="7.5" rx="1.5"/></svg>
  ),
  Subs: (p: P) => (
    <svg width="20" height="20" viewBox="0 0 24 24" {...base} {...p}><path d="M4 7h16M4 12h16M4 17h10"/></svg>
  ),
  Calendar: (p: P) => (
    <svg width="20" height="20" viewBox="0 0 24 24" {...base} {...p}><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M16 3v4M8 3v4M3 10h18"/></svg>
  ),
  Analytics: (p: P) => (
    <svg width="20" height="20" viewBox="0 0 24 24" {...base} {...p}><path d="M4 20h16M7 16V9m5 7V5m5 11v-7"/></svg>
  ),
  Sparkles: (p: P) => (
    <svg width="20" height="20" viewBox="0 0 24 24" {...base} {...p}><path d="M11 3.5 12.7 8l4.5 1.7-4.5 1.7L11 15.9l-1.7-4.5L4.8 9.7 9.3 8 11 3.5Z"/><path d="M18.5 15.5l.7 1.8 1.8.7-1.8.7-.7 1.8-.7-1.8-1.8-.7 1.8-.7.7-1.8Z"/><path d="M5 3.5l.5 1.3 1.3.5-1.3.5L5 7.1l-.5-1.3-1.3-.5 1.3-.5L5 3.5Z"/></svg>
  ),
  Settings: (p: P) => (
    <svg width="20" height="20" viewBox="0 0 24 24" {...base} {...p}><path d="M12.5 2.75h-1a1 1 0 0 0-1 1v1.02a7.5 7.5 0 0 0-1.8.75L7.98 4.8a1 1 0 0 0-1.42 0l-.7.7a1 1 0 0 0 0 1.42l.72.72c-.32.56-.57 1.16-.74 1.8H4.75a1 1 0 0 0-1 1v1a1 1 0 0 0 1 1h1.09c.17.64.42 1.24.74 1.8l-.72.72a1 1 0 0 0 0 1.42l.7.7a1 1 0 0 0 1.42 0l.72-.72c.56.32 1.16.57 1.8.75v1.08a1 1 0 0 0 1 1h1a1 1 0 0 0 1-1v-1.08c.64-.18 1.24-.43 1.8-.75l.72.72a1 1 0 0 0 1.42 0l.7-.7a1 1 0 0 0 0-1.42l-.72-.72c.32-.56.57-1.16.75-1.8h1.08a1 1 0 0 0 1-1v-1a1 1 0 0 0-1-1h-1.08a7.5 7.5 0 0 0-.75-1.8l.72-.72a1 1 0 0 0 0-1.42l-.7-.7a1 1 0 0 0-1.42 0l-.72.72a7.5 7.5 0 0 0-1.8-.75V3.75a1 1 0 0 0-1-1Z"/><circle cx="12" cy="12" r="2.75"/></svg>
  ),
  Plus: (p: P) => (
    <svg width="18" height="18" viewBox="0 0 24 24" {...base} {...p}><path d="M12 5v14M5 12h14"/></svg>
  ),
  Search: (p: P) => (
    <svg width="18" height="18" viewBox="0 0 24 24" {...base} {...p}><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>
  ),
  Edit: (p: P) => (
    <svg width="16" height="16" viewBox="0 0 24 24" {...base} {...p}><path d="M4 20h4l10.2-10.2a1 1 0 0 0 0-1.4l-2.6-2.6a1 1 0 0 0-1.4 0L4 16v4Z"/></svg>
  ),
  Trash: (p: P) => (
    <svg width="16" height="16" viewBox="0 0 24 24" {...base} {...p}><path d="M5 7h14m-9 3v6m4-6v6M6 7l1 12a1 1 0 0 0 1 1h8a1 1 0 0 0 1-1l1-12M9 7V5a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/></svg>
  ),
  X: (p: P) => (
    <svg width="18" height="18" viewBox="0 0 24 24" {...base} {...p}><path d="M6 6l12 12M18 6 6 18"/></svg>
  ),
  ChevronLeft: (p: P) => (
    <svg width="18" height="18" viewBox="0 0 24 24" {...base} {...p}><path d="m15 18-6-6 6-6"/></svg>
  ),
  ChevronRight: (p: P) => (
    <svg width="18" height="18" viewBox="0 0 24 24" {...base} {...p}><path d="m9 6 6 6-6 6"/></svg>
  ),
  ArrowUpRight: (p: P) => (
    <svg width="16" height="16" viewBox="0 0 24 24" {...base} {...p}><path d="M7 17 17 7M7 7h10v10"/></svg>
  ),
  TrendUp: (p: P) => (
    <svg width="16" height="16" viewBox="0 0 24 24" {...base} {...p}><path d="m4 14 5-5 4 4 7-8"/><path d="M14 5h6v6"/></svg>
  ),
  TrendDown: (p: P) => (
    <svg width="16" height="16" viewBox="0 0 24 24" {...base} {...p}><path d="m4 10 5 5 4-4 7 8"/><path d="M20 13v6h-6"/></svg>
  ),
  Check: (p: P) => (
    <svg width="16" height="16" viewBox="0 0 24 24" {...base} {...p}><path d="m5 12 4 4 10-9"/></svg>
  ),
  Download: (p: P) => (
    <svg width="18" height="18" viewBox="0 0 24 24" {...base} {...p}><path d="M12 3v12m0 0 4-4m-4 4-4-4M5 19h14"/></svg>
  ),
  Upload: (p: P) => (
    <svg width="18" height="18" viewBox="0 0 24 24" {...base} {...p}><path d="M12 15V3m0 0 4 4m-4-4-4 4M5 19h14"/></svg>
  ),
  Logout: (p: P) => (
    <svg width="18" height="18" viewBox="0 0 24 24" {...base} {...p}><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9"/></svg>
  ),
  Bell: (p: P) => (
    <svg width="18" height="18" viewBox="0 0 24 24" {...base} {...p}><path d="M12 3a5 5 0 0 0-5 5v2.5l-1.5 2.5h13L17 10.5V8a5 5 0 0 0-5-5Z"/><path d="M9 16a3 3 0 0 0 6 0"/></svg>
  ),
  Filter: (p: P) => (
    <svg width="16" height="16" viewBox="0 0 24 24" {...base} {...p}><path d="M4 6h16M7 12h10M10 18h4"/></svg>
  ),
  Grid: (p: P) => (
    <svg width="18" height="18" viewBox="0 0 24 24" {...base} {...p}><rect x="3" y="3" width="8" height="8" rx="1.5"/><rect x="13" y="3" width="8" height="8" rx="1.5"/><rect x="3" y="13" width="8" height="8" rx="1.5"/><rect x="13" y="13" width="8" height="8" rx="1.5"/></svg>
  ),
  List: (p: P) => (
    <svg width="18" height="18" viewBox="0 0 24 24" {...base} {...p}><path d="M4 7h16M4 12h16M4 17h16"/></svg>
  ),
  Logo: (p: P) => (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" {...p}>
      <circle cx="12" cy="12" r="7.5" stroke="currentColor" strokeWidth="1.8"/>
      <path d="M12 8v4.5l2.8 1.7" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"/>
      <circle cx="18.5" cy="5.5" r="2" fill="var(--accent)" stroke="none"/>
    </svg>
  ),
};

export function LogoMark() {
  return (
    <div className="brand-mark" aria-hidden="true">
      <Icon.Logo />
    </div>
  );
}
