import { useEffect } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Bell, BellOff, Clock, WifiOff } from 'lucide-react';
import { useMatchStore } from '../../store/matchStore';
import { formatRelativeTimestamp, teamBadgeColors } from '../../utils/cricket';
import { BallChip } from '../common/BallChip';
import { ConnectionBadge } from '../common/ConnectionBadge';

interface ScoreboardProps {
  wicketAlertsEnabled: boolean;
  onToggleWicketAlerts: () => void;
}

export function Scoreboard({ wicketAlertsEnabled, onToggleWicketAlerts }: ScoreboardProps) {
  const detail = useMatchStore((s) => s.detail);
  const connectionState = useMatchStore((s) => s.connectionState);
  const lastUpdatedAt = useMatchStore((s) => s.lastUpdatedAt);
  const isFromCache = useMatchStore((s) => s.isFromCache);
  const flashEvent = useMatchStore((s) => s.flashEvent);
  const clearFlashEvent = useMatchStore((s) => s.clearFlashEvent);

  useEffect(() => {
    if (!flashEvent) return;
    const t = window.setTimeout(() => clearFlashEvent(), 2600);
    return () => window.clearTimeout(t);
  }, [flashEvent, clearFlashEvent]);

  if (!detail) return null;

  const activeInnings =
    detail.innings.find((i) => i.innings_number === detail.current_innings_no) ??
    detail.innings[detail.innings.length - 1];

  const firstInnings = detail.innings.find((i) => i.innings_number === 1);
  const battingColors = teamBadgeColors(
    activeInnings?.batting_team_short ?? detail.team_a_short
  );
  const bowlingColors = teamBadgeColors(
    activeInnings?.bowling_team_short ?? detail.team_b_short
  );

  const currentBatters = activeInnings?.batting.filter((b) => b.is_batting) ?? [];
  const currentBowler = activeInnings?.bowling.find((b) => b.is_current_bowler) ?? null;
  const recentBalls = detail.recent_balls ?? [];
  const legalInCurrentOver = (detail.legal_balls ?? 0) % 6;

  const flashColors =
    flashEvent?.kind === 'wicket'
      ? 'bg-gradient-to-r from-rose-500 to-red-600 text-white shadow-[0_6px_24px_-4px_rgba(244,63,94,0.75)]'
      : flashEvent?.kind === 'six'
        ? 'bg-gradient-to-r from-purple-500 to-fuchsia-500 text-white shadow-[0_6px_24px_-4px_rgba(168,85,247,0.75)]'
        : 'bg-gradient-to-r from-emerald-400 to-green-500 text-slate-950 shadow-[0_6px_24px_-4px_rgba(34,197,94,0.75)]';

  return (
    <section
      aria-label="Live match scoreboard"
      className="kb-hero-surface relative overflow-hidden rounded-2xl"
    >
      <div
        className={`h-[3px] w-full transition-all duration-300 ${
          flashEvent?.kind === 'wicket'
            ? 'bg-gradient-to-r from-red-500 via-rose-400 to-red-500'
            : flashEvent?.kind === 'six'
              ? 'bg-gradient-to-r from-purple-500 via-fuchsia-400 to-purple-500'
              : 'kb-accent-bar'
        }`}
      />

      {/* Flash celebration banner on 4 / 6 / W */}
      <AnimatePresence>
        {flashEvent && (
          <motion.div
            key={flashEvent.seq}
            initial={{ opacity: 0, y: -22, scale: 0.92 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -22, scale: 0.92 }}
            transition={{ duration: 0.24 }}
            role="status"
            aria-live="assertive"
            className={`absolute right-4 top-4 z-20 rounded-full px-4 py-1 text-xs font-extrabold tracking-widest ${flashColors}`}
          >
            {flashEvent.label}
          </motion.div>
        )}
      </AnimatePresence>

      {/* Offline / Cached banner */}
      {(isFromCache || connectionState === 'offline') && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-accent-amber/30 bg-accent-amber/10 px-4 py-2 text-xs font-medium text-accent-amber">
          <span className="inline-flex items-center gap-1.5">
            <WifiOff className="h-3.5 w-3.5" aria-hidden="true" />
            {isFromCache
              ? 'Showing offline cached scorecard — reconnecting for missed balls.'
              : 'You appear to be offline. Live updates will resume automatically.'}
          </span>
          {lastUpdatedAt && (
            <span className="inline-flex items-center gap-1 opacity-90">
              <Clock className="h-3 w-3" aria-hidden="true" />
              Last updated: {formatRelativeTimestamp(lastUpdatedAt)}
            </span>
          )}
        </div>
      )}

      {/* Top metadata bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/70 px-4 py-2.5 sm:px-6">
        <div className="flex flex-wrap items-center gap-2">
          <ConnectionBadge state={connectionState} />
          {detail.is_demo && (
            <span className="rounded-full border border-accent-blue/35 bg-accent-blue/10 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-accent-blue">
              Simulated Demo Match
            </span>
          )}
          <span className="text-xs font-semibold text-text-muted">
            {detail.title}
            {detail.cycle_number ? ` · Cycle #${detail.cycle_number}` : ''}
          </span>
        </div>

        <div className="flex items-center gap-2.5">
          {lastUpdatedAt && (
            <span className="hidden rounded-full border border-border bg-bg-secondary px-2.5 py-0.5 text-[10px] font-semibold text-text-muted sm:inline tabular-nums">
              Seq #{detail.last_seq}
            </span>
          )}
          <button
            type="button"
            onClick={onToggleWicketAlerts}
            aria-pressed={wicketAlertsEnabled}
            title="Opt-in browser notifications for wickets while this tab is open"
            className={`inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-1 text-xs font-semibold transition-all ${
              wicketAlertsEnabled
                ? 'border-accent-green/45 bg-accent-green/15 text-accent-green'
                : 'border-border bg-bg-secondary text-text-muted hover:text-text-primary'
            }`}
          >
            {wicketAlertsEnabled ? <Bell className="h-3.5 w-3.5" /> : <BellOff className="h-3.5 w-3.5" />}
            <span className="hidden sm:inline">Wicket Alerts</span>
          </button>
        </div>
      </div>

      {/* Main score area */}
      <div className="grid gap-5 px-4 py-5 sm:px-6 lg:grid-cols-12 lg:items-center">
        <div className="lg:col-span-7">
          <div className="flex flex-wrap items-center gap-4 sm:gap-5">
            {/* Batting team crest */}
            <div className="flex items-center gap-3.5">
              <span
                className={`flex h-14 w-14 items-center justify-center rounded-2xl border text-sm font-extrabold tracking-wide ${battingColors.bg} ${battingColors.text} ${battingColors.ring}`}
              >
                {activeInnings?.batting_team_short ?? detail.team_a_short}
              </span>
              <div>
                <div className="text-base font-extrabold text-text-primary sm:text-lg">
                  {activeInnings?.batting_team ?? detail.batting_team}
                </div>
                <div className="flex items-center gap-2 text-xs text-text-muted">
                  <span>
                    Innings {detail.current_innings_no} · {detail.overs_limit} Overs
                  </span>
                  {/* Visual over progress dots */}
                  <span
                    className="hidden items-center gap-1 sm:inline-flex"
                    aria-label={`${legalInCurrentOver} of 6 legal balls bowled this over`}
                  >
                    {Array.from({ length: 6 }).map((_, idx) => (
                      <span
                        key={idx}
                        className={`h-1.5 w-1.5 rounded-full transition-colors ${
                          idx < legalInCurrentOver ? 'bg-accent-green' : 'bg-border'
                        }`}
                      />
                    ))}
                  </span>
                </div>
              </div>
            </div>

            {/* Big Broadcast Score */}
            <motion.div
              key={`${detail.score}-${detail.wickets}`}
              initial={{ scale: 0.94, opacity: 0.8 }}
              animate={{ scale: 1, opacity: 1 }}
              transition={{ duration: 0.22 }}
              className="flex items-baseline gap-2.5 tabular-nums"
              aria-live="polite"
            >
              <span className="font-display text-4xl font-extrabold tracking-tight text-text-primary sm:text-5xl">
                {detail.score}/{detail.wickets}
              </span>
              <span className="text-lg font-bold text-text-muted sm:text-xl">
                ({detail.overs})
              </span>
            </motion.div>
          </div>

          {/* Match metrics pills */}
          <div className="mt-4 flex flex-wrap items-center gap-2 text-xs">
            <span className="kb-stat-pill text-text-muted">
              CRR{' '}
              <strong className="ml-1 font-extrabold text-text-primary tabular-nums">
                {detail.crr.toFixed(2)}
              </strong>
            </span>
            {detail.target_runs !== null && (
              <>
                <span className="kb-stat-pill text-text-muted">
                  Target{' '}
                  <strong className="ml-1 font-extrabold text-accent-blue tabular-nums">
                    {detail.target_runs}
                  </strong>
                </span>
                {detail.rrr !== null && (
                  <span className="kb-stat-pill text-text-muted">
                    RRR{' '}
                    <strong className="ml-1 font-extrabold text-accent-amber tabular-nums">
                      {detail.rrr.toFixed(2)}
                    </strong>
                  </span>
                )}
                {activeInnings?.runs_needed !== null && activeInnings?.balls_remaining !== null && (
                  <span className="rounded-xl border border-accent-green/35 bg-accent-green/12 px-2.5 py-1 font-bold text-accent-green tabular-nums">
                    Need {activeInnings.runs_needed} off {activeInnings.balls_remaining} balls
                  </span>
                )}
              </>
            )}
            {activeInnings?.partnership && (
              <span className="kb-stat-pill text-text-muted">
                Partnership{' '}
                <strong className="ml-1 font-bold text-text-primary tabular-nums">
                  {activeInnings.partnership.runs} ({activeInnings.partnership.balls})
                </strong>
              </span>
            )}
          </div>

          {/* Previous innings score if in chase */}
          {detail.current_innings_no === 2 && firstInnings && (
            <div className="mt-2.5 flex items-center gap-2 text-xs text-text-muted">
              <span
                className={`inline-flex h-5 w-9 items-center justify-center rounded-md border text-[10px] font-bold ${bowlingColors.bg} ${bowlingColors.text} ${bowlingColors.ring}`}
              >
                {firstInnings.batting_team_short}
              </span>
              <span className="tabular-nums">
                {firstInnings.batting_team}: {firstInnings.runs}/{firstInnings.wickets} ({firstInnings.overs})
              </span>
            </div>
          )}

          {detail.result_summary && (
            <p className="mt-2.5 text-sm font-bold text-accent-green">{detail.result_summary}</p>
          )}
        </div>

        {/* Crease & recent balls */}
        <div className="grid gap-3 lg:col-span-5">
          <div className="grid grid-cols-1 gap-3 rounded-2xl border border-border bg-bg-secondary/80 p-3.5 sm:grid-cols-2">
            <div className="space-y-1.5">
              <div className="text-[10px] font-bold uppercase tracking-wider text-accent-green">
                At the Crease
              </div>
              {currentBatters.length > 0 ? (
                currentBatters.map((b) => (
                  <div key={b.player_id} className="flex items-center justify-between text-xs">
                    <span className="truncate font-semibold text-text-primary">
                      {b.name}
                      {b.is_striker && (
                        <span className="ml-1 text-accent-green" aria-label="On strike">
                          *
                        </span>
                      )}
                    </span>
                    <span className="ml-2 shrink-0 font-bold text-text-primary tabular-nums">
                      {b.runs} <span className="font-normal text-text-muted">({b.balls})</span>
                    </span>
                  </div>
                ))
              ) : (
                <div className="text-xs text-text-muted">Waiting for next delivery</div>
              )}
            </div>

            <div className="space-y-1.5 border-t border-border/70 pt-2.5 sm:border-l sm:border-t-0 sm:pl-3.5 sm:pt-0">
              <div className="text-[10px] font-bold uppercase tracking-wider text-accent-blue">
                Current Bowler
              </div>
              {currentBowler ? (
                <div className="flex items-center justify-between text-xs">
                  <span className="truncate font-semibold text-text-primary">
                    {currentBowler.name}
                  </span>
                  <span className="ml-2 shrink-0 font-bold text-text-primary tabular-nums">
                    {currentBowler.wickets}-{currentBowler.runs}{' '}
                    <span className="font-normal text-text-muted">({currentBowler.overs})</span>
                  </span>
                </div>
              ) : (
                <div className="text-xs text-text-muted">—</div>
              )}
            </div>
          </div>

          {/* Recent deliveries */}
          <div className="flex items-center gap-2 overflow-x-auto pb-0.5">
            <span className="shrink-0 text-[10px] font-bold uppercase tracking-wider text-text-muted">
              This / Last
            </span>
            <div className="flex items-center gap-1.5">
              {recentBalls.length > 0 ? (
                recentBalls.map((ball) => <BallChip key={ball.seq} ball={ball} size="md" />)
              ) : (
                <span className="text-xs text-text-muted">No deliveries yet</span>
              )}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
