import { QueryClient } from '@tanstack/react-query';
import * as Notifications from 'expo-notifications';
import { create } from 'zustand';
import { toast } from '../ui/toast';
import { ApiError, createApiClient, RetryableError, SessionError, type Request, type Tokens } from './api';
import { clearNativeCapture, pushNativeCapture } from './capture-config';
import { createQueue, type Pending } from './queue';
import { secureJson, useSession } from './session';

type ApiOptions = NonNullable<Parameters<Request>[2]>;

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: (count, error) => !(error instanceof ApiError || error instanceof SessionError) && count < 2,
      staleTime: 15_000,
    },
  },
});

const rawApi = createApiClient({
  getBaseUrl: () => useSession.getState().baseUrl,
  getTokens: () => useSession.getState().tokens,
  saveTokens: (tokens) => useSession.getState().update({ tokens }),
  onSessionExpired: async () => {
    queryClient.clear();
    clearNativeCapture();
    await useSession.getState().update({ tokens: null, deviceToken: null });
  },
});

let deviceIssue: Promise<string | null> | null = null;

/** Gets an opaque token for background capture once per session; only its hash is stored by the API. */
export function ensureDeviceToken(): Promise<string | null> {
  const state = useSession.getState();
  if (!state.tokens) return Promise.resolve(null);
  if (state.deviceToken) return Promise.resolve(state.deviceToken);
  deviceIssue ??= (async () => {
    try {
      const made = await rawApi<{ token: string }>('POST', '/auth/device-token', { body: { name: 'Android app' } });
      await useSession.getState().update({ deviceToken: made.token });
      return made.token;
    } catch {
      return null;
    }
  })().finally(() => { deviceIssue = null; });
  return deviceIssue;
}

/** Friendly wording for every endpoint, so each success and failure tells the owner what happened. */
function actionText(method: string, path: string): { success: string; failure: string } {
  const m = method.toUpperCase();
  if (m === 'GET') return { success: 'Loaded', failure: "Couldn't load this" };
  if (path.startsWith('/auth/login')) return { success: 'Signed in', failure: "Couldn't sign in" };
  if (path.startsWith('/auth/logout')) return { success: 'Signed out', failure: "Couldn't sign out" };
  if (path.startsWith('/transactions')) {
    if (path.endsWith('/reverse')) return { success: 'Entry reversed', failure: "Couldn't reverse entry" };
    if (m === 'POST') return { success: 'Entry saved', failure: "Couldn't save entry" };
    return { success: 'Notes saved', failure: "Couldn't save notes" };
  }
  if (path.startsWith('/accounts')) {
    if (path.endsWith('/opening-balance')) return { success: 'Opening balance set', failure: "Couldn't set opening balance" };
    if (m === 'POST') return { success: 'Account created', failure: "Couldn't create account" };
    return { success: 'Account updated', failure: "Couldn't update account" };
  }
  if (path.startsWith('/categories')) return { success: 'Category added', failure: "Couldn't add category" };
  if (path.startsWith('/settings/reserve')) return { success: 'Reserve updated', failure: "Couldn't update reserve" };
  if (path.startsWith('/budgets')) {
    if (path.endsWith('/copy')) return { success: 'Budgets copied', failure: "Couldn't copy budgets" };
    if (m === 'DELETE') return { success: 'Budget removed', failure: "Couldn't remove budget" };
    return { success: 'Budget saved', failure: "Couldn't save budget" };
  }
  if (path.startsWith('/recurring')) {
    if (path.endsWith('/record')) return { success: 'Recorded', failure: "Couldn't record this item" };
    if (path.endsWith('/skip')) return { success: 'Skipped this time', failure: "Couldn't skip this item" };
    if (m === 'POST') return { success: 'Recurring item added', failure: "Couldn't add recurring item" };
    return { success: 'Recurring item updated', failure: "Couldn't update recurring item" };
  }
  if (path.startsWith('/suggestions')) {
    if (path.endsWith('/notifications')) return { success: 'Alerts checked', failure: "Couldn't send alerts" };
    if (path.endsWith('/confirm')) return { success: 'Recorded', failure: "Couldn't record this" };
    if (path.endsWith('/reject')) return { success: 'Dismissed', failure: "Couldn't dismiss this" };
    if (path.endsWith('/receipt')) return { success: 'Receipt scanned', failure: "Couldn't read the receipt" };
    return { success: 'Suggestion updated', failure: "Couldn't update suggestion" };
  }
  if (path.startsWith('/automation/merge-transfer')) return { success: 'Merged into one transfer', failure: "Couldn't merge entries" };
  if (path.startsWith('/assistant/messages')) return { success: 'Answer ready', failure: "The assistant couldn't answer" };
  if (path.startsWith('/imports')) {
    if (path.endsWith('/rows')) return { success: 'Row updated', failure: "Couldn't update row" };
    if (path.endsWith('/confirm')) return { success: 'Import saved', failure: "Couldn't save import" };
    if (path.endsWith('/undo')) return { success: 'Import undone', failure: "Couldn't undo import" };
    if (path.endsWith('/mapping')) return { success: 'Columns updated', failure: "Couldn't read the file" };
    if (m === 'DELETE') return { success: 'Upload discarded', failure: "Couldn't discard upload" };
    return { success: 'Statement uploaded', failure: "Couldn't upload the statement" };
  }
  if (path.startsWith('/reconciliations')) return { success: 'Checked against statement', failure: "Couldn't compare" };
  if (path.startsWith('/committees')) {
    if (path.endsWith('/installments')) return { success: 'Installment recorded', failure: "Couldn't record installment" };
    if (path.endsWith('/payout')) return { success: 'Payout recorded', failure: "Couldn't record payout" };
    return { success: 'Committee created', failure: "Couldn't create committee" };
  }
  if (path.startsWith('/investments')) {
    if (path.endsWith('/valuations')) return { success: 'Value updated', failure: "Couldn't update value" };
    if (path.endsWith('/contribute')) return { success: 'Money added', failure: "Couldn't add money" };
    if (path.endsWith('/redeem')) return { success: 'Withdrawal recorded', failure: "Couldn't record withdrawal" };
    if (path.endsWith('/income')) return { success: 'Profit recorded', failure: "Couldn't record profit" };
    return { success: 'Investment created', failure: "Couldn't create investment" };
  }
  if (path.startsWith('/people')) {
    if (path.endsWith('/actions')) return { success: 'Recorded', failure: "Couldn't record this" };
    if (m === 'POST') return { success: 'Person added', failure: "Couldn't add person" };
    return { success: 'Dates saved', failure: "Couldn't save dates" };
  }
  return { success: m === 'POST' ? 'Saved' : m === 'DELETE' ? 'Deleted' : 'Updated', failure: "That didn't work" };
}

/**
 * Every request passes through here: successes of changes and every failure show a toast.
 * Reads stay quiet because their loading and error states already sit on the screen.
 */
export async function api<T>(method: string, path: string, options: ApiOptions & { silent?: boolean } = {}): Promise<T> {
  const { silent, ...rest } = options;
  try {
    const result = await rawApi<T>(method, path, rest);
    if (!silent && method.toUpperCase() !== 'GET') toast.success(actionText(method, path).success);
    return result;
  } catch (e) {
    if (!silent) {
      const { failure } = actionText(method, path);
      if (e instanceof SessionError) toast.error('Session ended', e.message);
      else if (e instanceof RetryableError) toast.error("Can't reach the server", e.message);
      else toast.error(failure, (e as Error).message);
    }
    throw e;
  }
}

export const usePending = create<{ items: Pending[] }>(() => ({ items: [] }));

/** Keys already reported, so one refused entry does not toast on every refresh. */
const reportedQueueErrors = new Set<string>();

export const queue = createQueue(
  {
    load: async () => (await secureJson.get<Pending[]>('queue')) ?? [],
    save: (items) => secureJson.set('queue', items),
  },
  async (payload, key) => {
    await rawApi('POST', '/transactions', { body: payload, key });
    toast.success('Entry saved');
    void queryClient.invalidateQueries();
  },
  (items) => {
    usePending.setState({ items });
    for (const item of items) {
      if (item.error && !reportedQueueErrors.has(item.key)) {
        reportedQueueErrors.add(item.key);
        toast.error('A waiting entry was refused', item.error);
      } else if (!item.error) {
        reportedQueueErrors.delete(item.key);
      }
    }
  },
);

export async function signIn(baseUrl: string, email: string, password: string) {
  await useSession.getState().update({ baseUrl, email, deviceToken: null });
  const tokens = await api<Tokens>('POST', '/auth/login', { body: { email, password }, auth: false });
  queryClient.clear();
  await useSession.getState().update({ tokens: { accessToken: tokens.accessToken, refreshToken: tokens.refreshToken } });
  useSession.getState().setLocked(false);
  if (await ensureDeviceToken()) await pushNativeCapture();
  else clearNativeCapture();
}

export async function signOut() {
  // Best effort: the phone forgets the tokens even if the server cannot be reached.
  await rawApi('POST', '/auth/logout').catch(() => {});
  queryClient.clear();
  clearNativeCapture();
  await secureJson.remove('refs');
  // No reminders for a signed-out app.
  await Notifications.cancelAllScheduledNotificationsAsync().catch(() => {});
  await useSession.getState().update({ tokens: null, deviceToken: null, lastUsed: {} });
  toast.success('Signed out');
}
