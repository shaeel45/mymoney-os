import { useState } from 'react';
import { Alert, View } from 'react-native';
import { categories } from '../features/options';
import { api, queryClient } from '../lib/client';
import { currentMonth, monthLabel, shiftMonth } from '../lib/dates';
import { toPaisa } from '../lib/money';
import { useGet, useRefs } from '../lib/queries';
import type { BudgetMonth } from '../lib/types';
import { ActionForm } from '../ui/action-form';
import { Body, Button, Card, Money, Row, Screen, Status, Title } from '../ui/components';
import { colors } from '../ui/theme';

export default function Budgets() {
  const [month, setMonth] = useState(currentMonth());
  const budget = useGet<BudgetMonth>(`/budgets?month=${month}`);
  const refs = useRefs();
  const act = (work: Promise<unknown>) =>
    void work.then(() => queryClient.invalidateQueries()).catch((e: Error) => Alert.alert('Not done', e.message));

  const remove = (categoryId: string, name: string) =>
    Alert.alert(`Remove the ${name} budget?`, 'Your transactions are not affected.', [
      { text: 'Keep', style: 'cancel' },
      { text: 'Remove', style: 'destructive', onPress: () => act(api('DELETE', `/budgets/${categoryId}/${month}`)) },
    ]);

  return (
    <Screen onRefresh={() => void budget.refetch()} refreshing={budget.isRefetching}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <Button title="‹" kind="secondary" onPress={() => setMonth(shiftMonth(month, -1))} />
        <Title>{monthLabel(month)}</Title>
        <Button title="›" kind="secondary" onPress={() => setMonth(shiftMonth(month, 1))} />
      </View>
      <Status loading={budget.isLoading} error={budget.error} onRetry={() => void budget.refetch()} />
      {budget.data && (
        <Card>
          <Row label="Budgeted" right={<Money value={budget.data.limit} />} />
          <Row label="Spent" right={<Money value={budget.data.spent} />} />
          <Row label="Left" right={<Money value={budget.data.remaining} tone={budget.data.remaining.startsWith('-') ? 'bad' : 'good'} />} />
        </Card>
      )}
      {budget.data?.items.map((i) => {
        const share = Math.max(0, Math.min(100, (Number(toPaisa(i.spent)) / Number(toPaisa(i.limit))) * 100));
        return (
          <Card key={i.categoryId}>
            <Row label={i.name} detail={i.over ? 'Over budget' : 'Tap to remove'} right={<Money value={i.remaining} tone={i.over ? 'bad' : undefined} />} onPress={() => remove(i.categoryId, i.name)} />
            <View style={{ height: 6, borderRadius: 3, backgroundColor: i.over ? colors.danger : colors.accent, width: `${share}%` }} />
            <Row label="Spent of limit" right={<Money value={i.spent} size={13} />} />
            <Row label="Limit" right={<Money value={i.limit} size={13} />} />
          </Card>
        );
      })}
      {budget.data && !budget.data.items.length && (
        <Button title="Copy last month’s budgets" kind="secondary" onPress={() => act(api('POST', '/budgets/copy', { body: { month } }))} />
      )}
      <ActionForm
        key={month}
        title="Set a budget"
        button="Save budget"
        fields={[
          { name: 'categoryId', label: 'Category', kind: 'choice', options: categories(refs, 'EXPENSE') },
          { name: 'limit', label: 'Monthly limit (Rs)', kind: 'money' },
        ]}
        submit={(body) => api('PUT', '/budgets', { body: { ...body, month } })}
      />
      <Body muted>Refunds and reversals are already taken off the spent figure.</Body>
    </Screen>
  );
}
