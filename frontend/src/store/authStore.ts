import { create } from 'zustand';
import type { User } from '../types';

/**
 * Auth Store
 *
 * Security note (interview talking point):
 * JWT is kept primarily in memory, with optional sessionStorage persistence so
 * a page refresh preserves the logged-in session for this browser tab without
 * writing credentials to long-lived localStorage. Full security in production
 * would pair HttpOnly SameSite cookies for refresh tokens with short-lived
 * in-memory access tokens.
 */
const TOKEN_KEY = 'krikbuzz_auth_token';
const USER_KEY = 'krikbuzz_auth_user';

function readStoredToken(): string | null {
  try {
    return sessionStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

function readStoredUser(): User | null {
  try {
    const raw = sessionStorage.getItem(USER_KEY);
    return raw ? (JSON.parse(raw) as User) : null;
  } catch {
    return null;
  }
}

interface AuthState {
  token: string | null;
  user: User | null;
  setSession: (token: string, user: User) => void;
  clearSession: () => void;
}

export const useAuthStore = create<AuthState>((set) => ({
  token: readStoredToken(),
  user: readStoredUser(),
  setSession: (token, user) => {
    try {
      sessionStorage.setItem(TOKEN_KEY, token);
      sessionStorage.setItem(USER_KEY, JSON.stringify(user));
    } catch {
      // ignore storage errors in restricted contexts
    }
    set({ token, user });
  },
  clearSession: () => {
    try {
      sessionStorage.removeItem(TOKEN_KEY);
      sessionStorage.removeItem(USER_KEY);
    } catch {
      // ignore
    }
    set({ token: null, user: null });
  },
}));
