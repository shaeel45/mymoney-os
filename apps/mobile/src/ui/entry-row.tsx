import { router } from 'expo-router';
import { dayLabel } from '../lib/dates';
import { describeEntry } from '../lib/entry-view';
import type { Entry } from '../lib/types';
import { Money, Row } from './components';

export function EntryRow({ entry }: { entry: Entry }) {
  const view = describeEntry(entry);
  const state = entry.reversedById ? ' · reversed' : '';
  return (
    <Row
      label={entry.description}
      detail={`${dayLabel(entry.occurredOn)} · ${view.route}${state}`}
      right={<Money value={view.amount} tone={view.direction === 'in' ? 'good' : view.direction === 'out' ? 'bad' : undefined} />}
      onPress={() => router.push({ pathname: '/transaction/[id]', params: { id: entry.id } })}
    />
  );
}
