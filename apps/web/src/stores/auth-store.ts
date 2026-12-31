import { create } from 'zustand';
import { User, AuthTokens } from '../lib/types';

interface AuthState {
  user: User | null;
  accessToken: string | null;
  isAuthenticated: boolean;
  _hasHydrated: boolean;
  sessionVersion: number;
  setHasHydrated: (state: boolean) => void;
  setAuth: (user: User, tokens: AuthTokens) => void;
  setTokens: (accessToken: string) => void;
  setUser: (user: User) => void;
  logout: () => void;
}

export const useAuthStore = create<AuthState>((set) => ({
  user: null,
  accessToken: null,
  isAuthenticated: false,
  _hasHydrated: false,
  sessionVersion: 0,
  setHasHydrated: (_hasHydrated) => set({ _hasHydrated }),
  setAuth: (user, tokens) => set((state) => ({
    user,
    accessToken: tokens.accessToken,
    isAuthenticated: true,
    sessionVersion: state.sessionVersion + 1,
  })),
  setTokens: (accessToken) => set({ accessToken }),
  setUser: (user) => set({ user }),
  logout: () => set((state) => ({
    user: null,
    accessToken: null,
    isAuthenticated: false,
    sessionVersion: state.sessionVersion + 1,
  })),
}));

/** Wait until the browser has checked its session cookie before redirecting. */
export const useAuthHydrated = () => useAuthStore((state) => state._hasHydrated);
export const useAuthUser = () => useAuthStore((state) => state.user);
export const useIsAuthenticated = () => useAuthStore((state) => state.isAuthenticated);
export const useSetAuth = () => useAuthStore((state) => state.setAuth);
export const useSetUser = () => useAuthStore((state) => state.setUser);
