export type Frequency = 'MONTHLY' | 'WEEKLY';

/** The nth due date (from 0). A monthly date past the end of a shorter month falls on its last day. */
export function dueDate(startOn: string, frequency: Frequency, index: number): string {
  const [y, m, d] = startOn.split('-').map(Number);
  if (frequency === 'WEEKLY') return new Date(Date.UTC(y, m - 1, d + 7 * index)).toISOString().slice(0, 10);
  const lastDay = new Date(Date.UTC(y, m + index, 0)).getUTCDate();
  return new Date(Date.UTC(y, m - 1 + index, Math.min(d, lastDay))).toISOString().slice(0, 10);
}

/** Due dates not yet settled, up to and including `until`. */
export function unsettled(startOn: string, frequency: Frequency, settled: Set<string>, until: string): string[] {
  const out: string[] = [];
  for (let i = 0; i < 1200; i++) {
    const day = dueDate(startOn, frequency, i);
    if (day > until) break;
    if (!settled.has(day)) out.push(day);
  }
  return out;
}

export function nextUnsettled(startOn: string, frequency: Frequency, settled: Set<string>): string {
  for (let i = 0; ; i++) {
    const day = dueDate(startOn, frequency, i);
    if (!settled.has(day)) return day;
  }
}

export function addDays(day: string, days: number): string {
  return new Date(Date.parse(`${day}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
}
