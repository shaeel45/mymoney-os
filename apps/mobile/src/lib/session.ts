import * as SecureStore from 'expo-secure-store';
import { create } from 'zustand';
import type { Tokens } from './api';
import { createSecureJson } from './secure-json';

export const secureJson = createSecureJson(SecureStore);

interface Saved {
  baseUrl: string;
  email: string;
  tokens: Tokens | null;
  deviceToken: string | null;
  lockEnabled: boolean;
  lastUsed: { accountId?: string; expense?: string; income?: string };
}

interface Session extends Saved {
  ready: boolean;
  locked: boolean;
  load(): Promise<void>;
  update(patch: Partial<Saved>): Promise<void>;
  setLocked(locked: boolean): void;
}

const EMPTY: Saved = { baseUrl: '', email: '', tokens: null, deviceToken: null, lockEnabled: true, lastUsed: {} };

export const useSession = create<Session>((set, get) => ({
  ...EMPTY,
  ready: false,
  locked: false,
  async load() {
    const saved = await secureJson.get<Saved>('session').catch(() => null);
    set({ ...EMPTY, ...saved, ready: true, locked: Boolean(saved?.tokens && saved.lockEnabled) });
  },
  async update(patch) {
    set(patch);
    const { baseUrl, email, tokens, deviceToken, lockEnabled, lastUsed } = get();
    await secureJson.set('session', { baseUrl, email, tokens, deviceToken, lockEnabled, lastUsed });
  },
  setLocked: (locked) => set({ locked }),
}));
