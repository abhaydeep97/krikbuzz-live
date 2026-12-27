import { api } from './api';
import type { ChatMessage } from '../types';

export const chatService = {
  async getHistory(matchId: string, limit = 50, signal?: AbortSignal): Promise<ChatMessage[]> {
    const { data } = await api.get<{ messages: ChatMessage[] }>(
      `/api/matches/${encodeURIComponent(matchId)}/chat`,
      { params: { limit }, signal }
    );
    return data.messages;
  },

  async sendMessage(matchId: string, text: string): Promise<ChatMessage> {
    const { data } = await api.post<{ message: ChatMessage }>(
      `/api/matches/${encodeURIComponent(matchId)}/chat`,
      { text }
    );
    return data.message;
  },
};
