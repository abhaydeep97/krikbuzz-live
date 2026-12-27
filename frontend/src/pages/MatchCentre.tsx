import { useEffect, useRef, useState } from 'react';
import { useParams, useSearchParams } from 'react-router-dom';
import { AlertCircle } from 'lucide-react';
import { toast } from 'sonner';
import { useLiveMatch } from '../hooks/useLiveMatch';
import { useMatchStore } from '../store/matchStore';
import { Scoreboard } from '../components/scoreboard/Scoreboard';
import { ScorecardPanel } from '../components/scoreboard/ScorecardPanel';
import { CommentaryTimeline } from '../components/commentary/CommentaryTimeline';
import { PredictionPanel } from '../components/predictions/PredictionPanel';
import { LeaderboardPanel } from '../components/leaderboard/LeaderboardPanel';
import { FanChatPanel } from '../components/chat/FanChatPanel';
import { AskMatchPanel } from '../components/ai/AskMatchPanel';
import { Skeleton } from '../components/common/Skeleton';

const MOBILE_TABS = [
  { key: 'live', label: 'Live Feed' },
  { key: 'scorecard', label: 'Scorecard' },
  { key: 'predictions', label: 'Predict' },
  { key: 'leaderboard', label: 'Leaderboard' },
  { key: 'chat', label: 'Chat' },
  { key: 'ai', label: 'AI' },
];

export default function MatchCentre() {
  const { id = 'demo' } = useParams();
  const [searchParams, setSearchParams] = useSearchParams();
  const activeTab = searchParams.get('tab') || 'live';
  const [wicketAlerts, setWicketAlerts] = useState(false);
  const [highlightedPanel, setHighlightedPanel] = useState<'predictions' | 'leaderboard' | null>(null);

  const mainSectionRef = useRef<HTMLDivElement>(null);
  const predictionsRef = useRef<HTMLDivElement>(null);
  const leaderboardRef = useRef<HTMLDivElement>(null);
  const chatRef = useRef<HTMLDivElement>(null);
  const aiRef = useRef<HTMLDivElement>(null);

  const { loading, error, retry } = useLiveMatch(id, wicketAlerts);
  const detail = useMatchStore((s) => s.detail);

  // Sync desktop main tab directly from URL query param so header navigation always works
  const desktopMainTab: 'commentary' | 'scorecard' =
    activeTab === 'scorecard' ? 'scorecard' : 'commentary';

  useEffect(() => {
    if (!detail) return;
    let clearTimer: number | null = null;

    const scrollOptions: ScrollIntoViewOptions = { behavior: 'smooth', block: 'start' };
    if (activeTab === 'predictions') {
      predictionsRef.current?.scrollIntoView(scrollOptions);
      setHighlightedPanel('predictions');
      clearTimer = window.setTimeout(() => setHighlightedPanel(null), 1800);
    } else if (activeTab === 'leaderboard') {
      leaderboardRef.current?.scrollIntoView(scrollOptions);
      setHighlightedPanel('leaderboard');
      clearTimer = window.setTimeout(() => setHighlightedPanel(null), 1800);
    } else if (activeTab === 'scorecard') {
      mainSectionRef.current?.scrollIntoView(scrollOptions);
    } else if (activeTab === 'chat') {
      chatRef.current?.scrollIntoView(scrollOptions);
    } else if (activeTab === 'ai') {
      aiRef.current?.scrollIntoView(scrollOptions);
    } else if (activeTab === 'live') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }

    return () => {
      if (clearTimer !== null) window.clearTimeout(clearTimer);
    };
  }, [activeTab, detail === null]);

  const handleToggleWicketAlerts = async () => {
    if (wicketAlerts) {
      setWicketAlerts(false);
      toast.info('Browser wicket alerts disabled.');
      return;
    }
    if (typeof window === 'undefined' || !('Notification' in window)) {
      toast.info('Browser notifications are not supported on this device.');
      return;
    }
    const perm = await Notification.requestPermission();
    if (perm === 'granted') {
      setWicketAlerts(true);
      toast.success('Opt-in browser wicket alerts enabled for this tab.');
    } else {
      toast.warning('Notification permission denied.');
    }
  };

  if (loading && !detail) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-44 w-full rounded-2xl" />
        <div className="grid gap-4 lg:grid-cols-12">
          <Skeleton className="h-[460px] rounded-2xl lg:col-span-8" />
          <Skeleton className="h-[460px] rounded-2xl lg:col-span-4" />
        </div>
      </div>
    );
  }

  if (error && !detail) {
    return (
      <div className="mx-auto max-w-md rounded-2xl border border-accent-red/30 bg-bg-card p-8 text-center">
        <AlertCircle className="mx-auto mb-3 h-8 w-8 text-accent-red" />
        <h1 className="font-display text-lg font-bold text-text-primary">Match unavailable</h1>
        <p className="mt-1 text-sm text-text-muted">{error}</p>
        <button
          type="button"
          onClick={() => void retry()}
          className="mt-4 rounded-xl bg-accent-green px-5 py-2 text-sm font-bold text-slate-950 hover:bg-emerald-400"
        >
          Retry
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Top Scoreboard (sticky on mobile without overlapping header) */}
      <div className="lg:static">
        <Scoreboard
          wicketAlertsEnabled={wicketAlerts}
          onToggleWicketAlerts={() => void handleToggleWicketAlerts()}
        />
      </div>

      {/* Mobile horizontal scrollable tab selector */}
      <div className="flex gap-1.5 overflow-x-auto pb-1 lg:hidden" role="tablist" aria-label="Match sections">
        {MOBILE_TABS.map((t) => {
          const active = activeTab === t.key;
          return (
            <button
              key={t.key}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setSearchParams(t.key === 'live' ? {} : { tab: t.key })}
              className={`shrink-0 rounded-full border px-3.5 py-1.5 text-xs font-semibold transition-colors ${
                active
                  ? 'border-accent-green bg-accent-green text-slate-950'
                  : 'border-border bg-bg-card text-text-muted'
              }`}
            >
              {t.label}
            </button>
          );
        })}
      </div>

      {/* Mobile Content View */}
      <div className="space-y-4 lg:hidden">
        {activeTab === 'live' && <CommentaryTimeline />}
        {activeTab === 'scorecard' && <ScorecardPanel />}
        {activeTab === 'predictions' && (
          <div className="space-y-4">
            <PredictionPanel matchId={id} />
            <LeaderboardPanel />
          </div>
        )}
        {activeTab === 'leaderboard' && <LeaderboardPanel />}
        {activeTab === 'chat' && <FanChatPanel matchId={id} />}
        {activeTab === 'ai' && <AskMatchPanel matchId={id} />}
      </div>

      {/* Desktop Layout: Commentary/Scorecard (8 cols) + Predictions/Leaderboard (4 cols) */}
      <div className="hidden gap-4 lg:grid lg:grid-cols-12">
        <div ref={mainSectionRef} className="scroll-mt-24 space-y-4 lg:col-span-8">
          <div className="inline-flex rounded-full border border-border bg-bg-card p-1">
            <button
              type="button"
              onClick={() => setSearchParams({})}
              className={`rounded-full px-4 py-1.5 text-xs font-extrabold transition-all ${
                desktopMainTab === 'commentary'
                  ? 'bg-accent-green text-slate-950 shadow-[0_2px_10px_-2px_rgba(34,197,94,0.6)]'
                  : 'text-text-muted hover:text-text-primary'
              }`}
            >
              Commentary
            </button>
            <button
              type="button"
              onClick={() => setSearchParams({ tab: 'scorecard' })}
              className={`rounded-full px-4 py-1.5 text-xs font-extrabold transition-all ${
                desktopMainTab === 'scorecard'
                  ? 'bg-accent-green text-slate-950 shadow-[0_2px_10px_-2px_rgba(34,197,94,0.6)]'
                  : 'text-text-muted hover:text-text-primary'
              }`}
            >
              Scorecard &amp; Charts
            </button>
          </div>

          {desktopMainTab === 'commentary' ? <CommentaryTimeline /> : <ScorecardPanel />}

          {/* Dedicated Community & AI Panels */}
          <div className="grid gap-4 md:grid-cols-2">
            <div ref={chatRef} className="scroll-mt-24">
              <FanChatPanel matchId={id} />
            </div>
            <div ref={aiRef} className="scroll-mt-24">
              <AskMatchPanel matchId={id} />
            </div>
          </div>
        </div>

        <aside className="space-y-4 lg:col-span-4">
          <div
            ref={predictionsRef}
            className={`scroll-mt-24 rounded-2xl transition-all duration-300 ${
              highlightedPanel === 'predictions'
                ? 'ring-2 ring-accent-green ring-offset-2 ring-offset-bg-primary'
                : ''
            }`}
          >
            <PredictionPanel matchId={id} />
          </div>
          <div
            ref={leaderboardRef}
            className={`scroll-mt-24 rounded-2xl transition-all duration-300 ${
              highlightedPanel === 'leaderboard'
                ? 'ring-2 ring-amber-400 ring-offset-2 ring-offset-bg-primary'
                : ''
            }`}
          >
            <LeaderboardPanel />
          </div>
        </aside>
      </div>
    </div>
  );
}
