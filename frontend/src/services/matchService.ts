import { api } from './api';
import type { AdminStatusResponse, BallEvent, MatchDetail, MatchSummary } from '../types';

export const matchService = {
  async health(): Promise<{ status: string }> {
    const { data } = await api.get<{ status: string }>('/api/health');
    return data;
  },

  async listMatches(signal?: AbortSignal): Promise<MatchSummary[]> {
    const { data } = await api.get<{ matches: MatchSummary[] }>('/api/matches', { signal });
    return data.matches;
  },

  async getMatchDetail(matchId: string, signal?: AbortSignal): Promise<MatchDetail> {
    const { data } = await api.get<MatchDetail>(`/api/matches/${encodeURIComponent(matchId)}`, { signal });
    return data;
  },

  async getBallsSince(matchId: string, since: number, signal?: AbortSignal): Promise<BallEvent[]> {
    const { data } = await api.get<{ balls: BallEvent[] }>(
      `/api/matches/${encodeURIComponent(matchId)}/balls`,
      { params: { since: Math.max(0, since) }, signal }
    );
    return data.balls;
  },

  async simulateDelivery(matchId: string): Promise<BallEvent> {
    const { data } = await api.post<{ ball: BallEvent }>(
      `/api/matches/${encodeURIComponent(matchId)}/simulate`
    );
    return data.ball;
  },

  async getAdminStatus(): Promise<AdminStatusResponse> {
    const { data } = await api.get<AdminStatusResponse>('/api/admin/status');
    return data;
  },
};
