import MoneyCapture from '../../modules/money-capture';
import { toBatches } from '../features/capture';
import { api, queryClient } from './client';
import { secureJson, useSession } from './session';

let running: Promise<void> | null = null;

/** Sends waiting notifications to your server, and removes each group only after it was accepted. */
export function syncCaptured(): Promise<void> {
  running ??= (async () => {
    if (!MoneyCapture || !useSession.getState().tokens) return;
    const messages = MoneyCapture.getCaptured();
    if (!messages.length) return;
    const accounts = (await secureJson.get<Record<string, string>>('captureAccounts')) ?? {};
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
