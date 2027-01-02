import MoneyCapture from '../../modules/money-capture';
import { secureJson, useSession } from './session';

/** Pushes the server address, device token and account choices to the native listener. */
export async function pushNativeCapture(): Promise<void> {
  if (!MoneyCapture || typeof MoneyCapture.configure !== 'function') return;
  try {
    const { baseUrl, deviceToken, tokens } = useSession.getState();
    if (!tokens || !deviceToken || !baseUrl) {
      MoneyCapture.clearSession?.();
      return;
    }
    const accounts = (await secureJson.get<Record<string, string>>('captureAccounts')) ?? {};
    // The native side stores the upload settings only for HTTPS; otherwise it queues for the open app.
    MoneyCapture.configure(baseUrl, deviceToken, accounts);
    MoneyCapture.syncNow?.();
  } catch {
    // The JS fallback still sends anything waiting when the app is open.
  }
}

/** Stops background capture and forgets its token and waiting items. */
export function clearNativeCapture(): void {
  MoneyCapture?.clearSession?.();
}
