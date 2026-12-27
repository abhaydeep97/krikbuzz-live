import { useEffect, useState } from 'react';
import { BarChart3, TrendingUp } from 'lucide-react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  LabelList,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { OverProgressionPoint } from '../../types';

interface ScorecardChartsProps {
  data: OverProgressionPoint[];
  crr: number;
  runs: number;
  wickets: number;
  targetRuns: number | null;
}

function useIsDarkTheme(): boolean {
  const [isDark, setIsDark] = useState(() =>
    typeof document !== 'undefined'
      ? document.documentElement.getAttribute('data-theme') !== 'light'
      : true
  );

  useEffect(() => {
    const sync = () => {
      setIsDark(document.documentElement.getAttribute('data-theme') !== 'light');
    };
    const observer = new MutationObserver(sync);
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-theme'],
    });
    return () => observer.disconnect();
  }, []);

  return isDark;
}

interface CustomTooltipProps {
  active?: boolean;
  payload?: Array<{ payload: OverProgressionPoint }>;
  isDark: boolean;
  mode: 'bar' | 'area';
}

function ChartTooltip({ active, payload, isDark, mode }: CustomTooltipProps) {
  if (!active || !payload || payload.length === 0) return null;
  const point = payload[0].payload;

  return (
    <div
      className={`rounded-xl border px-3 py-2 text-xs shadow-xl backdrop-blur-md ${
        isDark
          ? 'border-slate-700/80 bg-[#0c1425]/95 text-slate-100'
          : 'border-slate-200 bg-white/95 text-slate-900'
      }`}
    >
      <div className="mb-1 flex items-center justify-between gap-4 border-b border-current/10 pb-1 font-bold">
        <span>Over {point.over}</span>
        {point.wickets > 0 && (
          <span className="rounded-full bg-rose-500/15 px-1.5 py-0.5 text-[10px] font-extrabold text-rose-500">
            {point.wickets} W
          </span>
        )}
      </div>
      <div className="space-y-0.5 tabular-nums">
        <div className="flex justify-between gap-4">
          <span className={isDark ? 'text-slate-400' : 'text-slate-500'}>
            {mode === 'bar' ? 'Over Runs' : 'Total Score'}
          </span>
          <span className="font-extrabold text-emerald-500">
            {mode === 'bar' ? `${point.runs}` : `${point.cumulative_runs}`}
          </span>
        </div>
        <div className="flex justify-between gap-4">
          <span className={isDark ? 'text-slate-400' : 'text-slate-500'}>
            {mode === 'bar' ? 'Cumulative' : 'This Over'}
          </span>
          <span className="font-semibold text-sky-500">
            {mode === 'bar' ? `${point.cumulative_runs}` : `+${point.runs}`}
          </span>
        </div>
      </div>
    </div>
  );
}

interface WormDotProps {
  cx?: number;
  cy?: number;
  payload?: OverProgressionPoint;
  isDark: boolean;
}

function WormDot({ cx, cy, payload, isDark }: WormDotProps) {
  if (cx === undefined || cy === undefined || !payload) return null;
  if (payload.wickets > 0) {
    return (
      <g>
        <circle cx={cx} cy={cy} r={8} fill="#F43F5E" fillOpacity={0.2} />
        <circle
          cx={cx}
          cy={cy}
          r={4.5}
          fill="#F43F5E"
          stroke={isDark ? '#0c1425' : '#ffffff'}
          strokeWidth={2}
        />
      </g>
    );
  }
  return (
    <circle
      cx={cx}
      cy={cy}
      r={3.5}
      fill="#0EA5E9"
      stroke={isDark ? '#0c1425' : '#ffffff'}
      strokeWidth={1.75}
    />
  );
}

export function ScorecardCharts({
  data,
  crr,
  runs,
  wickets,
  targetRuns,
}: ScorecardChartsProps) {
  const isDark = useIsDarkTheme();

  if (data.length === 0) return null;

  const gridColor = isDark ? 'rgba(148, 163, 184, 0.14)' : '#E2E8F0';
  const axisColor = isDark ? '#94A3B8' : '#64748B';
  const labelColor = isDark ? '#CBD5E1' : '#334155';
  const maxRunsInOver = Math.max(...data.map((d) => d.runs), 6);
  const yMaxBar = Math.ceil((maxRunsInOver + 3) / 4) * 4;
  const maxCum = Math.max(...data.map((d) => d.cumulative_runs), targetRuns ?? 0, 10);

  return (
    <div className="grid gap-4 md:grid-cols-2">
      {/* Runs per Over (Manhattan Chart) */}
      <div className="kb-card overflow-hidden">
        <div className="h-[3px] bg-gradient-to-r from-emerald-500 via-teal-400 to-sky-400" />
        <div className="p-4 sm:p-5">
          <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-emerald-500/15 text-emerald-500">
                <BarChart3 className="h-4 w-4" aria-hidden="true" />
              </span>
              <div>
                <h3 className="font-display text-sm font-extrabold leading-tight text-text-primary">
                  Runs per Over
                </h3>
                <p className="text-[11px] text-text-muted">Color-coded by over impact</p>
              </div>
            </div>
            <span className="rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-0.5 text-[11px] font-bold text-emerald-500 tabular-nums">
              CRR {crr.toFixed(2)}
            </span>
          </div>

          {/* Compact legend matching prediction buckets */}
          <div className="mb-3 flex flex-wrap items-center gap-3 text-[10px] font-semibold text-text-muted">
            <span className="inline-flex items-center gap-1">
              <span className="h-2.5 w-2.5 rounded-sm bg-gradient-to-b from-emerald-400 to-emerald-600" />
              11+ big
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="h-2.5 w-2.5 rounded-sm bg-gradient-to-b from-sky-400 to-sky-600" />
              6–10 steady
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="h-2.5 w-2.5 rounded-sm bg-gradient-to-b from-slate-400 to-slate-500" />
              0–5 tight
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="h-2 w-2 rounded-full bg-rose-500" />
              Wicket
            </span>
          </div>

          <div className="h-56 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data} margin={{ top: 20, right: 8, left: -18, bottom: 0 }}>
                <defs>
                  <linearGradient id="kbBarBig" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#34D399" stopOpacity={1} />
                    <stop offset="100%" stopColor="#059669" stopOpacity={0.92} />
                  </linearGradient>
                  <linearGradient id="kbBarMid" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#38BDF8" stopOpacity={1} />
                    <stop offset="100%" stopColor="#0284C7" stopOpacity={0.92} />
                  </linearGradient>
                  <linearGradient id="kbBarLow" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor={isDark ? '#64748B' : '#94A3B8'} stopOpacity={0.95} />
                    <stop offset="100%" stopColor={isDark ? '#475569' : '#64748B'} stopOpacity={0.9} />
                  </linearGradient>
                </defs>

                <CartesianGrid vertical={false} strokeDasharray="4 4" stroke={gridColor} />
                <XAxis
                  dataKey="over"
                  axisLine={{ stroke: gridColor }}
                  tickLine={false}
                  tick={{ fill: axisColor, fontSize: 11, fontWeight: 600 }}
                  tickFormatter={(v) => `${v}`}
                />
                <YAxis
                  domain={[0, yMaxBar]}
                  axisLine={false}
                  tickLine={false}
                  tick={{ fill: axisColor, fontSize: 11 }}
                  allowDecimals={false}
                />
                <Tooltip
                  cursor={{ fill: isDark ? 'rgba(148,163,184,0.08)' : 'rgba(15,23,42,0.04)', radius: 8 }}
                  content={<ChartTooltip isDark={isDark} mode="bar" />}
                />
                <Bar
                  dataKey="runs"
                  radius={[8, 8, 2, 2]}
                  maxBarSize={42}
                  isAnimationActive={false}
                >
                  {data.map((entry) => {
                    const fill =
                      entry.runs >= 11
                        ? 'url(#kbBarBig)'
                        : entry.runs >= 6
                          ? 'url(#kbBarMid)'
                          : 'url(#kbBarLow)';
                    return (
                      <Cell
                        key={`over-${entry.over}`}
                        fill={fill}
                        stroke={entry.wickets > 0 ? '#F43F5E' : 'none'}
                        strokeWidth={entry.wickets > 0 ? 1.5 : 0}
                      />
                    );
                  })}
                  <LabelList
                    dataKey="runs"
                    position="top"
                    offset={6}
                    style={{ fill: labelColor, fontSize: 11, fontWeight: 700 }}
                  />
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Cumulative Scoring Progression (Worm Chart) */}
      <div className="kb-card overflow-hidden">
        <div className="h-[3px] bg-gradient-to-r from-sky-400 via-indigo-400 to-emerald-400" />
        <div className="p-4 sm:p-5">
          <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-sky-500/15 text-sky-500">
                <TrendingUp className="h-4 w-4" aria-hidden="true" />
              </span>
              <div>
                <h3 className="font-display text-sm font-extrabold leading-tight text-text-primary">
                  Cumulative Progression
                </h3>
                <p className="text-[11px] text-text-muted">
                  Run worm {targetRuns ? `· Target ${targetRuns}` : '· Wickets marked in red'}
                </p>
              </div>
            </div>
            <span className="rounded-full border border-sky-500/30 bg-sky-500/10 px-2.5 py-0.5 text-[11px] font-bold text-sky-500 tabular-nums">
              {runs}/{wickets}
            </span>
          </div>

          <div className="mb-3 flex flex-wrap items-center gap-3 text-[10px] font-semibold text-text-muted">
            <span className="inline-flex items-center gap-1">
              <span className="h-2 w-4 rounded-full bg-gradient-to-r from-sky-400 via-indigo-400 to-emerald-400" />
              Total runs
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="h-2 w-2 rounded-full bg-rose-500" />
              Wicket fell
            </span>
            {targetRuns !== null && (
              <span className="inline-flex items-center gap-1">
                <span className="h-0 w-3 border-t-2 border-dashed border-amber-500" />
                Target ({targetRuns})
              </span>
            )}
          </div>

          <div className="h-56 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={data} margin={{ top: 20, right: 12, left: -18, bottom: 0 }}>
                <defs>
                  <linearGradient id="kbWormStroke" x1="0" y1="0" x2="1" y2="0">
                    <stop offset="0%" stopColor="#0EA5E9" />
                    <stop offset="55%" stopColor="#6366F1" />
                    <stop offset="100%" stopColor="#10B981" />
                  </linearGradient>
                  <linearGradient id="kbWormFill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#38BDF8" stopOpacity={isDark ? 0.34 : 0.28} />
                    <stop offset="65%" stopColor="#6366F1" stopOpacity={isDark ? 0.12 : 0.08} />
                    <stop offset="100%" stopColor="#10B981" stopOpacity={0.01} />
                  </linearGradient>
                </defs>

                <CartesianGrid vertical={false} strokeDasharray="4 4" stroke={gridColor} />
                <XAxis
                  dataKey="over"
                  axisLine={{ stroke: gridColor }}
                  tickLine={false}
                  tick={{ fill: axisColor, fontSize: 11, fontWeight: 600 }}
                />
                <YAxis
                  domain={[0, Math.ceil((maxCum * 1.1) / 10) * 10]}
                  axisLine={false}
                  tickLine={false}
                  tick={{ fill: axisColor, fontSize: 11 }}
                  allowDecimals={false}
                />
                <Tooltip
                  cursor={{ stroke: isDark ? '#475569' : '#CBD5E1', strokeDasharray: '3 3' }}
                  content={<ChartTooltip isDark={isDark} mode="area" />}
                />
                {targetRuns !== null && (
                  <ReferenceLine
                    y={targetRuns}
                    stroke="#F59E0B"
                    strokeDasharray="5 5"
                    strokeWidth={1.75}
                    label={{
                      value: `Target ${targetRuns}`,
                      position: 'insideTopRight',
                      fill: '#F59E0B',
                      fontSize: 10,
                      fontWeight: 700,
                    }}
                  />
                )}
                <Area
                  type="monotone"
                  dataKey="cumulative_runs"
                  stroke="url(#kbWormStroke)"
                  fill="url(#kbWormFill)"
                  strokeWidth={3}
                  dot={<WormDot isDark={isDark} />}
                  activeDot={{ r: 6, fill: '#10B981', stroke: '#ffffff', strokeWidth: 2 }}
                  isAnimationActive={false}
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>
    </div>
  );
}
