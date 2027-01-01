import { router } from 'expo-router';
import { dayLabel } from '../lib/dates';
import { describeEntry } from '../lib/entry-view';
import type { Entry } from '../lib/types';
import { IconBadge, Money, Row, type IoniconName } from './components';

export function EntryRow({ entry }: { entry: Entry }) {
  const view = describeEntry(entry);
  const state = entry.reversedById ? ' · reversed' : '';
  const icon: IoniconName = view.direction === 'in' ? 'arrow-down' : view.direction === 'out' ? 'arrow-up' : 'swap-horizontal';
  const tone = view.direction === 'in' ? 'accent' : view.direction === 'out' ? 'danger' : 'info';
  const amountTone = entry.reversedById ? undefined : view.direction === 'in' ? 'good' : view.direction === 'out' ? 'bad' : undefined;
  return (
    <Row
      leading={<IconBadge name={icon} tone={view.direction === 'in' ? 'accent' : view.direction === 'out' ? 'danger' : 'info'} size={34} />}
      label={entry.description}
      detail={`${dayLabel(entry.occurredOn)} · ${view.route}${state}`}
      right={<Money value={view.amount} tone={amountTone} size={14.5} />}
      onPress={() => router.push({ pathname: '/transaction/[id]', params: { id: entry.id } })}
      style={{ opacity: entry.reversedById ? 0.55 : 1 }}
    />
  );
}
