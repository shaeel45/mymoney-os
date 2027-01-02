import * as Crypto from 'expo-crypto';
import { useRef, useState } from 'react';
import type { FieldSpec, Values } from '../features/action';
import { categories, moneyAccounts } from '../features/options';
import { api, queryClient } from '../lib/client';
import { dayLabel, today } from '../lib/dates';
import { useGet, useRefs } from '../lib/queries';
import type { Recurring } from '../lib/types';
import { ActionForm } from '../ui/action-form';
import {
  Body,
  Button,
  Caption,
  Card,
  EmptyState,
  Field,
  IconBadge,
  Money,
  Pill,
  Row,
  Screen,
  SectionHeader,
  Status,
} from '../ui/components';
import { space } from '../ui/theme';

function Item({ item }: { item: Recurring }) {
  const [amount, setAmount] = useState(item.amount);
  const [busy, setBusy] = useState(false);
  const attempt = useRef<{ signature: string; key: string } | null>(null);
  const signature = `${item.nextDueOn}|${amount}`;

  async function act(work: () => Promise<unknown>) {
    setBusy(true);
    try {
      await work();
      await queryClient.invalidateQueries();
    } catch {
      // The API client already showed the reason in a toast.
    } finally {
      setBusy(false);
    }
  }

  const record = () => {
    if (attempt.current?.signature !== signature) attempt.current = { signature, key: Crypto.randomUUID() };
    const key = attempt.current.key;
    void act(() => api('POST', `/recurring/${item.id}/record`, { body: { dueOn: item.nextDueOn, amount: amount.replace(/[,\s]/g, '') }, key }));
  };

  return (
    <Card>
      <Row
        leading={
          <IconBadge
            name={item.isSalary ? 'cash-outline' : item.type === 'INCOME' ? 'arrow-down-outline' : item.type === 'TRANSFER' ? 'swap-horizontal-outline' : 'repeat-outline'}
            tone={!item.active ? 'neutral' : item.overdue ? 'warn' : item.isSalary ? 'accent' : 'info'}
            size={38}
          />
        }
        label={item.isSalary ? `${item.name} · salary` : item.name}
        detail={!item.active ? 'Paused' : `${item.overdue ? 'Overdue since' : 'Next'} ${dayLabel(item.nextDueOn)} · ${item.frequency === 'WEEKLY' ? 'Weekly' : 'Monthly'}`}
        right={
          <Money
            value={item.amount}
            tone={item.type === 'INCOME' ? 'good' : item.overdue ? 'bad' : undefined}
          />
        }
      />
      {item.active && (
        <>
          {item.overdue && <Pill label="Overdue" tone="warning" icon="alert-circle-outline" />}
          <Field label="Actual amount (Rs)" keyboardType="decimal-pad" value={amount} onChangeText={setAmount} />
          <Button title={item.type === 'INCOME' ? 'Received today' : 'Paid today'} icon="checkmark-circle-outline" busy={busy} onPress={record} />
          <Button title="Skip this one" kind="secondary" icon="play-skip-forward-outline" busy={busy} onPress={() => void act(() => api('POST', `/recurring/${item.id}/skip`, { body: { dueOn: item.nextDueOn } }))} />
        </>
      )}
      <Button
        title={item.active ? 'Pause' : 'Resume'}
        kind="secondary"
        icon={item.active ? 'pause-outline' : 'play-outline'}
        busy={busy}
        onPress={() => void act(() => api('PATCH', `/recurring/${item.id}`, { body: { active: !item.active } }))}
      />
    </Card>
  );
}

export default function RecurringScreen() {
  const list = useGet<Recurring[]>('/recurring');
  const refs = useRefs();
  const fields = (v: Values): FieldSpec[] => [
    { name: 'name', label: 'Name', kind: 'text' },
    { name: 'type', label: 'Type', kind: 'choice', options: [{ value: 'EXPENSE', label: 'Bill' }, { value: 'INCOME', label: 'Income' }, { value: 'TRANSFER', label: 'Transfer' }] },
    { name: 'amount', label: 'Amount (Rs)', kind: 'money' },
    { name: 'accountId', label: v.type === 'INCOME' ? 'Into' : 'From', kind: 'choice', options: moneyAccounts(refs) },
    v.type === 'TRANSFER'
      ? { name: 'toAccountId', label: 'To', kind: 'choice', options: moneyAccounts(refs) }
      : { name: 'categoryId', label: 'Category', kind: 'choice', options: categories(refs, v.type === 'INCOME' ? 'INCOME' : 'EXPENSE') },
    ...(v.type === 'INCOME' ? [{ name: 'isSalary', label: 'This is my salary', kind: 'switch' } as const] : []),
    { name: 'frequency', label: 'Repeats', kind: 'choice', options: [{ value: 'MONTHLY', label: 'Monthly' }, { value: 'WEEKLY', label: 'Weekly' }] },
    { name: 'startOn', label: 'First due date', kind: 'date' },
  ];

  return (
    <Screen onRefresh={() => void list.refetch()} refreshing={list.isRefetching}>
      <Caption>Nothing is posted until you confirm it here.</Caption>
      <Status loading={list.isLoading} error={list.error} onRetry={() => void list.refetch()} />
      {Boolean(list.data?.length) && (
        <SectionHeader title="Upcoming and paused" detail={`${list.data!.length} ${list.data!.length === 1 ? 'item' : 'items'}`} />
      )}
      {list.data?.map((r) => <Item key={`${r.id}-${r.nextDueOn}`} item={r} />)}
      {list.data && !list.data.length && (
        <EmptyState
          icon="repeat-outline"
          title="No recurring items yet"
          message="Add rent, salary, bills or transfers once and confirm each due date when it arrives."
        />
      )}
      <SectionHeader title="Add new" />
      <ActionForm
        title="Add a bill, salary or transfer"
        button="Add recurring item"
        fields={fields}
        initial={{ type: 'EXPENSE', frequency: 'MONTHLY', startOn: today() }}
        submit={(body) => api('POST', '/recurring', { body })}
      />
      <Body muted style={{ paddingBottom: space.s }}>Recurring items are suggestions for due days; they never post by themselves.</Body>
    </Screen>
  );
}
