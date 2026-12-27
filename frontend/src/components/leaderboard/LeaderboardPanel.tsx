import { useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { RefreshCw, Target, Trophy } from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '../../hooks/useAuth';
import { predictionService } from '../../services/predictionService';
import { useMatchStore } from '../../store/matchStore';
import { getInitials } from '../../utils/cricket';

function rankBadge(rank: number): string {
  if (rank === 1)
    return 'bg-gradient-to-br from-amber-300 to-yellow-500 text-slate-950 border-amber-200 shadow-[0_0_12px_-2px_rgba(251,191,36,0.7)]';
  if (rank === 2)
    return 'bg-gradient-to-br from-slate-200 to-slate-400 text-slate-950 border-slate-100';
  if (rank === 3)
    return 'bg-gradient-to-br from-orange-300 to-amber-600 text-slate-950 border-orange-200';
  return 'bg-bg-elevated text-text-muted border-border';
}

export function LeaderboardPanel() {
  const { id = 'demo' } = useParams();
  const [, setSearchParams] = useSearchParams();
  const leaderboard = useMatchStore((s) => s.leaderboard);
  const { user, isAuthenticated } = useAuth();
  const [refreshing, setRefreshing] = useState(false);

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      const rows = await predictionService.getLeaderboard(id);
      useMatchStore.getState().setLeaderboard(rows);
      toast.success(
        rows.length > 0 ? `Leaderboard synced (${rows.length} ranked)` : 'Leaderboard synced — no scored predictions yet'
      );
    } catch {
      toast.error('Could not refresh leaderboard.');
    } finally {
      setRefreshing(false);
    }
  };

  return (
    <div className="kb-card overflow-hidden">
      <div className="h-[3px] bg-gradient-to-r from-amber-400 via-orange-400 to-rose-400" />
      <div className="p-4 sm:p-5">
        <div className="mb-3.5 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-amber-500/15 text-amber-300">
              <Trophy className="h-4 w-4" aria-hidden="true" />
            </span>
            <h2 className="font-display text-sm font-extrabold text-text-primary">
              Live Leaderboard
            </h2>
          </div>
          <div className="flex items-center gap-1.5">
            <span className="rounded-full border border-border bg-bg-secondary px-2.5 py-0.5 text-[10px] font-bold text-text-muted tabular-nums">
              {leaderboard.length} ranked
            </span>
            <button
              type="button"
              onClick={() => void handleRefresh()}
              disabled={refreshing}
              aria-label="Refresh leaderboard"
              title="Refresh leaderboard"
              className="flex h-7 w-7 items-center justify-center rounded-lg border border-border bg-bg-secondary text-text-muted transition-colors hover:text-text-primary disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </div>

        {leaderboard.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-border bg-bg-secondary/40 px-4 py-6 text-center">
            <Trophy className="mx-auto mb-2 h-6 w-6 text-amber-400/70" aria-hidden="true" />
            <p className="text-xs font-bold text-text-primary">No scored predictions yet</p>
            <p className="mx-auto mt-1 max-w-[260px] text-[11px] leading-relaxed text-text-muted">
              Predictions are scored automatically when an over finishes (exact +10 pts, adjacent
              +3 pts). Real rankings appear right here.
            </p>
            <div className="mt-3.5 flex flex-wrap items-center justify-center gap-2">
              {isAuthenticated ? (
                <button
                  type="button"
                  onClick={() => setSearchParams({ tab: 'predictions' })}
                  className="kb-btn-primary inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-extrabold"
                >
                  <Target className="h-3.5 w-3.5" />
                  Make a Prediction
                </button>
              ) : (
                <Link
                  to="/login"
                  className="kb-btn-primary inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-extrabold"
                >
                  <Target className="h-3.5 w-3.5" />
                  Log in to Predict
                </Link>
              )}
            </div>
          </div>
        ) : (
          <div className="space-y-2">
            {leaderboard.slice(0, 10).map((entry) => {
              const isMe = user?.id === entry.user_id;
              return (
                <div
                  key={entry.user_id}
                  className={`flex items-center gap-2.5 rounded-2xl border px-3 py-2.5 text-xs transition-all ${
                    isMe
                      ? 'border-accent-green/50 bg-accent-green/12 shadow-[0_0_16px_-6px_rgba(34,197,94,0.45)]'
                      : entry.rank === 1
                        ? 'border-amber-400/35 bg-amber-500/8'
                        : 'border-border/60 bg-bg-secondary/70'
                  }`}
                >
                  <span
                    className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full border text-[11px] font-extrabold tabular-nums ${rankBadge(entry.rank)}`}
                  >
                    {entry.rank}
                  </span>
                  <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-border bg-bg-card text-[10px] font-extrabold text-text-primary">
                    {getInitials(entry.username)}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-bold text-text-primary">
                      {entry.username}
                      {isMe && (
                        <span className="ml-1 text-[10px] font-extrabold text-accent-green">
                          (You)
                        </span>
                      )}
                    </div>
                    <div className="text-[10px] text-text-muted tabular-nums">
                      {entry.correct_predictions}/{entry.total_predictions} exact
                    </div>
                  </div>
                  <div className="shrink-0 rounded-xl bg-bg-card px-2.5 py-1 text-right">
                    <div className="font-display text-sm font-extrabold leading-none text-text-primary tabular-nums">
                      {entry.total_points}
                    </div>
                    <div className="text-[9px] font-bold uppercase text-text-muted">pts</div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
