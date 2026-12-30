import * as Crypto from 'expo-crypto';
import { useRef, useState } from 'react';
import { Alert } from 'react-native';
import type { FieldSpec, Values } from '../features/action';
import { categories, moneyAccounts } from '../features/options';
import { api, queryClient } from '../lib/client';
import { dayLabel, today } from '../lib/dates';
import { useGet, useRefs } from '../lib/queries';
import type { Recurring } from '../lib/types';
import { ActionForm } from '../ui/action-form';
import { Body, Button, Card, Field, Money, Row, Screen, Status, Title } from '../ui/components';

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
    } catch (e) {
      Alert.alert('Not done', (e as Error).message);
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
        label={item.isSalary ? `${item.name} · salary` : item.name}
        detail={!item.active ? 'Paused' : `${item.overdue ? 'Overdue since' : 'Next'} ${dayLabel(item.nextDueOn)}`}
        right={<Money value={item.amount} tone={item.type === 'INCOME' ? 'good' : undefined} />}
      />
      {item.active && (
        <>
          <Field label="Actual amount (Rs)" keyboardType="decimal-pad" value={amount} onChangeText={setAmount} />
          <Button title={item.type === 'INCOME' ? 'Received today' : 'Paid today'} busy={busy} onPress={record} />
          <Button title="Skip this one" kind="secondary" busy={busy} onPress={() => void act(() => api('POST', `/recurring/${item.id}/skip`, { body: { dueOn: item.nextDueOn } }))} />
        </>
      )}
      <Button title={item.active ? 'Pause' : 'Resume'} kind="secondary" busy={busy} onPress={() => void act(() => api('PATCH', `/recurring/${item.id}`, { body: { active: !item.active } }))} />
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
      <Body muted>Nothing is posted until you confirm it here.</Body>
      <Status loading={list.isLoading} error={list.error} onRetry={() => void list.refetch()} />
      {list.data?.map((r) => <Item key={`${r.id}-${r.nextDueOn}`} item={r} />)}
      {list.data && !list.data.length && <Title>No recurring items yet</Title>}
      <ActionForm
        title="Add a bill, salary or transfer"
        button="Add"
        fields={fields}
        initial={{ type: 'EXPENSE', frequency: 'MONTHLY', startOn: today() }}
        submit={(body) => api('POST', '/recurring', { body })}
      />
    </Screen>
  );
}
