import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { ArrowRight, MessageSquare, Play, Sparkles, Trophy, WifiOff, Zap } from 'lucide-react';
import { matchService } from '../services/matchService';
import { teamBadgeColors } from '../utils/cricket';
import { BallChip } from '../components/common/BallChip';
import { Skeleton } from '../components/common/Skeleton';

const FEATURES = [
  {
    icon: Trophy,
    title: 'Over Predictions',
    description:
      'Predict upcoming over runs (0–5, 6–10, 11+). Exact picks earn 10 pts, adjacent earn 3 pts.',
    badge: 'text-amber-300 bg-amber-500/15 border-amber-400/30',
    accent: 'from-amber-400 to-orange-500',
  },
  {
    icon: MessageSquare,
    title: 'Moderated Fan Chat',
    description:
      'Real-time match chat protected by rolling rate limits, XSS sanitization, and AI moderation.',
    badge: 'text-sky-300 bg-sky-500/15 border-sky-400/30',
    accent: 'from-sky-400 to-blue-500',
  },
  {
    icon: Sparkles,
    title: 'Grounded AI Assistant',
    description:
      'Ask Krikbuzz AI verified questions computed directly from persisted ball-by-ball statistics.',
    badge: 'text-emerald-300 bg-emerald-500/15 border-emerald-400/30',
    accent: 'from-emerald-400 to-teal-400',
  },
];

export default function Home() {
  const { data: matches, isLoading, isError, refetch } = useQuery({
    queryKey: ['matches'],
    queryFn: ({ signal }) => matchService.listMatches(signal),
    refetchInterval: 5000,
  });

  const featured = matches?.find((m) => m.id === 'demo') ?? matches?.[0];

  return (
    <div className="space-y-8 py-3">
      {/* Stadium Broadcast Hero */}
      <section className="kb-hero-surface relative overflow-hidden rounded-3xl">
        <div className="kb-accent-bar" />
        <div className="grid gap-8 p-6 sm:p-9 lg:grid-cols-12 lg:items-center lg:p-11">
          <div className="space-y-5 lg:col-span-6">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-2 rounded-full border border-accent-green/40 bg-accent-green/12 px-3.5 py-1 text-xs font-bold uppercase tracking-wider text-accent-green">
                <span className="relative flex h-2 w-2" aria-hidden="true">
                  <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-accent-green opacity-80" />
                  <span className="relative inline-flex h-2 w-2 rounded-full bg-accent-green" />
                </span>
                Live Broadcast Centre
              </span>
              <span className="inline-flex items-center gap-1 rounded-full border border-border bg-bg-secondary/80 px-3 py-1 text-[11px] font-semibold text-text-muted">
                <Zap className="h-3 w-3 text-accent-amber" />
                &lt;1s WebSocket Sync
              </span>
            </div>

            <h1 className="font-display text-4xl font-extrabold leading-[1.08] tracking-tight text-text-primary sm:text-5xl lg:text-6xl">
              Every Ball. <br />
              <span className="kb-gradient-text">Every Moment.</span>
            </h1>

            <p className="max-w-lg text-sm leading-relaxed text-text-muted sm:text-base">
              Real-time T20 cricket with instant sequence-safe replay, over predictions,
              moderated fan chat, and grounded AI answers powered by FastAPI &amp; WebSockets.
            </p>

            <div className="flex flex-wrap items-center gap-3 pt-1">
              <Link
                to={`/match/${featured?.id ?? 'demo'}`}
                className="kb-btn-primary inline-flex items-center gap-2 rounded-xl px-6 py-3 text-sm font-extrabold"
              >
                <Play className="h-4 w-4 fill-current" />
                Watch Live Match
              </Link>
              <Link
                to="/signup"
                className="inline-flex items-center gap-2 rounded-xl border border-border bg-bg-secondary/90 px-5 py-3 text-sm font-semibold text-text-primary transition-all hover:border-accent-blue/40 hover:bg-bg-elevated"
              >
                Join Predictions
                <ArrowRight className="h-4 w-4" />
              </Link>
            </div>
          </div>

          {/* Broadcast Matchup Card */}
          <div className="lg:col-span-6">
            {isLoading ? (
              <div className="space-y-3 rounded-2xl border border-border bg-bg-secondary/90 p-6">
                <Skeleton className="h-5 w-40" />
                <Skeleton className="h-14 w-full" />
                <Skeleton className="h-10 w-56" />
              </div>
            ) : isError ? (
              <div className="rounded-2xl border border-accent-red/30 bg-accent-red/5 p-7 text-center">
                <WifiOff className="mx-auto mb-2.5 h-7 w-7 text-accent-red" />
                <p className="text-sm font-bold text-text-primary">
                  Backend is currently unreachable
                </p>
                <p className="mt-1 text-xs text-text-muted">
                  Start the FastAPI backend to stream live simulated match scores.
                </p>
                <button
                  type="button"
                  onClick={() => void refetch()}
                  className="mt-4 rounded-xl border border-border bg-bg-card px-5 py-2 text-xs font-semibold text-text-primary hover:bg-bg-elevated"
                >
                  Retry Connection
                </button>
              </div>
            ) : featured ? (
              <Link
                to={`/match/${featured.id}`}
                className="group block overflow-hidden rounded-2xl border border-border bg-bg-secondary/90 transition-all hover:border-accent-green/50 hover:shadow-[0_16px_40px_-18px_rgba(34,197,94,0.35)]"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/70 bg-bg-card/60 px-5 py-3">
                  <div className="flex items-center gap-2">
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-accent-green/15 px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wider text-accent-green">
                      <span className="h-1.5 w-1.5 rounded-full bg-accent-green" />
                      {featured.status}
                    </span>
                    {featured.is_demo && (
                      <span className="rounded-full border border-accent-blue/35 bg-accent-blue/10 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-accent-blue">
                        Demo T20
                      </span>
                    )}
                  </div>
                  <span className="text-xs font-medium text-text-muted tabular-nums">
                    {featured.overs_limit} Overs · Seq #{featured.last_seq}
                  </span>
                </div>

                <div className="space-y-3.5 p-5 sm:p-6">
                  {[
                    { name: featured.team_a, short: featured.team_a_short },
                    { name: featured.team_b, short: featured.team_b_short },
                  ].map((team) => {
                    const colors = teamBadgeColors(team.short);
                    const innShort = featured.innings_summaries_short.find(
                      (i) => i.batting_team === team.name
                    );
                    const isBattingNow = featured.batting_team === team.name;
                    return (
                      <div key={team.name} className="flex items-center justify-between gap-3">
                        <div className="flex items-center gap-3.5">
                          <span
                            className={`flex h-12 w-12 items-center justify-center rounded-2xl border text-xs font-extrabold tracking-wide ${colors.bg} ${colors.text} ${colors.ring}`}
                          >
                            {team.short}
                          </span>
                          <div>
                            <div
                              className={`text-sm font-bold sm:text-base ${
                                isBattingNow ? 'text-text-primary' : 'text-text-muted'
                              }`}
                            >
                              {team.name}
                              {isBattingNow && (
                                <span
                                  aria-label="Currently batting"
                                  className="ml-2 inline-block h-2 w-2 rounded-full bg-accent-green shadow-[0_0_8px_#22c55e]"
                                />
                              )}
                            </div>
                            <div className="text-[11px] text-text-muted">
                              {isBattingNow ? 'Batting now' : innShort ? 'Innings complete' : 'Yet to bat'}
                            </div>
                          </div>
                        </div>

                        <div className="text-right font-display text-xl font-extrabold text-text-primary tabular-nums sm:text-2xl">
                          {innShort ? (
                            <>
                              {innShort.runs}/{innShort.wickets}
                              <span className="ml-1.5 text-xs font-semibold text-text-muted">
                                ({innShort.overs})
                              </span>
                            </>
                          ) : (
                            <span className="text-xs font-medium text-text-muted">—</span>
                          )}
                        </div>
                      </div>
                    );
                  })}

                  <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border/70 pt-3.5">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className="kb-stat-pill text-text-muted">
                        CRR <strong className="text-text-primary tabular-nums">{featured.crr.toFixed(2)}</strong>
                      </span>
                      {featured.target_runs !== null && (
                        <span className="kb-stat-pill text-text-muted">
                          Target{' '}
                          <strong className="text-accent-blue tabular-nums">{featured.target_runs}</strong>
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-1.5">
                      {featured.recent_balls.slice(-6).map((b) => (
                        <BallChip key={b.seq} ball={b} size="sm" />
                      ))}
                    </div>
                  </div>
                </div>
              </Link>
            ) : null}
          </div>
        </div>
      </section>

      {/* Feature Highlights */}
      <section aria-label="Platform features" className="grid gap-4 md:grid-cols-3">
        {FEATURES.map((f) => {
          const Icon = f.icon;
          return (
            <div
              key={f.title}
              className="kb-card kb-card-hover relative overflow-hidden p-5 sm:p-6"
            >
              <div className={`absolute inset-x-0 top-0 h-[3px] bg-gradient-to-r ${f.accent}`} />
              <span
                className={`mb-4 inline-flex h-11 w-11 items-center justify-center rounded-2xl border ${f.badge}`}
              >
                <Icon className="h-5 w-5" aria-hidden="true" />
              </span>
              <h2 className="font-display text-base font-extrabold text-text-primary">{f.title}</h2>
              <p className="mt-1.5 text-sm leading-relaxed text-text-muted">{f.description}</p>
            </div>
          );
        })}
      </section>

      {/* Available Matches */}
      {matches && matches.length > 0 && (
        <section className="space-y-3">
          <h2 className="font-display text-lg font-extrabold text-text-primary">
            Available Matches
          </h2>
          <div className="grid gap-4 md:grid-cols-2">
            {matches.map((m) => (
              <Link
                key={m.id}
                to={`/match/${m.id}`}
                className="kb-card kb-card-hover flex flex-col justify-between gap-3 p-5"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-bold text-text-primary">{m.title}</span>
                  <span className="rounded-full border border-accent-green/35 bg-accent-green/12 px-2.5 py-0.5 text-[10px] font-bold uppercase text-accent-green">
                    {m.status}
                  </span>
                </div>
                <div className="flex items-center justify-between text-xs text-text-muted tabular-nums">
                  <span>
                    {m.batting_team}:{' '}
                    <strong className="text-text-primary">
                      {m.score}/{m.wickets}
                    </strong>{' '}
                    ({m.overs})
                  </span>
                  <span className="inline-flex items-center gap-1 font-bold text-accent-green">
                    Open Match Centre <ArrowRight className="h-3.5 w-3.5" />
                  </span>
                </div>
              </Link>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
