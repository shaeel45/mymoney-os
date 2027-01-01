import { QueryClient } from '@tanstack/react-query';
import * as Notifications from 'expo-notifications';
import { create } from 'zustand';
import { ApiError, createApiClient, SessionError, type Tokens } from './api';
import { createQueue, type Pending } from './queue';
import { secureJson, useSession } from './session';

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: (count, error) => !(error instanceof ApiError || error instanceof SessionError) && count < 2,
      staleTime: 15_000,
    },
  },
});

export const api = createApiClient({
  getBaseUrl: () => useSession.getState().baseUrl,
  getTokens: () => useSession.getState().tokens,
  saveTokens: (tokens) => useSession.getState().update({ tokens }),
  onSessionExpired: async () => {
    queryClient.clear();
    await useSession.getState().update({ tokens: null });
  },
});

export const usePending = create<{ items: Pending[] }>(() => ({ items: [] }));

export const queue = createQueue(
  {
    load: async () => (await secureJson.get<Pending[]>('queue')) ?? [],
    save: (items) => secureJson.set('queue', items),
  },
  async (payload, key) => {
    await api('POST', '/transactions', { body: payload, key });
    void queryClient.invalidateQueries();
  },
  (items) => usePending.setState({ items }),
);

export async function signIn(baseUrl: string, email: string, password: string) {
  await useSession.getState().update({ baseUrl, email });
  const tokens = await api<Tokens>('POST', '/auth/login', { body: { email, password }, auth: false });
  queryClient.clear();
  await useSession.getState().update({ tokens: { accessToken: tokens.accessToken, refreshToken: tokens.refreshToken } });
  useSession.getState().setLocked(false);
}

export async function signOut() {
  // Best effort: the phone forgets the tokens even if the server cannot be reached.
  await api('POST', '/auth/logout').catch(() => {});
  queryClient.clear();
  await secureJson.remove('refs');
  // No reminders for a signed-out app.
  await Notifications.cancelAllScheduledNotificationsAsync().catch(() => {});
  await useSession.getState().update({ tokens: null, lastUsed: {} });
}
