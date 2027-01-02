import type { CapturedMessage } from '../../modules/money-capture';

/** Shapes captured notifications into requests, in groups the server accepts. */
export function toBatches(messages: CapturedMessage[], accounts: Record<string, string>) {
  const items = messages.map((m) => ({
    id: m.id,
    body: {
      app: m.app,
      title: m.title.slice(0, 200),
      text: m.text.slice(0, 1000),
      postedAt: m.postedAt,
      ...(accounts[m.app] && { accountId: accounts[m.app] }),
    },
  }));
  return Array.from({ length: Math.ceil(items.length / 50) }, (_, i) => items.slice(i * 50, (i + 1) * 50));
}
