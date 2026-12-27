import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { CheckCircle2, Lock, Target } from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '../../hooks/useAuth';
import { extractApiError } from '../../services/api';
import { predictionService } from '../../services/predictionService';
import { useMatchStore } from '../../store/matchStore';
import type { PredictionBucket, PredictionRecord } from '../../types';

const BUCKETS: { value: PredictionBucket; label: string; hint: string }[] = [
  { value: '0-5', label: '0–5', hint: 'Tight over' },
  { value: '6-10', label: '6–10', hint: 'Steady' },
  { value: '11+', label: '11+', hint: 'Big over' },
];

export function PredictionPanel({ matchId }: { matchId: string }) {
  const { isAuthenticated } = useAuth();
  const detail = useMatchStore((s) => s.detail);
  const lastSeq = useMatchStore((s) => s.lastSeq);
  const [selectedBucket, setSelectedBucket] = useState<PredictionBucket>('6-10');
  const [submitting, setSubmitting] = useState(false);
  const [myPredictions, setMyPredictions] = useState<PredictionRecord[]>([]);

  const loadMine = useCallback(async () => {
    if (!isAuthenticated) {
      setMyPredictions([]);
      return;
    }
    try {
      const rows = await predictionService.getMyPredictions(matchId);
      setMyPredictions(rows);
    } catch {
      // silent refresh failure
    }
  }, [isAuthenticated, matchId]);

  useEffect(() => {
    void loadMine();
  }, [loadMine, detail?.current_cycle_id, lastSeq]);

  const targetOver = detail?.next_predictable_over ?? null;
  const existingForTarget = targetOver
    ? myPredictions.find(
        (p) => p.innings_number === targetOver.innings && p.over_number === targetOver.over
      )
    : undefined;

  const isLocked = !targetOver;

  const handleSubmit = async () => {
    if (!targetOver || !isAuthenticated || existingForTarget) return;
    setSubmitting(true);
    try {
      const created = await predictionService.submitPrediction(matchId, {
        innings: targetOver.innings,
        over: targetOver.over,
        bucket: selectedBucket,
      });
      setMyPredictions((prev) => [created, ...prev]);
      toast.success(
        `Prediction locked: Over ${created.over} (${created.bucket}) — +10 exact / +3 adjacent`
      );
    } catch (error) {
      toast.error(extractApiError(error, 'Could not submit prediction.'));
      void loadMine();
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="kb-card overflow-hidden">
      <div className="h-[3px] bg-gradient-to-r from-emerald-400 to-sky-400" />
      <div className="p-4 sm:p-5">
        <div className="mb-3 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-accent-green/15 text-accent-green">
              <Target className="h-4 w-4" aria-hidden="true" />
            </span>
            <h2 className="font-display text-sm font-extrabold text-text-primary">
              Predict the Next Over
            </h2>
          </div>
          {isLocked ? (
            <span className="inline-flex items-center gap-1 rounded-full border border-accent-amber/35 bg-accent-amber/12 px-2.5 py-0.5 text-[10px] font-bold text-accent-amber">
              <Lock className="h-3 w-3" /> Locked
            </span>
          ) : (
            <span className="rounded-full border border-accent-blue/35 bg-accent-blue/12 px-2.5 py-0.5 text-[11px] font-bold text-accent-blue tabular-nums">
              Inn {targetOver.innings} · Ov {targetOver.over}
            </span>
          )}
        </div>

        <p className="mb-3.5 text-xs text-text-muted">
          Exact: <strong className="text-accent-green">+10 pts</strong> · Adjacent:{' '}
          <strong className="text-accent-blue">+3 pts</strong> · Locks on first ball (incl. extras).
        </p>

        {/* Bucket selectors */}
        <div className="grid grid-cols-3 gap-2.5" role="radiogroup" aria-label="Runs prediction bucket">
          {BUCKETS.map((b) => {
            const active = selectedBucket === b.value;
            const disabled = isLocked || Boolean(existingForTarget);
            return (
              <button
                key={b.value}
                type="button"
                role="radio"
                aria-checked={active}
                disabled={disabled}
                onClick={() => setSelectedBucket(b.value)}
                className={`rounded-2xl border px-2 py-3 text-center transition-all disabled:cursor-not-allowed disabled:opacity-55 ${
                  active
                    ? 'border-accent-green bg-accent-green/15 text-text-primary shadow-[0_0_16px_-4px_rgba(34,197,94,0.5)]'
                    : 'border-border bg-bg-secondary text-text-muted hover:border-border hover:bg-bg-elevated hover:text-text-primary'
                }`}
              >
                <div className="font-display text-sm font-extrabold tabular-nums">{b.label}</div>
                <div className="mt-0.5 text-[10px] font-medium opacity-80">{b.hint}</div>
              </button>
            );
          })}
        </div>

        <div className="mt-3.5">
          {!isAuthenticated ? (
            <Link
              to="/login"
              className="kb-btn-primary flex w-full items-center justify-center rounded-xl px-4 py-2.5 text-xs font-extrabold"
            >
              Log in to submit predictions
            </Link>
          ) : existingForTarget ? (
            <div className="flex items-center justify-center gap-2 rounded-xl border border-accent-green/35 bg-accent-green/12 px-4 py-2.5 text-xs font-bold text-accent-green">
              <CheckCircle2 className="h-4 w-4" />
              Predicted {existingForTarget.bucket} for Over {existingForTarget.over}
            </div>
          ) : (
            <button
              type="button"
              disabled={isLocked || submitting}
              onClick={handleSubmit}
              className="kb-btn-primary w-full rounded-xl px-4 py-2.5 text-xs font-extrabold disabled:cursor-not-allowed disabled:opacity-50"
            >
              {submitting
                ? 'Submitting...'
                : isLocked
                  ? 'Predictions Locked'
                  : `Lock Prediction (${selectedBucket} runs)`}
            </button>
          )}
        </div>

        {/* User prediction history */}
        {isAuthenticated && myPredictions.length > 0 && (
          <div className="mt-4 border-t border-border pt-3.5">
            <div className="mb-2 text-[10px] font-bold uppercase tracking-wider text-text-muted">
              Your Predictions (This Cycle)
            </div>
            <div className="kb-scroll max-h-40 space-y-1.5 overflow-y-auto pr-1">
              {myPredictions.slice(0, 6).map((p) => (
                <div
                  key={p.id}
                  className="flex items-center justify-between rounded-xl border border-border/60 bg-bg-secondary/80 px-3 py-2 text-xs"
                >
                  <span className="text-text-muted tabular-nums">
                    Inn {p.innings_number} · Ov {p.over_number} →{' '}
                    <strong className="text-text-primary">{p.bucket}</strong>
                  </span>
                  {p.status === 'pending' ? (
                    <span className="font-semibold text-accent-blue">Pending</span>
                  ) : p.status === 'void' ? (
                    <span className="font-medium text-text-muted">Void</span>
                  ) : (
                    <span
                      className={`font-extrabold tabular-nums ${
                        (p.points ?? 0) === 10
                          ? 'text-accent-green'
                          : (p.points ?? 0) === 3
                            ? 'text-accent-amber'
                            : 'text-text-muted'
                      }`}
                    >
                      {p.actual_runs}r · +{p.points ?? 0} pts
                    </span>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
