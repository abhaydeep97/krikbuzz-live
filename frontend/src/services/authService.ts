import { api } from './api';
import type { AuthResponse, User } from '../types';

export const authService = {
  async signup(payload: { name: string; email: string; password: string }): Promise<AuthResponse> {
    const { data } = await api.post<AuthResponse>('/api/auth/signup', payload);
    return data;
  },

  async login(payload: { email: string; password: string }): Promise<AuthResponse> {
    const { data } = await api.post<AuthResponse>('/api/auth/login', payload);
    return data;
  },

  async me(): Promise<User> {
    const { data } = await api.get<User>('/api/auth/me');
    return data;
  },
};
