import axios, { AxiosError, InternalAxiosRequestConfig } from 'axios';

import { useAuthStore } from '../stores/auth-store';
import { useLanguageStore } from '../stores/language-store';
import {
  ApiResponse,
  AuthResponseData,
  ApiErrorPayload,
  BulkCreateUnitsPayload,
  BulkCreateUnitsResult,
  ChangePasswordInput,
  CreateUnitInput,
  ForgotPasswordInput,
  Property,
  PropertySummary,
  ResetPasswordInput,
  ResetPasswordDirectInput,
  Unit,
  VerifyResetOtpInput,
} from './types';

const API_URL = process.env.NEXT_PUBLIC_API_URL;

if (!API_URL) {
  throw new Error('NEXT_PUBLIC_API_URL is not configured.');
}

export const apiClient = axios.create({
  baseURL: API_URL,
  headers: {
    'Content-Type': 'application/json',
  },
  timeout: 15000,
});

export function getApiErrorMessage(error: unknown, fallback: string): string {
  if (axios.isAxiosError<ApiErrorPayload>(error)) {
    return error.response?.data?.message || fallback;
  }

  if (error instanceof Error && error.message) {
    return error.message;
  }

  return fallback;
}

type AuthRequest = InternalAxiosRequestConfig & { sessionVersion?: number; retried?: boolean };
const sessionRoutes = new Set(['/auth/login', '/auth/register']);
const sessionClient = axios.create({
  baseURL: '/session',
  headers: { 'X-Requested-With': 'BariVara' },
  timeout: 15000,
});

// Attach the current access token and language.
apiClient.interceptors.request.use(
  (config: AuthRequest) => {
    const state = useAuthStore.getState();
    if (sessionRoutes.has(config.url ?? '')) {
      config.baseURL = '/session';
      config.headers.set('X-Requested-With', 'BariVara');
    } else {
      if (config.sessionVersion !== undefined && config.sessionVersion !== state.sessionVersion) {
        throw new axios.CanceledError('Session changed');
      }
      config.sessionVersion = state.sessionVersion;
      if (state.accessToken) config.headers.Authorization = `Bearer ${state.accessToken}`;
    }

    // Language header
    const lang = useLanguageStore.getState().language || 'bn';
    if (config.headers) {
      config.headers['Accept-Language'] = lang;
    }

    return config;
  },
  (error) => Promise.reject(error)
);

let refreshInFlight: { version: number; promise: Promise<void> } | undefined;

function refreshSession() {
  const initial = useAuthStore.getState();
  const version = initial.sessionVersion;
  if (refreshInFlight?.version === version) return refreshInFlight.promise;

  const promise = sessionClient.post<ApiResponse<AuthResponseData>>('/auth/refresh', {})
    .then(({ data }) => {
      const state = useAuthStore.getState();
      if (state.sessionVersion !== version) throw new axios.CanceledError('Session changed');
      if (!data.success || !data.data?.accessToken || !data.data.user) {
        throw new Error('Session response is incomplete');
      }
      if (!state.user || state.user.id !== data.data.user.id) {
        state.setAuth(data.data.user, data.data);
      } else {
        state.setTokens(data.data.accessToken);
      }
    })
    .catch((error: unknown) => {
      const state = useAuthStore.getState();
      if (state.sessionVersion === version && axios.isAxiosError(error) && error.response?.status === 401) {
        state.logout();
      }
      throw error;
    })
    .finally(() => {
      if (refreshInFlight?.promise === promise) refreshInFlight = undefined;
    });
  refreshInFlight = { version, promise };
  return promise;
}

export async function restoreSession() {
  if (useAuthStore.getState()._hasHydrated) return;
  try {
    localStorage.removeItem('barivara-auth');
  } catch {
    // The session works even when browser storage is unavailable.
  }
  try {
    await refreshSession();
  } catch {
    // Public pages also load when there is no active session.
  } finally {
    useAuthStore.getState().setHasHydrated(true);
  }
}

export async function signOut(everywhere = false) {
  const initial = useAuthStore.getState();
  try {
    await sessionClient.post(everywhere ? '/auth/logout-all' : '/auth/logout', {});
  } catch (error) {
    if (axios.isAxiosError(error) && error.response?.status === 401) {
      // An expired or revoked cookie cannot authorize account-wide logout.
      await sessionClient.post('/auth/logout', {});
      if (useAuthStore.getState().sessionVersion === initial.sessionVersion) initial.logout();
    }
    throw error;
  }
  if (useAuthStore.getState().sessionVersion === initial.sessionVersion) initial.logout();
}

apiClient.interceptors.response.use(undefined, async (error: AxiosError<ApiErrorPayload>) => {
  const request = error.config as AuthRequest | undefined;
  const state = useAuthStore.getState();
  if (error.response?.status !== 401 || !request || request.retried ||
      request.sessionVersion !== state.sessionVersion || !state.isAuthenticated) {
    throw error;
  }
  request.retried = true;
  if (request.headers.get('Authorization') === `Bearer ${state.accessToken}`) {
    await refreshSession();
  }
  if (useAuthStore.getState().sessionVersion !== request.sessionVersion) {
    throw new axios.CanceledError('Session changed');
  }
  return apiClient(request);
});

// Domain API methods keep transport details out of UI components.
export const propertiesApi = {
  get: (propertyId: string) => apiClient.get<ApiResponse<Property>>(`/properties/${propertyId}`),
  getSummary: (propertyId: string) =>
    apiClient.get<ApiResponse<PropertySummary>>(`/properties/${propertyId}/summary`),
};

export const unitsApi = {
  listByProperty: (propertyId: string) =>
    apiClient.get<ApiResponse<Unit[]>>(`/properties/${propertyId}/units?limit=100`),
  create: (propertyId: string, payload: CreateUnitInput) =>
    apiClient.post<ApiResponse<Unit>>(`/properties/${propertyId}/units`, payload),
  update: (unitId: string, payload: Partial<Unit>) => apiClient.patch<ApiResponse<Unit>>(`/units/${unitId}`, payload),
  remove: (unitId: string) => apiClient.delete(`/units/${unitId}`),
  bulkCreate: (propertyId: string, payload: BulkCreateUnitsPayload) =>
    apiClient.post<ApiResponse<BulkCreateUnitsResult>>(`/properties/${propertyId}/units/bulk`, payload),
};

export const authApi = {
  changePassword: (payload: ChangePasswordInput) =>
    apiClient.post<ApiResponse<{ message: string }>>('/auth/change-password', payload),
  forgotPassword: (payload: ForgotPasswordInput) =>
    apiClient.post<ApiResponse<{ message: string; identifier: string }>>('/auth/forgot-password', payload),
  verifyResetOtp: (payload: VerifyResetOtpInput) =>
    apiClient.post<ApiResponse<{ resetToken: string; identifier: string; message: string }>>(
      '/auth/verify-password-reset-otp',
      payload,
    ),
  resetPassword: (payload: ResetPasswordInput) =>
    apiClient.post<ApiResponse<{ message: string }>>('/auth/reset-password', payload),
  resetPasswordDirect: (payload: ResetPasswordDirectInput) =>
    apiClient.post<ApiResponse<{ message: string }>>('/auth/reset-password-direct', payload),
};

