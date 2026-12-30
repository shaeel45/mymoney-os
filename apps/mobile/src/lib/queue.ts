import type { CreateTransaction } from '@mymoney/contracts';
import { ApiError } from './api';

/** Entries waiting for the server. Each keeps one idempotency key, so resending never posts twice. */
export interface Pending {
  key: string;
  payload: CreateTransaction;
  label: string;
  createdAt: string;
  error?: string;
}

export interface QueueStorage {
  load(): Promise<Pending[]>;
  save(items: Pending[]): Promise<void>;
}

export function createQueue(
  storage: QueueStorage,
  send: (payload: CreateTransaction, key: string) => Promise<unknown>,
  onChange: (items: Pending[]) => void = () => {},
) {
  let tail: Promise<unknown> = Promise.resolve();
  let flushing: Promise<void> | null = null;

  // All read-modify-write steps run one after another.
  function change(edit: (items: Pending[]) => Pending[]): Promise<void> {
    const next = tail.then(async () => {
      const items = edit(await storage.load());
      await storage.save(items);
      onChange(items);
    });
    tail = next.catch(() => {});
    return next;
  }

  async function run() {
    for (const item of await storage.load()) {
      if (item.error) continue;
      try {
        await send(item.payload, item.key);
      } catch (e) {
        if (e instanceof ApiError) {
          await change((all) => all.map((p) => (p.key === item.key ? { ...p, error: e.message } : p)));
          continue;
        }
        return; // Offline or signed out: keep everything and try later.
      }
      await change((all) => all.filter((p) => p.key !== item.key));
    }
  }

  return {
    refresh: () => change((items) => items),
    remove: (key: string) => change((all) => all.filter((p) => p.key !== key)),
    retry: (key: string) => change((all) => all.map((p) => (p.key === key ? { ...p, error: undefined } : p))),
    flush(): Promise<void> {
      flushing ??= run().finally(() => { flushing = null; });
      return flushing;
    },
    /** Sends now if possible. A refusal is thrown to the form; anything else is kept on the phone. */
    async submit(payload: CreateTransaction, key: string, label: string): Promise<'posted' | 'queued'> {
      try {
        await send(payload, key);
        return 'posted';
      } catch (e) {
        if (e instanceof ApiError) throw e;
        await change((all) => [...all, { key, payload, label, createdAt: new Date().toISOString() }]);
        return 'queued';
      }
    },
  };
}
