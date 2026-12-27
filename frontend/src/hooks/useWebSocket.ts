import { useEffect, useRef } from 'react';
import { matchService } from '../services/matchService';
import { useMatchStore } from '../store/matchStore';
import type { BallEvent, ServerWSEvent } from '../types';
import { resolveWsUrl } from '../utils/cricket';

interface UseWebSocketOptions {
  matchId: string;
  enabled?: boolean;
  onBallReceived?: (ball: BallEvent) => void;
}

/**
 * Shared resilient WebSocket hook with:
 * - Single active connection per match (React Strict Mode safe)
 * - Automatic replay using `since=lastSeq`
 * - Sequence gap detection + REST fallback recovery
 * - Exponential backoff with jitter
 * - Heartbeat ping/pong
 * - Honest online/offline/reconnecting state reporting
 */
export function useWebSocket({ matchId, enabled = true, onBallReceived }: UseWebSocketOptions) {
  const onBallRef = useRef(onBallReceived);
  onBallRef.current = onBallReceived;

  useEffect(() => {
    if (!enabled || !matchId) return;

    let cancelled = false;
    let socket: WebSocket | null = null;
    let reconnectTimer: number | null = null;
    let heartbeatTimer: number | null = null;
    let attempt = 0;
    let recoveringGap = false;

    const setConnectionState = useMatchStore.getState().setConnectionState;

    const clearTimers = () => {
      if (reconnectTimer !== null) {
        window.clearTimeout(reconnectTimer);
        reconnectTimer = null;
      }
      if (heartbeatTimer !== null) {
        window.clearInterval(heartbeatTimer);
        heartbeatTimer = null;
      }
    };

    const recoverGapViaRest = async (fromSeq: number) => {
      if (recoveringGap || cancelled) return;
      recoveringGap = true;
      try {
        const missed = await matchService.getBallsSince(matchId, fromSeq);
        if (!cancelled) {
          for (const b of missed) {
            useMatchStore.getState().ingestBall(b);
          }
        }
      } catch {
        // Will retry on next reconnect
      } finally {
        recoveringGap = false;
      }
    };

    const scheduleReconnect = () => {
      if (cancelled) return;
      if (!navigator.onLine) {
        setConnectionState('offline');
        return;
      }
      setConnectionState('reconnecting');
      const baseDelay = Math.min(1000 * 2 ** attempt, 15000);
      const jitter = Math.floor(Math.random() * 500);
      attempt += 1;
      reconnectTimer = window.setTimeout(connect, baseDelay + jitter);
    };

    const connect = () => {
      if (cancelled) return;
      if (!navigator.onLine) {
        setConnectionState('offline');
        return;
      }

      const sinceSeq = useMatchStore.getState().lastSeq;
      setConnectionState(attempt === 0 ? 'connecting' : 'reconnecting');

      const wsUrl = resolveWsUrl(matchId, sinceSeq);
      try {
        socket = new WebSocket(wsUrl);
      } catch {
        scheduleReconnect();
        return;
      }

      socket.onopen = () => {
        if (cancelled) {
          socket?.close();
          return;
        }
        attempt = 0;
        setConnectionState('live');
        // Heartbeat ping every 20s to keep connections alive through proxies
        heartbeatTimer = window.setInterval(() => {
          if (socket && socket.readyState === WebSocket.OPEN) {
            socket.send('ping');
          }
        }, 20000);
      };

      socket.onmessage = (msgEvent) => {
        if (cancelled) return;
        let event: ServerWSEvent;
        try {
          event = JSON.parse(msgEvent.data as string) as ServerWSEvent;
        } catch {
          return;
        }

        const store = useMatchStore.getState();

        if (event.type === 'pong') return;

        if (event.type === 'ball') {
          const prevSeq = store.lastSeq;
          const { inserted, gap } = store.ingestBall(event);
          if (gap) {
            void recoverGapViaRest(prevSeq);
          }
          if (inserted) {
            onBallRef.current?.(event);
          }
          return;
        }

        if (event.type === 'commentary_update') {
          store.updateCommentary(event.seq, event.commentary, event.commentary_source);
          return;
        }

        if (event.type === 'leaderboard_update') {
          store.setLeaderboard(event.leaderboard);
          return;
        }

        if (event.type === 'chat') {
          store.appendChatMessage(event);
          return;
        }

        if (event.type === 'innings_summary') {
          store.addInningsSummary({
            innings_number: event.innings_number,
            summary_text: event.summary_text,
            highlights: event.highlights,
            source: event.source,
          });
        }
      };

      socket.onerror = () => {
        // onclose will handle backoff scheduling
      };

      socket.onclose = () => {
        clearTimers();
        if (!cancelled) {
          scheduleReconnect();
        }
      };
    };

    const handleOnline = () => {
      if (cancelled) return;
      attempt = 0;
      clearTimers();
      connect();
    };

    const handleOffline = () => {
      if (cancelled) return;
      clearTimers();
      setConnectionState('offline');
      socket?.close();
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    connect();

    return () => {
      cancelled = true;
      clearTimers();
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      if (socket && (socket.readyState === WebSocket.OPEN || socket.readyState === WebSocket.CONNECTING)) {
        socket.close();
      }
    };
  }, [matchId, enabled]);
}
