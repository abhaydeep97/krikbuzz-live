import axios, { AxiosError } from 'axios';
import { useAuthStore } from '../store/authStore';
import { resolveApiBaseUrl } from '../utils/cricket';

export const api = axios.create({
  baseURL: resolveApiBaseUrl(),
  timeout: 15000,
  headers: {
    'Content-Type': 'application/json',
  },
});

api.interceptors.request.use((config) => {
  const token = useAuthStore.getState().token;
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

api.interceptors.response.use(
  (response) => response,
  (error: AxiosError<{ detail?: string }>) => {
    if (error.response?.status === 401 && useAuthStore.getState().token) {
      // Token expired or invalidated by server -> clear local session
      const path = error.config?.url ?? '';
      if (!path.includes('/api/auth/login') && !path.includes('/api/auth/signup')) {
        useAuthStore.getState().clearSession();
      }
    }
    return Promise.reject(error);
  }
);

export function extractApiError(error: unknown, fallback = 'Something went wrong. Please try again.'): string {
  if (axios.isAxiosError<{ detail?: string | { msg?: string }[] }>(error)) {
    const detail = error.response?.data?.detail;
    if (typeof detail === 'string' && detail.trim()) return detail;
    if (Array.isArray(detail) && detail.length > 0 && detail[0]?.msg) {
      return detail[0].msg;
    }
    if (!error.response) return 'Network error. Please check your connection.';
  }
  if (error instanceof Error && error.message) return error.message;
  return fallback;
}
