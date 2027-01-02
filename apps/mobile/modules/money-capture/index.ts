import { requireOptionalNativeModule } from 'expo';

export interface CapturedMessage { id: string; app: string; title: string; text: string; postedAt: string }

interface MoneyCapture {
  isAccessGranted(): boolean;
  openAccessSettings(): void;
  getSeenApps(): { app: string; label: string }[];
  getAllowedApps(): string[];
  setAllowedApps(apps: string[]): void;
  getCaptured(): CapturedMessage[];
  removeCaptured(ids: string[]): void;
  configure(baseUrl: string, deviceToken: string, accounts: Record<string, string>): void;
  clearSession(): void;
  syncNow(): void;
  recognizeText(uri: string): Promise<string[]>;
}

/** Null where the native code is not built in, for example in Expo Go. */
export default requireOptionalNativeModule<MoneyCapture>('MoneyCapture');
