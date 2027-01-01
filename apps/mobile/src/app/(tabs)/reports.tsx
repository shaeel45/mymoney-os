import { router } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { currentMonth, monthLabel, shiftMonth } from '../../lib/dates';
import { toPaisa } from '../../lib/money';
import { useGet, useMonthReport, useNetWorth } from '../../lib/queries';
import type { Insights } from '../../lib/types';
import {
  Body,
  Button,
  Caption,
  Card,
  Divider,
  IconBadge,
  Money,
  MonthSwitcher,
  PageHeader,
  ProgressBar,
  Row,
  Screen,
  SectionHeader,
  Status,
} from '../../ui/components';
import { colors, radius, space } from '../../ui/theme';

/** Bar widths only. Every displayed amount comes straight from the server. */
const width = (value: string, largest: number) =>
  largest ? Math.min(100, (Math.abs(Number(toPaisa(value))) / largest) * 100) : 0;
const largestOf = (values: string[]) => Math.max(0, ...values.map((v) => Math.abs(Number(toPaisa(v)))));
const nonZero = (value: string) => toPaisa(value) !== BigInt(0);

function Stat({ label, value, tone }: { label: string; value: string; tone?: 'good' | 'bad' }) {
  return (
    <View style={styles.stat}>
      <Caption>{label}</Caption>
      <Money value={value} size={14} weight="700" tone={tone} />
    </View>
  );
}

export default function Reports() {
  const [month, setMonth] = useState(currentMonth());
  const report = useMonthReport(month);
  const history = useNetWorth(12);
  const insights = useGet<Insights>(`/reports/insights?month=${month}`);
  const data = report.data;
  const spent = data?.categories.filter((c) => c.type === 'EXPENSE') ?? [];
  const points = history.data?.points ?? [];
  const largestSpend = largestOf(spent.map((s) => s.amount));
  const largestPoint = largestOf(points.map((x) => x.netWorth));

  return (
    <Screen
      topInset
      onRefresh={() => { void report.refetch(); void history.refetch(); void insights.refetch(); }}
      refreshing={report.isRefetching || history.isRefetching || insights.isRefetching}
    >
      <PageHeader title="Reports" subtitle="Monthly review and net worth" />
      <MonthSwitcher
        label={monthLabel(month)}
        onPrev={() => setMonth(shiftMonth(month, -1))}
        onNext={() => setMonth(shiftMonth(month, 1))}
        nextDisabled={month >= currentMonth()}
      />
      <Status loading={report.isLoading} error={report.error} onRetry={() => void report.refetch()} />

      {insights.data && insights.data.items.length > 0 && (
        <Card>
          <SectionHeader title="In words" detail="Highlights from your records" />
          {insights.data.items.map((i) => (
            <View key={i.text} style={styles.insightRow}>
              <IconBadge name="sparkles-outline" tone="info" size={30} />
              <Body style={{ flex: 1 }}>{i.text}</Body>
            </View>
          ))}
        </Card>
      )}

      {data && (
        <>
          <Card tone="accent">
            <SectionHeader title={monthLabel(month)} detail="Cash flow" />
            <View style={styles.statRow}>
              <Stat label="Income" value={data.income} tone="good" />
              <Stat label="Expenses" value={data.expenses} tone="bad" />
              <Stat label="Savings" value={data.savings} tone={data.savings.startsWith('-') ? 'bad' : undefined} />
            </View>
            <Divider />
            <Caption>NET WORTH WALK</Caption>
            <Row label="Start of month" right={<Money value={data.openingNetWorth} />} />
            <Row label="Savings" right={<Money value={data.savings} />} />
            {nonZero(data.openingBalances) && <Row label="Opening balances" right={<Money value={data.openingBalances} />} />}
            {nonZero(data.adjustments) && <Row label="Adjustments" right={<Money value={data.adjustments} />} />}
            <Divider />
            <Row label="End of month" right={<Money value={data.closingNetWorth} size={20} weight="700" tone={data.closingNetWorth.startsWith('-') ? 'bad' : 'good'} />} />
          </Card>

          <Card>
            <SectionHeader title="Spending by category" detail="Share of this month's spending" />
            {spent.map((c) => (
              <View key={c.id} style={{ gap: 6 }}>
                <Row label={c.name} right={<Money value={c.amount} />} style={{ minHeight: 28 }} />
                <ProgressBar value={width(c.amount, largestSpend)} height={7} />
              </View>
            ))}
            {!spent.length && <Body muted>No spending recorded this month.</Body>}
          </Card>

          <SectionHeader title="Accounts this month" detail="Opening to closing movement" />
          {data.accounts.map((a) => (
            <Card key={a.id}>
              <SectionHeader
                title={a.type === 'LIABILITY' ? `${a.name} (you owe)` : a.name}
                detail={a.type === 'LIABILITY' ? 'Liability movement' : 'Account movement'}
              />
              <Row label="Start" right={<Money value={a.opening} />} />
              <Row label={a.type === 'LIABILITY' ? 'Added' : 'Money in'} right={<Money value={a.moneyIn} tone={a.type === 'LIABILITY' ? undefined : 'good'} />} />
              <Row label={a.type === 'LIABILITY' ? 'Repaid' : 'Money out'} right={<Money value={a.moneyOut} tone={a.type === 'LIABILITY' ? 'good' : 'bad'} />} />
              <Divider />
              <Row label="End" right={<Money value={a.closing} size={17} weight="700" />} />
            </Card>
          ))}
        </>
      )}

      <Card>
        <SectionHeader title="Net worth" detail="Last 12 months" />
        <Status loading={history.isLoading} error={history.error} onRetry={() => void history.refetch()} />
        {points.map((p) => (
          <View key={p.month} style={{ gap: 6 }}>
            <Row label={monthLabel(p.month)} right={<Money value={p.netWorth} />} style={{ minHeight: 26 }} />
            <ProgressBar value={width(p.netWorth, largestPoint)} tone={p.netWorth.startsWith('-') ? 'danger' : 'accent'} height={6} />
          </View>
        ))}
        <Body muted>Investments are counted at the amount put in until valuations are added.</Body>
      </Card>

      <Button title="Check my books" kind="secondary" icon="shield-checkmark-outline" onPress={() => router.push('/check')} />
    </Screen>
  );
}

const styles = StyleSheet.create({
  statRow: { flexDirection: 'row', gap: space.s },
  stat: { flex: 1, gap: 4, backgroundColor: colors.raised, borderRadius: radius.md, paddingHorizontal: space.m, paddingVertical: space.m, minWidth: 0 },
  insightRow: { flexDirection: 'row', gap: space.m, alignItems: 'flex-start' },
});
