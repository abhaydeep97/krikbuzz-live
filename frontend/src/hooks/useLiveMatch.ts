import { useCallback, useEffect, useRef, useState } from 'react';
import { chatService } from '../services/chatService';
import { matchService } from '../services/matchService';
import { predictionService } from '../services/predictionService';
import { loadOfflineSnapshot, useMatchStore } from '../store/matchStore';
import type { BallEvent } from '../types';
import { useWebSocket } from './useWebSocket';

export function useLiveMatch(matchId: string, wicketAlertsEnabled: boolean) {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [hydrated, setHydrated] = useState(false);
  const refreshTimerRef = useRef<number | null>(null);
  const wicketAlertRef = useRef(wicketAlertsEnabled);
  wicketAlertRef.current = wicketAlertsEnabled;

  const loadInitialData = useCallback(async (signal?: AbortSignal) => {
    setLoading(true);
    setError(null);
    try {
      const [detail, balls, leaderboard, chat] = await Promise.all([
        matchService.getMatchDetail(matchId, signal),
        matchService.getBallsSince(matchId, 0, signal),
        predictionService.getLeaderboard(matchId, signal),
        chatService.getHistory(matchId, 50, signal),
      ]);
      const store = useMatchStore.getState();
      store.hydrateMatch(detail, balls, false);
      store.setLeaderboard(leaderboard);
      store.setChatMessages(chat);
      setHydrated(true);
    } catch {
      const cached = loadOfflineSnapshot(matchId);
      if (cached) {
        useMatchStore.getState().hydrateMatch(cached.detail, cached.balls, true, cached.savedAt);
        setHydrated(true);
        setError('Offline mode: displaying last cached scorecard.');
      } else {
        setError('Unable to load match data. Make sure the FastAPI backend is running.');
        useMatchStore.getState().setConnectionState('offline');
      }
    } finally {
      setLoading(false);
    }
  }, [matchId]);

  useEffect(() => {
    const controller = new AbortController();
    useMatchStore.getState().resetForMatch(matchId);
    setHydrated(false);
    void loadInitialData(controller.signal);

    return () => {
      controller.abort();
      if (refreshTimerRef.current !== null) {
        window.clearTimeout(refreshTimerRef.current);
      }
    };
  }, [matchId, loadInitialData]);

  // Debounced detail refresh when a ball arrives so batting/bowling scorecards stay authoritative
  const handleBall = useCallback(
    (ball: BallEvent) => {
      if (
        ball.is_wicket &&
        wicketAlertRef.current &&
        typeof window !== 'undefined' &&
        'Notification' in window &&
        Notification.permission === 'granted'
      ) {
        try {
          new Notification('WICKET! — Krikbuzz Live', {
            body: `${ball.display_over} ${ball.dismissed_player_name ?? ball.striker_name} is out (${ball.score ?? ''}/${ball.wickets ?? ''})`,
            icon: '/icon.svg',
          });
        } catch {
          // ignore notification error
        }
      }

      if (refreshTimerRef.current !== null) {
        window.clearTimeout(refreshTimerRef.current);
      }
      refreshTimerRef.current = window.setTimeout(async () => {
        try {
          const fresh = await matchService.getMatchDetail(matchId);
          useMatchStore.getState().setDetail(fresh);
          if (ball.over_completed) {
            const lb = await predictionService.getLeaderboard(matchId);
            useMatchStore.getState().setLeaderboard(lb);
          }
        } catch {
          // keep live streamed state
        }
      }, 250);
    },
    [matchId]
  );

  useWebSocket({
    matchId,
    enabled: hydrated,
    onBallReceived: handleBall,
  });

  return { loading, error, retry: () => loadInitialData() };
}
