import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowDown, Sparkles } from 'lucide-react';
import { useMatchStore } from '../../store/matchStore';
import { BallChip } from '../common/BallChip';

export function CommentaryTimeline() {
  const balls = useMatchStore((s) => s.balls);
  const aiSummaries = useMatchStore((s) => s.aiSummaries);
  const [visibleCount, setVisibleCount] = useState(40);
  const [autoFollow, setAutoFollow] = useState(true);
  const containerRef = useRef<HTMLDivElement>(null);

  const sortedNewestFirst = useMemo(() => [...balls].sort((a, b) => b.seq - a.seq), [balls]);
  const displayed = useMemo(
    () => sortedNewestFirst.slice(0, visibleCount),
    [sortedNewestFirst, visibleCount]
  );

  useEffect(() => {
    if (autoFollow && containerRef.current) {
      containerRef.current.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }, [balls.length, autoFollow]);

  const handleScroll = () => {
    const el = containerRef.current;
    if (!el) return;
    setAutoFollow(el.scrollTop < 48);
  };

  const jumpToLatest = () => {
    setAutoFollow(true);
    containerRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
  };

  return (
    <div className="kb-card overflow-hidden">
      <div className="flex items-center justify-between border-b border-border bg-bg-secondary/45 px-5 py-3.5">
        <div>
          <h2 className="font-display text-sm font-extrabold text-text-primary sm:text-base">
            Ball-by-Ball Commentary
          </h2>
          <p className="text-xs text-text-muted">
            {balls.length} {balls.length === 1 ? 'delivery' : 'deliveries'} streamed in sequence order
          </p>
        </div>
        {!autoFollow && (
          <button
            type="button"
            onClick={jumpToLatest}
            className="kb-btn-primary inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-bold"
          >
            <ArrowDown className="h-3.5 w-3.5 rotate-180" />
            Jump to latest
          </button>
        )}
      </div>

      {/* Completed innings summaries */}
      {aiSummaries.length > 0 && (
        <div className="space-y-2 border-b border-border bg-bg-secondary/40 px-5 py-3.5">
          {aiSummaries.map((sum) => (
            <div
              key={sum.innings_number}
              className="rounded-2xl border border-accent-blue/30 bg-gradient-to-br from-sky-500/10 to-transparent p-3.5"
            >
              <div className="mb-2 flex items-center gap-1.5 text-xs font-extrabold text-accent-blue">
                <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                Innings {sum.innings_number} Summary
                <span className="ml-auto rounded-full border border-border bg-bg-card px-2 py-0.5 text-[10px] font-bold uppercase text-text-muted">
                  {sum.source === 'ai' ? 'AI Verified' : 'Verified Facts'}
                </span>
              </div>
              <ul className="space-y-1 text-xs text-text-primary">
                {sum.highlights.map((h, idx) => (
                  <li key={idx} className="flex items-start gap-2">
                    <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-accent-blue" />
                    <span>{h}</span>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      )}

      {/* Feed list */}
      <div
        ref={containerRef}
        onScroll={handleScroll}
        className="kb-scroll max-h-[540px] divide-y divide-border/60 overflow-y-auto px-5"
      >
        {displayed.length === 0 ? (
          <div className="py-14 text-center text-sm text-text-muted">
            Waiting for the first delivery from the match simulator...
          </div>
        ) : (
          displayed.map((ball) => {
            const isFour = ball.batter_runs === 4;
            const isSix = ball.batter_runs === 6;
            const accentClass = ball.is_wicket
              ? 'border-l-4 border-l-red-500 bg-red-500/8 -mx-5 px-5'
              : isSix
                ? 'border-l-4 border-l-purple-500 bg-purple-500/8 -mx-5 px-5'
                : isFour
                  ? 'border-l-4 border-l-emerald-500 bg-emerald-500/6 -mx-5 px-5'
                  : '';

            return (
              <article key={ball.seq} className={`py-3.5 transition-colors ${accentClass}`}>
                <div className="flex items-start gap-3.5">
                  <div className="flex w-14 shrink-0 flex-col items-center gap-1.5">
                    <span className="text-xs font-extrabold text-text-primary tabular-nums">
                      {ball.display_over}
                    </span>
                    <BallChip ball={ball} size="sm" />
                  </div>

                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
                      <span className="font-bold text-text-primary">
                        {ball.bowler_name}{' '}
                        <span className="font-normal text-text-muted">to</span>{' '}
                        {ball.striker_name}
                      </span>
                      <span className="text-[11px] text-text-muted tabular-nums">
                        · #{ball.seq}
                      </span>
                      {ball.commentary_source === 'ai' && (
                        <span className="inline-flex items-center gap-0.5 rounded-full border border-accent-blue/30 bg-accent-blue/15 px-2 py-0.5 text-[10px] font-bold text-accent-blue">
                          <Sparkles className="h-2.5 w-2.5" /> AI
                        </span>
                      )}
                    </div>
                    <p className="mt-1 text-sm leading-relaxed text-text-primary/90">
                      {ball.commentary ??
                        `${ball.display_over} ${ball.bowler_name} to ${ball.striker_name}: ${ball.event_code}`}
                    </p>
                  </div>
                </div>

                {ball.over_completed && (
                  <div className="mt-3 flex items-center justify-between rounded-xl border border-accent-green/25 bg-bg-secondary/90 px-3.5 py-2 text-xs font-semibold text-text-muted">
                    <span>
                      End of Over {ball.over_number} · Innings {ball.innings_number}
                    </span>
                    {typeof ball.score === 'number' && (
                      <span className="font-extrabold text-accent-green tabular-nums">
                        {ball.score}/{ball.wickets ?? 0}
                      </span>
                    )}
                  </div>
                )}
              </article>
            );
          })
        )}
      </div>

      {sortedNewestFirst.length > visibleCount && (
        <div className="border-t border-border p-3.5 text-center">
          <button
            type="button"
            onClick={() => setVisibleCount((c) => c + 40)}
            className="rounded-xl border border-border bg-bg-secondary px-4 py-2 text-xs font-semibold text-text-primary transition-colors hover:bg-bg-elevated"
          >
            Load older deliveries ({sortedNewestFirst.length - visibleCount} more)
          </button>
        </div>
      )}
    </div>
  );
}
