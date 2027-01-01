import * as Notifications from 'expo-notifications';
import { computeReminders, type Due } from '../features/reminders';
import type { Committee, Person, Recurring } from './types';
import { api } from './client';
import { secureJson, useSession } from './session';

async function dueItems(): Promise<Due[]> {
  const [recurring, committees, people] = await Promise.all([
    api<Recurring[]>('GET', '/recurring'),
    api<Committee[]>('GET', '/committees'),
    api<Person[]>('GET', '/people'),
  ]);
  return [
    ...recurring.filter((r) => r.active).map((r) => ({ label: r.name, dueOn: r.nextDueOn })),
    ...committees.flatMap((c) => c.schedule.filter((s) => !s.paid).map((s) => ({ label: `${c.name} installment`, dueOn: s.dueOn }))),
    ...people.filter((p) => p.borrowedDueOn && p.youOwe !== '0.00').map((p) => ({ label: `Repay ${p.name}`, dueOn: p.borrowedDueOn! })),
    ...people.filter((p) => p.lentDueOn && p.owesYou !== '0.00').map((p) => ({ label: `${p.name} should repay you`, dueOn: p.lentDueOn! })),
  ];
}

/** Replaces all scheduled reminders with what is due now. Returns how many are scheduled. */
export async function scheduleReminders(): Promise<number> {
  const enabled = (await secureJson.get<boolean>('reminders')) ?? false;
  await Notifications.cancelAllScheduledNotificationsAsync();
  if (!enabled || !useSession.getState().tokens) return 0;
  const reminders = computeReminders(await dueItems());
  for (const r of reminders) {
    await Notifications.scheduleNotificationAsync({
      content: { title: r.title, body: r.body },
      trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: r.date, channelId: 'due' },
    });
  }
  return reminders.length;
}

export async function setReminders(on: boolean): Promise<boolean> {
  if (on) {
    // Android needs a channel before it will ask for permission.
    await Notifications.setNotificationChannelAsync('due', { name: 'Payments due', importance: Notifications.AndroidImportance.DEFAULT });
    const { granted } = await Notifications.requestPermissionsAsync();
    if (!granted) return false;
  }
  await secureJson.set('reminders', on);
  await scheduleReminders();
  return on;
}
