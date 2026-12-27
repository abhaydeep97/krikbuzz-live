import { api } from './api';

export const aiService = {
  async askMatch(matchId: string, question: string): Promise<string> {
    const { data } = await api.post<{ answer: string }>(
      `/api/matches/${encodeURIComponent(matchId)}/ask`,
      { question }
    );
    return data.answer;
  },
};
