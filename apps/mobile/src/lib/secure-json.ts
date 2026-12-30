/**
 * JSON in the Android Keystore-backed secure store, split into small chunks.
 * A new generation is written first and then pointed to, so a crash never leaves half a value.
 */
export interface KeyValueStore {
  getItemAsync(key: string): Promise<string | null>;
  setItemAsync(key: string, value: string): Promise<void>;
  deleteItemAsync(key: string): Promise<void>;
}

const CHUNK = 600;
interface Meta { gen: number; parts: number }

export function createSecureJson(store: KeyValueStore) {
  const meta = async (key: string): Promise<Meta | null> => {
    const raw = await store.getItemAsync(`${key}.meta`);
    return raw ? (JSON.parse(raw) as Meta) : null;
  };
  const drop = async (key: string, m: Meta) => {
    for (let i = 0; i < m.parts; i++) await store.deleteItemAsync(`${key}.${m.gen}.${i}`);
  };

  return {
    async get<T>(key: string): Promise<T | null> {
      const m = await meta(key);
      if (!m) return null;
      let text = '';
      for (let i = 0; i < m.parts; i++) {
        const part = await store.getItemAsync(`${key}.${m.gen}.${i}`);
        if (part === null) return null;
        text += part;
      }
      return JSON.parse(text) as T;
    },
    async set(key: string, value: unknown): Promise<void> {
      const old = await meta(key);
      const text = JSON.stringify(value);
      const next: Meta = { gen: (old?.gen ?? 0) + 1, parts: Math.ceil(text.length / CHUNK) };
      for (let i = 0; i < next.parts; i++) {
        await store.setItemAsync(`${key}.${next.gen}.${i}`, text.slice(i * CHUNK, (i + 1) * CHUNK));
      }
      await store.setItemAsync(`${key}.meta`, JSON.stringify(next));
      if (old) await drop(key, old);
    },
    async remove(key: string): Promise<void> {
      const old = await meta(key);
      if (!old) return;
      await store.deleteItemAsync(`${key}.meta`);
      await drop(key, old);
    },
  };
}
