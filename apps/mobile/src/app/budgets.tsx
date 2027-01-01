import { useState } from 'react';
import { Alert, StyleSheet, View } from 'react-native';
import { categories } from '../features/options';
import { api, queryClient } from '../lib/client';
import { currentMonth, monthLabel, shiftMonth } from '../lib/dates';
import { toPaisa } from '../lib/money';
import { useGet, useRefs } from '../lib/queries';
import type { BudgetMonth } from '../lib/types';
import { ActionForm } from '../ui/action-form';
import { Body, Caption, Card, EmptyState, IconBadge, Money, MonthSwitcher, ProgressBar, Row, Screen, SectionHeader, Status } from '../ui/components';
import { colors, radius, space } from '../ui/theme';

export default function Budgets() {
  const [month, setMonth] = useState(currentMonth());
  const budget = useGet<BudgetMonth>(`/budgets?month=${month}`);
  const refs = useRefs();
  const act = (work: Promise<unknown>) =>
    void work.then(() => queryClient.invalidateQueries()).catch(() => {});

  const remove = (categoryId: string, name: string) =>
    Alert.alert(`Remove the ${name} budget?`, 'Your transactions are not affected.', [
      { text: 'Keep', style: 'cancel' },
      { text: 'Remove', style: 'destructive', onPress: () => act(api('DELETE', `/budgets/${categoryId}/${month}`)) },
    ]);

  const limit = budget.data ? Number(toPaisa(budget.data.limit)) : 0;
  const spent = budget.data ? Number(toPaisa(budget.data.spent)) : 0;
  const overall = limit > 0 ? (spent / limit) * 100 : 0;
  const over = budget.data?.remaining.startsWith('-') ?? false;

  return (
    <Screen onRefresh={() => void budget.refetch()} refreshing={budget.isRefetching}>
      <MonthSwitcher
        label={monthLabel(month)}
        onPrev={() => setMonth(shiftMonth(month, -1))}
        onNext={() => setMonth(shiftMonth(month, 1))}
      />
      <Status loading={budget.isLoading} error={budget.error} onRetry={() => void budget.refetch()} />
      {budget.data && (
        <Card tone={over ? 'danger' : 'accent'}>
          <SectionHeader title="Monthly budget" detail={over ? 'You are over the plan' : 'Spending against your plan'} />
          <View style={styles.statRow}>
            <View style={styles.stat}>
              <Caption>Budgeted</Caption>
              <Money value={budget.data.limit} size={14} weight="700" />
            </View>
            <View style={styles.stat}>
              <Caption>Spent</Caption>
              <Money value={budget.data.spent} size={14} weight="700" />
            </View>
            <View style={styles.stat}>
              <Caption>Left</Caption>
              <Money value={budget.data.remaining} size={14} weight="700" tone={over ? 'bad' : 'good'} />
            </View>
          </View>
          <ProgressBar value={overall} tone={over ? 'danger' : 'accent'} height={9} />
        </Card>
      )}
      {budget.data?.items.map((i) => {
        const share = Math.max(0, Math.min(100, (Number(toPaisa(i.spent)) / Number(toPaisa(i.limit))) * 100));
        return (
          <Card key={i.categoryId}>
            <Row
              leading={<IconBadge name="pie-chart-outline" tone={i.over ? 'danger' : 'accent'} size={36} />}
              label={i.name}
              detail={i.over ? 'Over budget · tap to remove' : 'On track · tap to remove'}
              right={<Money value={i.remaining} tone={i.over ? 'bad' : 'good'} />}
              onPress={() => remove(i.categoryId, i.name)}
            />
            <ProgressBar value={share} tone={i.over ? 'danger' : 'accent'} height={7} />
            <Row label="Spent of limit" right={<Money value={i.spent} size={13} />} style={{ minHeight: 24 }} />
            <Row label="Limit" right={<Money value={i.limit} size={13} />} style={{ minHeight: 24 }} />
          </Card>
        );
      })}
      {budget.data && !budget.data.items.length && (
        <EmptyState
          icon="pie-chart-outline"
          title={`No budgets for ${monthLabel(month)}`}
          message="Set a limit per category below, or copy last month's plan."
          actionLabel="Copy last month’s budgets"
          onAction={() => act(api('POST', '/budgets/copy', { body: { month } }))}
        />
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

const styles = StyleSheet.create({
  statRow: { flexDirection: 'row', gap: space.s },
  stat: { flex: 1, gap: 4, backgroundColor: colors.raised, borderRadius: radius.md, paddingHorizontal: space.m, paddingVertical: space.m, minWidth: 0 },
});
