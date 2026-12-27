import { useState } from 'react';
import { useMatchStore } from '../../store/matchStore';
import { ScorecardCharts } from './ScorecardCharts';

export function ScorecardPanel() {
  const detail = useMatchStore((s) => s.detail);
  const [selectedInningsNo, setSelectedInningsNo] = useState<number | null>(null);

  if (!detail || detail.innings.length === 0) {
    return (
      <div className="rounded-2xl border border-border bg-bg-card p-8 text-center text-sm text-text-muted">
        Scorecard will appear once the match starts.
      </div>
    );
  }

  const activeNo = selectedInningsNo ?? detail.current_innings_no;
  const inn = detail.innings.find((i) => i.innings_number === activeNo) ?? detail.innings[0];

  return (
    <div className="space-y-4">
      {/* Innings selector */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex rounded-xl border border-border bg-bg-card p-1">
          {detail.innings.map((item) => {
            const active = item.innings_number === inn.innings_number;
            return (
              <button
                key={item.innings_id}
                type="button"
                onClick={() => setSelectedInningsNo(item.innings_number)}
                className={`rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-colors ${
                  active
                    ? 'bg-accent-green text-slate-950'
                    : 'text-text-muted hover:text-text-primary'
                }`}
              >
                {item.batting_team_short} · {item.runs}/{item.wickets} ({item.overs})
              </button>
            );
          })}
        </div>

        <div className="text-xs text-text-muted tabular-nums">
          Extras: <strong className="text-text-primary">{inn.extras}</strong> (w {inn.wides}, nb {inn.no_balls})
        </div>
      </div>

      {/* Batting Table */}
      <div className="kb-card overflow-hidden">
        <div className="kb-accent-bar" />
        <div className="flex items-center justify-between border-b border-border bg-bg-secondary/45 px-4 py-3">
          <h3 className="font-display text-sm font-extrabold text-text-primary">
            Batting — {inn.batting_team}
          </h3>
          <span className="rounded-full border border-accent-green/35 bg-accent-green/12 px-2.5 py-0.5 text-xs font-bold text-accent-green tabular-nums">
            {inn.runs}/{inn.wickets} ({inn.overs} ov)
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[540px] text-left text-xs sm:text-sm">
            <thead className="border-b border-border bg-bg-secondary/70 text-[11px] uppercase tracking-wider text-text-muted">
              <tr>
                <th className="px-4 py-2.5 font-semibold">Batter</th>
                <th className="px-3 py-2.5 text-right font-semibold">R</th>
                <th className="px-3 py-2.5 text-right font-semibold">B</th>
                <th className="px-3 py-2.5 text-right font-semibold">4s</th>
                <th className="px-3 py-2.5 text-right font-semibold">6s</th>
                <th className="px-4 py-2.5 text-right font-semibold">SR</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/60">
              {inn.batting.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-6 text-center text-text-muted">
                    No batters have faced a ball yet.
                  </td>
                </tr>
              ) : (
                inn.batting.map((row) => (
                  <tr key={row.player_id} className="hover:bg-bg-elevated/40">
                    <td className="px-4 py-2.5">
                      <div className="font-semibold text-text-primary">
                        {row.name}
                        {row.is_striker && <span className="ml-1 text-accent-green">*</span>}
                        {row.is_batting && !row.is_striker && (
                          <span className="ml-1 text-text-muted">•</span>
                        )}
                      </div>
                      <div className="text-[11px] text-text-muted">{row.dismissal_status}</div>
                    </td>
                    <td className="px-3 py-2.5 text-right font-bold text-text-primary tabular-nums">
                      {row.runs}
                    </td>
                    <td className="px-3 py-2.5 text-right text-text-muted tabular-nums">
                      {row.balls}
                    </td>
                    <td className="px-3 py-2.5 text-right text-text-muted tabular-nums">
                      {row.fours}
                    </td>
                    <td className="px-3 py-2.5 text-right text-text-muted tabular-nums">
                      {row.sixes}
                    </td>
                    <td className="px-4 py-2.5 text-right text-text-muted tabular-nums">
                      {row.strike_rate.toFixed(1)}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* Extras & Yet to bat */}
        <div className="space-y-1.5 border-t border-border bg-bg-secondary/40 px-4 py-3 text-xs">
          <div className="flex justify-between">
            <span className="text-text-muted">Total</span>
            <span className="font-bold text-text-primary tabular-nums">
              {inn.runs}/{inn.wickets} ({inn.overs} Overs, CRR {inn.crr.toFixed(2)})
            </span>
          </div>
          {inn.yet_to_bat.length > 0 && (
            <div className="text-text-muted">
              <span className="font-semibold text-text-primary">Yet to bat: </span>
              {inn.yet_to_bat.map((p) => p.name).join(', ')}
            </div>
          )}
          {inn.fall_of_wickets.length > 0 && (
            <div className="text-text-muted">
              <span className="font-semibold text-text-primary">Fall of wickets: </span>
              {inn.fall_of_wickets
                .map((f) => `${f.wicket_number}-${f.score} (${f.batter_name}, ${f.overs})`)
                .join(', ')}
            </div>
          )}
        </div>
      </div>

      {/* Bowling Table */}
      <div className="kb-card overflow-hidden">
        <div className="border-b border-border bg-bg-secondary/45 px-4 py-3">
          <h3 className="font-display text-sm font-extrabold text-text-primary">
            Bowling — {inn.bowling_team}
          </h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[500px] text-left text-xs sm:text-sm">
            <thead className="border-b border-border bg-bg-secondary/70 text-[11px] uppercase tracking-wider text-text-muted">
              <tr>
                <th className="px-4 py-2.5 font-semibold">Bowler</th>
                <th className="px-3 py-2.5 text-right font-semibold">O</th>
                <th className="px-3 py-2.5 text-right font-semibold">M</th>
                <th className="px-3 py-2.5 text-right font-semibold">R</th>
                <th className="px-3 py-2.5 text-right font-semibold">W</th>
                <th className="px-4 py-2.5 text-right font-semibold">Econ</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/60">
              {inn.bowling.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-6 text-center text-text-muted">
                    No bowling figures recorded yet.
                  </td>
                </tr>
              ) : (
                inn.bowling.map((b) => (
                  <tr key={b.player_id} className="hover:bg-bg-elevated/40">
                    <td className="px-4 py-2.5 font-semibold text-text-primary">
                      {b.name}
                      {b.is_current_bowler && (
                        <span className="ml-1.5 rounded bg-accent-blue/15 px-1.5 py-0.5 text-[10px] font-bold text-accent-blue">
                          Bowling
                        </span>
                      )}
                    </td>
                    <td className="px-3 py-2.5 text-right text-text-muted tabular-nums">
                      {b.overs}
                    </td>
                    <td className="px-3 py-2.5 text-right text-text-muted tabular-nums">
                      {b.maidens}
                    </td>
                    <td className="px-3 py-2.5 text-right text-text-muted tabular-nums">
                      {b.runs}
                    </td>
                    <td className="px-3 py-2.5 text-right font-bold text-text-primary tabular-nums">
                      {b.wickets}
                    </td>
                    <td className="px-4 py-2.5 text-right text-text-muted tabular-nums">
                      {b.economy.toFixed(2)}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Charts */}
      <ScorecardCharts
        data={inn.over_progression}
        crr={inn.crr}
        runs={inn.runs}
        wickets={inn.wickets}
        targetRuns={inn.target_runs}
      />
    </div>
  );
}
