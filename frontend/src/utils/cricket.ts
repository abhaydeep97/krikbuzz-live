import type { BallEvent } from '../types';

function parseUtcDate(iso: string): Date {
  // SQLite returns naive UTC strings without timezone suffix (e.g., "2026-12-27T05:13:35").
  // Normalize space to 'T' and append 'Z' when no offset is present so JS parses as UTC.
  const normalized = iso.trim().replace(' ', 'T');
  const hasZone = /([zZ]|[+-]\d{2}:?\d{2})$/.test(normalized);
  return new Date(hasZone ? normalized : `${normalized}Z`);
}

export function formatTimeShort(iso: string): string {
  try {
    const d = parseUtcDate(iso);
    return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  } catch {
    return '';
  }
}

export function formatRelativeTimestamp(iso: string | null): string {
  if (!iso) return 'Never';
  try {
    return parseUtcDate(iso).toLocaleString([], {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      day: '2-digit',
      month: 'short',
    });
  } catch {
    return iso;
  }
}

export function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export function teamBadgeColors(shortName: string): { bg: string; text: string; ring: string } {
  if (shortName === 'MBL') {
    return {
      bg: 'bg-gradient-to-br from-sky-500/25 to-blue-600/20',
      text: 'text-sky-300',
      ring: 'border-sky-400/50 shadow-[0_0_16px_-4px_rgba(56,189,248,0.45)]',
    };
  }
  if (shortName === 'BST') {
    return {
      bg: 'bg-gradient-to-br from-rose-500/25 to-orange-500/20',
      text: 'text-rose-300',
      ring: 'border-rose-400/50 shadow-[0_0_16px_-4px_rgba(244,63,94,0.45)]',
    };
  }
  return {
    bg: 'bg-gradient-to-br from-emerald-500/25 to-teal-500/20',
    text: 'text-emerald-300',
    ring: 'border-emerald-400/50 shadow-[0_0_16px_-4px_rgba(16,185,129,0.45)]',
  };
}

export function getBallChipStyle(ball: Pick<BallEvent, 'event_code' | 'is_wicket' | 'extra_type' | 'batter_runs'>): string {
  if (ball.is_wicket || ball.event_code === 'W') {
    return 'bg-red-500 text-white border-red-300 shadow-[0_2px_10px_-2px_rgba(239,68,68,0.65)]';
  }
  if (ball.extra_type === 'wide' || ball.event_code === 'WD') {
    return 'bg-orange-500 text-white border-orange-300 shadow-[0_2px_8px_-2px_rgba(249,115,22,0.55)]';
  }
  if (ball.extra_type === 'no_ball' || ball.event_code.startsWith('NB')) {
    return 'bg-amber-400 text-slate-950 border-amber-200 shadow-[0_2px_8px_-2px_rgba(251,191,36,0.55)]';
  }
  if (ball.batter_runs === 6 || ball.event_code === '6') {
    return 'bg-purple-500 text-white border-purple-300 shadow-[0_2px_12px_-2px_rgba(168,85,247,0.7)]';
  }
  if (ball.batter_runs === 4 || ball.event_code === '4') {
    return 'bg-emerald-500 text-slate-950 border-emerald-200 shadow-[0_2px_12px_-2px_rgba(16,185,129,0.65)]';
  }
  if (ball.batter_runs === 2 || ball.batter_runs === 3) {
    return 'bg-sky-500 text-slate-950 border-sky-300';
  }
  if (ball.batter_runs === 1) {
    return 'bg-sky-500/20 text-sky-300 border-sky-400/45';
  }
  return 'bg-slate-600/35 text-text-primary border-slate-400/30';
}

export function getBallAriaLabel(ball: BallEvent): string {
  const base = `Over ${ball.display_over}, ${ball.bowler_name} to ${ball.striker_name}`;
  if (ball.is_wicket) return `${base}, Wicket`;
  if (ball.extra_type === 'wide') return `${base}, Wide, ${ball.total_runs} extra run`;
  if (ball.extra_type === 'no_ball') return `${base}, No ball, ${ball.total_runs} total runs`;
  if (ball.batter_runs === 0) return `${base}, Dot ball`;
  return `${base}, ${ball.batter_runs} runs`;
}

export function resolveApiBaseUrl(): string {
  const envUrl = import.meta.env.VITE_API_BASE_URL as string | undefined;
  if (envUrl && envUrl.trim()) {
    return envUrl.replace(/\/+$/, '');
  }
  if (
    typeof window !== 'undefined' &&
    (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1')
  ) {
    return `http://${window.location.hostname}:8000`;
  }
  return '';
}

export function resolveWsUrl(matchId: string, since: number): string {
  const envWs = import.meta.env.VITE_WS_BASE_URL as string | undefined;
  const params = new URLSearchParams({ matchId, since: String(Math.max(0, since)) });
  if (envWs && envWs.trim()) {
    const base = envWs.replace(/\/+$/, '');
    return `${base}/ws?${params.toString()}`;
  }
  const apiBase = resolveApiBaseUrl();
  if (apiBase) {
    const wsBase = apiBase.replace(/^http/, 'ws');
    return `${wsBase}/ws?${params.toString()}`;
  }
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${proto}//${window.location.host}/ws?${params.toString()}`;
}
