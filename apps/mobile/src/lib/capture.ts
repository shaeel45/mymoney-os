import MoneyCapture from '../../modules/money-capture';
import { toBatches } from '../features/capture';
import { api, ensureDeviceToken, queryClient } from './client';
import { pushNativeCapture } from './capture-config';
import { secureJson, useSession } from './session';

let running: Promise<void> | null = null;

/**
 * Gives the native listener its token and account map so new alerts post straight to the API.
 * Older builds without native upload fall back to sending waiting alerts through the app.
 */
export function syncCaptured(): Promise<void> {
  running ??= (async () => {
    if (!MoneyCapture || !useSession.getState().tokens) return;
    const accounts = (await secureJson.get<Record<string, string>>('captureAccounts')) ?? {};
    const deviceToken = await ensureDeviceToken();
    const { baseUrl } = useSession.getState();
    if (typeof MoneyCapture.configure === 'function' && deviceToken) {
      await pushNativeCapture();
      if (baseUrl.startsWith('https://')) {
        await queryClient.invalidateQueries();
        return;
      }
    }
    const messages = MoneyCapture.getCaptured();
    if (!messages.length) return;
    for (const batch of toBatches(messages, accounts)) {
      await api('POST', '/suggestions/notifications', { body: { items: batch.map((b) => b.body) } });
      MoneyCapture.removeCaptured(batch.map((b) => b.id));
    }
    await queryClient.invalidateQueries();
  })()
    .catch(() => {}) // Offline: they stay on the phone for next time.
    .finally(() => { running = null; });
  return running;
}
