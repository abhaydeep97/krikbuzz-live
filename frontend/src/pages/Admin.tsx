import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Activity, Loader2, Play, ShieldAlert, ShieldCheck } from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '../hooks/useAuth';
import { extractApiError } from '../services/api';
import { matchService } from '../services/matchService';
import type { AdminStatusResponse } from '../types';
import { formatRelativeTimestamp } from '../utils/cricket';

export default function Admin() {
  const { isAuthenticated, isAdmin } = useAuth();
  const [statusData, setStatusData] = useState<AdminStatusResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [simulating, setSimulating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadStatus = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await matchService.getAdminStatus();
      setStatusData(data);
    } catch (err) {
      setError(extractApiError(err, 'Unable to load admin status.'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (isAuthenticated && isAdmin) {
      void loadStatus();
    } else {
      setLoading(false);
    }
  }, [isAuthenticated, isAdmin, loadStatus]);

  const handleSimulate = async (matchId: string) => {
    setSimulating(true);
    try {
      const ball = await matchService.simulateDelivery(matchId);
      toast.success(
        `Simulated seq #${ball.seq}: ${ball.display_over} (${ball.event_code}) — ${ball.score ?? ''}/${ball.wickets ?? ''}`
      );
      await loadStatus();
    } catch (err) {
      toast.error(extractApiError(err, 'Simulation request failed.'));
    } finally {
      setSimulating(false);
    }
  };

  if (!isAuthenticated || !isAdmin) {
    return (
      <div className="mx-auto max-w-md rounded-2xl border border-accent-red/30 bg-bg-card p-8 text-center">
        <ShieldAlert className="mx-auto mb-3 h-9 w-9 text-accent-red" />
        <h1 className="font-display text-xl font-bold text-text-primary">Admin access required</h1>
        <p className="mt-2 text-sm text-text-muted">
          This console is restricted to authorized administrators. All admin actions are also
          enforced by the backend (HTTP 401/403).
        </p>
        <Link
          to="/"
          className="mt-5 inline-flex rounded-xl bg-accent-green px-5 py-2.5 text-sm font-bold text-slate-950 hover:bg-emerald-400"
        >
          Back to Home
        </Link>
      </div>
    );
  }

  return (
    <div className="space-y-6 py-2">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-accent-blue">
            <ShieldCheck className="h-4 w-4" />
            Admin Operations
          </div>
          <h1 className="font-display text-2xl font-extrabold text-text-primary">
            Match Simulator Console
          </h1>
        </div>
        <button
          type="button"
          onClick={() => void loadStatus()}
          className="rounded-xl border border-border bg-bg-card px-4 py-2 text-xs font-semibold text-text-primary hover:bg-bg-elevated"
        >
          Refresh Status
        </button>
      </div>

      {error && (
        <div role="alert" className="rounded-xl border border-accent-red/30 bg-accent-red/10 p-4 text-sm text-accent-red">
          {error}
        </div>
      )}

      {loading ? (
        <div className="flex items-center gap-2 text-sm text-text-muted">
          <Loader2 className="h-4 w-4 animate-spin" /> Loading simulator status...
        </div>
      ) : statusData ? (
        <>
          <div className="grid gap-4 sm:grid-cols-3">
            <div className="rounded-2xl border border-border bg-bg-card p-5">
              <div className="text-xs font-medium text-text-muted">Simulator Status</div>
              <div className="mt-1 flex items-center gap-2 font-display text-xl font-extrabold text-text-primary">
                <Activity
                  className={`h-5 w-5 ${
                    statusData.simulator_running ? 'text-accent-green' : 'text-accent-amber'
                  }`}
                />
                {statusData.simulator_running ? 'Running' : 'Manual / Stopped'}
              </div>
            </div>
            <div className="rounded-2xl border border-border bg-bg-card p-5">
              <div className="text-xs font-medium text-text-muted">Active WebSockets</div>
              <div className="mt-1 font-display text-xl font-extrabold text-text-primary tabular-nums">
                {statusData.total_ws_connections}
              </div>
            </div>
            <div className="rounded-2xl border border-border bg-bg-card p-5">
              <div className="text-xs font-medium text-text-muted">Last Delivery Tick</div>
              <div className="mt-1 text-sm font-semibold text-text-primary tabular-nums">
                {formatRelativeTimestamp(statusData.last_tick_at)}
              </div>
            </div>
          </div>

          <div className="space-y-3">
            <h2 className="font-display text-base font-bold text-text-primary">Matches</h2>
            {statusData.matches.map((m) => (
              <div
                key={m.id}
                className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-border bg-bg-card p-5"
              >
                <div>
                  <div className="font-semibold text-text-primary">{m.title}</div>
                  <div className="mt-1 text-xs text-text-muted tabular-nums">
                    ID: <code>{m.id}</code> · Status: {m.status} · Last Seq: #{m.last_seq} ·{' '}
                    {m.ws_connections} connected
                  </div>
                </div>
                <button
                  type="button"
                  disabled={simulating}
                  onClick={() => void handleSimulate(m.id)}
                  className="inline-flex items-center gap-2 rounded-xl bg-accent-green px-4 py-2.5 text-xs font-bold text-slate-950 transition-colors hover:bg-emerald-400 disabled:opacity-60"
                >
                  {simulating ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Play className="h-4 w-4 fill-current" />
                  )}
                  Simulate Delivery
                </button>
              </div>
            ))}
          </div>
        </>
      ) : null}
    </div>
  );
}
