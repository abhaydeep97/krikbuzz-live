import { api } from './api';
import type { LeaderboardEntry, PredictionBucket, PredictionRecord } from '../types';

export const predictionService = {
  async submitPrediction(
    matchId: string,
    payload: { innings: number; over: number; bucket: PredictionBucket }
  ): Promise<PredictionRecord> {
    const { data } = await api.post<{ prediction: PredictionRecord }>(
      `/api/matches/${encodeURIComponent(matchId)}/predictions`,
      payload
    );
    return data.prediction;
  },

  async getMyPredictions(matchId: string): Promise<PredictionRecord[]> {
    const { data } = await api.get<{ predictions: PredictionRecord[] }>(
      `/api/matches/${encodeURIComponent(matchId)}/predictions/me`
    );
    return data.predictions;
  },

  async getLeaderboard(matchId: string, signal?: AbortSignal): Promise<LeaderboardEntry[]> {
    const { data } = await api.get<{ leaderboard: LeaderboardEntry[] }>(
      `/api/matches/${encodeURIComponent(matchId)}/leaderboard`,
      { signal }
    );
    return data.leaderboard;
  },
};
