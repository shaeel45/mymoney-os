export interface Due { label: string; dueOn: string }
export interface Reminder { title: string; body: string; date: Date }

/** 9 in the morning in Pakistan on the due day. */
const at = (day: string) => new Date(`${day}T04:00:00Z`);

/**
 * Reminders for the next 60 days. They name the item but never an amount,
 * because they can be read on a locked screen.
 */
export function computeReminders(due: Due[], now = new Date()): Reminder[] {
  const limit = now.getTime() + 60 * 86_400_000;
  return due
    .map((d) => ({ title: 'Due today', body: d.label, date: at(d.dueOn) }))
    .filter((r) => r.date.getTime() > now.getTime() && r.date.getTime() <= limit)
    .sort((a, b) => a.date.getTime() - b.date.getTime())
    .slice(0, 40);
}
