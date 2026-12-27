import { Wifi, WifiOff, Loader2, RefreshCw } from 'lucide-react';
import type { ConnectionState } from '../../types';

const CONFIG: Record<
  ConnectionState,
  { label: string; dot: string; text: string; bg: string; pulse: boolean }
> = {
  live: {
    label: 'LIVE',
    dot: 'bg-accent-green',
    text: 'text-accent-green',
    bg: 'bg-accent-green/10 border-accent-green/30',
    pulse: true,
  },
  connecting: {
    label: 'Connecting',
    dot: 'bg-accent-blue',
    text: 'text-accent-blue',
    bg: 'bg-accent-blue/10 border-accent-blue/30',
    pulse: false,
  },
  reconnecting: {
    label: 'Reconnecting',
    dot: 'bg-accent-amber',
    text: 'text-accent-amber',
    bg: 'bg-accent-amber/10 border-accent-amber/30',
    pulse: false,
  },
  offline: {
    label: 'Offline',
    dot: 'bg-accent-red',
    text: 'text-accent-red',
    bg: 'bg-accent-red/10 border-accent-red/30',
    pulse: false,
  },
};

export function ConnectionBadge({ state, compact = false }: { state: ConnectionState; compact?: boolean }) {
  const c = CONFIG[state];
  return (
    <span
      role="status"
      aria-live="polite"
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-semibold tracking-wide ${c.bg} ${c.text}`}
    >
      {state === 'connecting' && <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />}
      {state === 'reconnecting' && <RefreshCw className="h-3 w-3 animate-spin" aria-hidden="true" />}
      {state === 'offline' && <WifiOff className="h-3 w-3" aria-hidden="true" />}
      {state === 'live' && (
        <span className="relative flex h-2 w-2" aria-hidden="true">
          <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-accent-green opacity-75" />
          <span className="relative inline-flex h-2 w-2 rounded-full bg-accent-green" />
        </span>
      )}
      {!compact && <span>{c.label}</span>}
      {compact && state === 'live' && <Wifi className="h-3 w-3" aria-hidden="true" />}
    </span>
  );
}
