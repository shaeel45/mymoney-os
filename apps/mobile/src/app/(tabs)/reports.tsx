import { router } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { currentMonth, monthLabel, shiftMonth } from '../../lib/dates';
import { toPaisa } from '../../lib/money';
import { useGet, useMonthReport, useNetWorth } from '../../lib/queries';
import type { Insights } from '../../lib/types';
import { Body, Button, Card, Money, Row, Screen, Status, Title } from '../../ui/components';
import { colors } from '../../ui/theme';

/** Bar widths only. Every displayed amount comes straight from the server. */
const width = (value: string, largest: number) =>
  `${largest ? Math.min(100, (Math.abs(Number(toPaisa(value))) / largest) * 100) : 0}%` as const;
const largestOf = (values: string[]) => Math.max(0, ...values.map((v) => Math.abs(Number(toPaisa(v)))));
const Bar = ({ size, color = colors.accent }: { size: `${number}%`; color?: string }) => (
  <View style={{ height: 6, borderRadius: 3, backgroundColor: color, width: size }} />
);
const nonZero = (value: string) => toPaisa(value) !== BigInt(0);

export default function Reports() {
  const [month, setMonth] = useState(currentMonth());
  const report = useMonthReport(month);
  const history = useNetWorth(12);
  const insights = useGet<Insights>(`/reports/insights?month=${month}`);
  const data = report.data;
  const spent = data?.categories.filter((c) => c.type === 'EXPENSE') ?? [];
  const points = history.data?.points ?? [];

  return (
    <Screen
      onRefresh={() => { void report.refetch(); void history.refetch(); }}
      refreshing={report.isRefetching || history.isRefetching}
    >
      <View style={{ flexDirection: 'row', gap: 12, alignItems: 'center', justifyContent: 'space-between' }}>
        <Button title="‹" kind="secondary" onPress={() => setMonth(shiftMonth(month, -1))} />
        <Title>{monthLabel(month)}</Title>
        <Button title="›" kind="secondary" disabled={month >= currentMonth()} onPress={() => setMonth(shiftMonth(month, 1))} />
      </View>
      <Status loading={report.isLoading} error={report.error} onRetry={() => void report.refetch()} />
      {insights.data && (
        <Card>
          <Title>In words</Title>
          {insights.data.items.map((i) => <Body key={i.text}>{i.text}</Body>)}
        </Card>
      )}
      {data && (
        <>
          <Card>
            <Row label="Income" right={<Money value={data.income} tone="good" />} />
            <Row label="Expenses" right={<Money value={data.expenses} tone="bad" />} />
            <Row label="Savings" right={<Money value={data.savings} />} />
          </Card>
          <Card>
            <Title>Net worth</Title>
            <Row label="Start of month" right={<Money value={data.openingNetWorth} />} />
            <Row label="Savings" right={<Money value={data.savings} />} />
            {nonZero(data.openingBalances) && <Row label="Opening balances" right={<Money value={data.openingBalances} />} />}
            {nonZero(data.adjustments) && <Row label="Adjustments" right={<Money value={data.adjustments} />} />}
            <Row label="End of month" right={<Money value={data.closingNetWorth} size={20} />} />
          </Card>
          <Card>
            <Title>Spending by category</Title>
            {spent.map((c) => (
              <View key={c.id}>
                <Row label={c.name} right={<Money value={c.amount} />} />
                <Bar size={width(c.amount, largestOf(spent.map((s) => s.amount)))} />
              </View>
            ))}
            {!spent.length && <Body muted>No spending recorded this month.</Body>}
          </Card>
          {data.accounts.map((a) => (
            <Card key={a.id}>
              <Title>{a.type === 'LIABILITY' ? `${a.name} (you owe)` : a.name}</Title>
              <Row label="Start" right={<Money value={a.opening} />} />
              <Row label={a.type === 'LIABILITY' ? 'Added' : 'Money in'} right={<Money value={a.moneyIn} />} />
              <Row label={a.type === 'LIABILITY' ? 'Repaid' : 'Money out'} right={<Money value={a.moneyOut} />} />
              <Row label="End" right={<Money value={a.closing} />} />
            </Card>
          ))}
        </>
      )}
      <Card>
        <Title>Net worth, last 12 months</Title>
        <Status loading={history.isLoading} error={history.error} onRetry={() => void history.refetch()} />
        {points.map((p) => (
          <View key={p.month}>
            <Row label={monthLabel(p.month)} right={<Money value={p.netWorth} />} />
            <Bar size={width(p.netWorth, largestOf(points.map((x) => x.netWorth)))} color={p.netWorth.startsWith('-') ? colors.danger : colors.accent} />
          </View>
        ))}
        <Body muted>Investments are counted at the amount put in until valuations are added.</Body>
      </Card>
      <Button title="Check my books" kind="secondary" onPress={() => router.push('/check')} />
    </Screen>
  );
}
