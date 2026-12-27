import { create } from 'zustand';
import type {
  BallEvent,
  ChatMessage,
  ConnectionState,
  InningsSummaryAI,
  LeaderboardEntry,
  MatchDetail,
} from '../types';

const CACHE_PREFIX = 'krikbuzz_offline_match_';

export interface CachedMatchPayload {
  detail: MatchDetail;
  balls: BallEvent[];
  lastSeq: number;
  savedAt: string;
}

export function saveOfflineSnapshot(matchId: string, payload: CachedMatchPayload): void {
  try {
    localStorage.setItem(`${CACHE_PREFIX}${matchId}`, JSON.stringify(payload));
  } catch {
    // ignore quota errors
  }
}

export function loadOfflineSnapshot(matchId: string): CachedMatchPayload | null {
  try {
    const raw = localStorage.getItem(`${CACHE_PREFIX}${matchId}`);
    if (!raw) return null;
    return JSON.parse(raw) as CachedMatchPayload;
  } catch {
    return null;
  }
}

export interface FlashEvent {
  seq: number;
  kind: 'four' | 'six' | 'wicket';
  label: string;
}

interface MatchState {
  activeMatchId: string | null;
  detail: MatchDetail | null;
  balls: BallEvent[];
  lastSeq: number;
  connectionState: ConnectionState;
  leaderboard: LeaderboardEntry[];
  chatMessages: ChatMessage[];
  aiSummaries: InningsSummaryAI[];
  lastUpdatedAt: string | null;
  isFromCache: boolean;
  flashEvent: FlashEvent | null;
  gapDetectedAt: number | null;

  resetForMatch: (matchId: string) => void;
  setConnectionState: (state: ConnectionState) => void;
  hydrateMatch: (detail: MatchDetail, balls: BallEvent[], fromCache?: boolean, savedAt?: string) => void;
  setDetail: (detail: MatchDetail) => void;
  ingestBall: (ball: BallEvent) => { inserted: boolean; gap: boolean };
  updateCommentary: (seq: number, commentary: string, source: string) => void;
  setLeaderboard: (rows: LeaderboardEntry[]) => void;
  setChatMessages: (messages: ChatMessage[]) => void;
  appendChatMessage: (message: ChatMessage) => void;
  addInningsSummary: (summary: InningsSummaryAI) => void;
  clearFlashEvent: () => void;
}

export const useMatchStore = create<MatchState>((set, get) => ({
  activeMatchId: null,
  detail: null,
  balls: [],
  lastSeq: 0,
  connectionState: 'connecting',
  leaderboard: [],
  chatMessages: [],
  aiSummaries: [],
  lastUpdatedAt: null,
  isFromCache: false,
  flashEvent: null,
  gapDetectedAt: null,

  resetForMatch: (matchId) =>
    set({
      activeMatchId: matchId,
      detail: null,
      balls: [],
      lastSeq: 0,
      connectionState: 'connecting',
      leaderboard: [],
      chatMessages: [],
      aiSummaries: [],
      lastUpdatedAt: null,
      isFromCache: false,
      flashEvent: null,
      gapDetectedAt: null,
    }),

  setConnectionState: (connectionState) => set({ connectionState }),

  hydrateMatch: (detail, balls, fromCache = false, savedAt) => {
    const dedup = new Map<number, BallEvent>();
    for (const b of balls) dedup.set(b.seq, b);
    const sorted = Array.from(dedup.values()).sort((a, b) => a.seq - b.seq);
    const maxBallSeq = sorted.length > 0 ? sorted[sorted.length - 1].seq : 0;
    const lastSeq = fromCache ? maxBallSeq : Math.max(detail.last_seq ?? 0, maxBallSeq);
    const nowIso = savedAt ?? new Date().toISOString();

    if (!fromCache && detail.id) {
      saveOfflineSnapshot(detail.id, {
        detail: { ...detail, last_seq: lastSeq },
        balls: sorted.slice(-150),
        lastSeq,
        savedAt: nowIso,
      });
    }

    set({
      activeMatchId: detail.id,
      detail,
      balls: sorted,
      lastSeq,
      aiSummaries: detail.ai_innings_summaries ?? [],
      lastUpdatedAt: nowIso,
      isFromCache: fromCache,
    });
  },

  setDetail: (detail) => {
    const state = get();
    const lastSeq = Math.max(state.lastSeq, detail.last_seq ?? 0);
    const nowIso = new Date().toISOString();
    saveOfflineSnapshot(detail.id, {
      detail: { ...detail, last_seq: lastSeq },
      balls: state.balls.slice(-150),
      lastSeq,
      savedAt: nowIso,
    });
    set({
      detail,
      lastSeq,
      aiSummaries: detail.ai_innings_summaries ?? state.aiSummaries,
      lastUpdatedAt: nowIso,
      isFromCache: false,
    });
  },

  ingestBall: (ball) => {
    const state = get();
    // Deduplicate strictly by sequence number
    if (ball.seq <= state.lastSeq && state.balls.some((b) => b.seq === ball.seq)) {
      return { inserted: false, gap: false };
    }

    const gap = state.lastSeq > 0 && ball.seq > state.lastSeq + 1;
    const existingMap = new Map<number, BallEvent>();
    for (const b of state.balls) existingMap.set(b.seq, b);
    existingMap.set(ball.seq, ball);
    const sorted = Array.from(existingMap.values()).sort((a, b) => a.seq - b.seq);
    const newLastSeq = Math.max(state.lastSeq, ball.seq);
    const nowIso = new Date().toISOString();

    let updatedDetail = state.detail;
    if (updatedDetail && typeof ball.score === 'number' && typeof ball.wickets === 'number') {
      updatedDetail = {
        ...updatedDetail,
        score: ball.score,
        wickets: ball.wickets,
        legal_balls: ball.legal_balls ?? updatedDetail.legal_balls,
        overs: ball.overs ?? updatedDetail.overs,
        crr: ball.crr ?? updatedDetail.crr,
        rrr: ball.rrr !== undefined ? ball.rrr : updatedDetail.rrr,
        target_runs: ball.target !== undefined ? ball.target : updatedDetail.target_runs,
        last_seq: newLastSeq,
        current_innings_no: ball.innings_number,
        recent_balls: sorted.slice(-6),
        result_summary: ball.result_summary ?? updatedDetail.result_summary,
      };
    }

    let flashEvent: FlashEvent | null = state.flashEvent;
    if (ball.is_wicket) {
      flashEvent = { seq: ball.seq, kind: 'wicket', label: 'WICKET!' };
    } else if (ball.batter_runs === 6) {
      flashEvent = { seq: ball.seq, kind: 'six', label: 'MAXIMUM! SIX' };
    } else if (ball.batter_runs === 4) {
      flashEvent = { seq: ball.seq, kind: 'four', label: 'FOUR!' };
    }

    if (updatedDetail) {
      saveOfflineSnapshot(updatedDetail.id, {
        detail: updatedDetail,
        balls: sorted.slice(-150),
        lastSeq: newLastSeq,
        savedAt: nowIso,
      });
    }

    set({
      balls: sorted,
      lastSeq: newLastSeq,
      detail: updatedDetail,
      lastUpdatedAt: nowIso,
      isFromCache: false,
      flashEvent,
      gapDetectedAt: gap ? state.lastSeq : null,
    });

    return { inserted: true, gap };
  },

  updateCommentary: (seq, commentary, source) => {
    set((state) => ({
      balls: state.balls.map((b) =>
        b.seq === seq ? { ...b, commentary, commentary_source: source } : b
      ),
    }));
  },

  setLeaderboard: (leaderboard) => set({ leaderboard }),

  setChatMessages: (chatMessages) => set({ chatMessages }),

  appendChatMessage: (message) => {
    set((state) => {
      if (state.chatMessages.some((m) => m.id === message.id)) {
        return state;
      }
      return { chatMessages: [...state.chatMessages, message].slice(-120) };
    });
  },

  addInningsSummary: (summary) => {
    set((state) => {
      const filtered = state.aiSummaries.filter(
        (s) => s.innings_number !== summary.innings_number
      );
      return { aiSummaries: [...filtered, summary].sort((a, b) => a.innings_number - b.innings_number) };
    });
  },

  clearFlashEvent: () => set({ flashEvent: null }),
}));
