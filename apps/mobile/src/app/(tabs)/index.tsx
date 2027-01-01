import { router } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import { ActionForm } from '../../ui/action-form';
import {
  ActionTile,
  Banner,
  Body,
  Caption,
  Card,
  Divider,
  EmptyState,
  IconBadge,
  IconButton,
  Money,
  PageHeader,
  Pill,
  ProgressBar,
  Row,
  Screen,
  SectionHeader,
  Status,
} from '../../ui/components';
import { EntryRow } from '../../ui/entry-row';
import { colors, radius, space } from '../../ui/theme';
import type { Overview, Recurring, Suggestion } from '../../lib/types';
import { api, usePending } from '../../lib/client';
import { currentMonth, dayLabel, monthLabel, today } from '../../lib/dates';
import { sum, toPaisa } from '../../lib/money';
import { useAccounts, useEntries, useGet, useMonthReport, useSummary } from '../../lib/queries';

function Stat({ label, value, tone }: { label: string; value: string; tone?: 'good' | 'bad' }) {
  return (
    <View style={styles.stat}>
      <Caption>{label}</Caption>
      <Money value={value} size={14} weight="700" tone={tone} />
    </View>
  );
}

export default function Home() {
  const month = currentMonth();
  const summary = useSummary();
  const accounts = useAccounts();
  const report = useMonthReport(month);
  const entries = useEntries();
  const pending = usePending((s) => s.items);
  const overview = useGet<Overview>('/reports/overview');
  const recurring = useGet<Recurring[]>('/recurring');
  const queries = [summary, accounts, report, entries, overview, recurring];
  const overdue = recurring.data?.filter((r) => r.overdue).length ?? 0;
  const waiting = useGet<Suggestion[]>('/suggestions').data?.length ?? 0;
  const reload = () => queries.forEach((q) => void q.refetch());
  const error = queries.find((q) => q.error)?.error;

  const list = accounts.data?.filter((a) => !a.archived) ?? [];
  const receivable = sum(list.filter((a) => a.kind === 'RECEIVABLE').map((a) => a.balance));
  const recent = entries.data?.pages[0]?.items.slice(0, 5) ?? [];
  const liquid = list.filter((a) => a.isLiquid);
  const spending = [...(report.data?.categories.filter((c) => c.type === 'EXPENSE') ?? [])]
    .sort((a, b) => (toPaisa(b.amount) > toPaisa(a.amount) ? 1 : toPaisa(b.amount) < toPaisa(a.amount) ? -1 : 0))
    .slice(0, 4);
  const largestSpend = Math.max(0, ...spending.map((c) => Math.abs(Number(toPaisa(c.amount)))));
  const netWorth = overview.data?.netWorth ?? summary.data?.netWorth;

  return (
    <Screen topInset onRefresh={reload} refreshing={queries.some((q) => q.isRefetching)}>
      <PageHeader
        brand
        title="MyMoney"
        subtitle={`${monthLabel(month)} · ${dayLabel(today())}`}
        right={<IconButton name="settings-outline" label="Settings" onPress={() => router.push('/settings')} />}
      />

      {pending.length > 0 && (
        <Card tone="warn" style={{ paddingVertical: space.m }}>
          <Row
            leading={<IconBadge name="cloud-upload-outline" tone="warn" size={36} />}
            label={`${pending.length} ${pending.length === 1 ? 'entry' : 'entries'} waiting on this phone`}
            detail={pending.some((p) => p.error) ? 'Some were refused. Open to review.' : 'Not in your balances yet. Tap to manage.'}
            onPress={() => router.push('/settings')}
            chevron
            style={{ minHeight: 40 }}
          />
        </Card>
      )}

      <Status loading={queries.some((q) => q.isLoading)} error={error} onRetry={reload} />

      {overview.data && (
        <Card tone="accent" style={{ gap: space.m, backgroundColor: colors.surface, padding: space.xl }}>
          <View style={styles.heroTop}>
            <Body muted>Available to spend</Body>
            <Pill
              label={overview.data.availableToSpend.startsWith('-') ? 'Short this cycle' : 'Safe to spend'}
              tone={overview.data.availableToSpend.startsWith('-') ? 'negative' : 'positive'}
              icon={overview.data.availableToSpend.startsWith('-') ? 'alert-circle-outline' : 'shield-checkmark-outline'}
            />
          </View>
          <Money value={overview.data.availableToSpend} size={36} weight="700" tone={overview.data.availableToSpend.startsWith('-') ? 'bad' : 'good'} />
          <Caption>{`Until ${overview.data.untilSalary ? 'your salary on ' : ''}${dayLabel(overview.data.until)}`}</Caption>
          <Divider />
          <Row label="Liquid money" leading={<IconBadge name="water-outline" tone="info" size={30} />} right={<Money value={overview.data.liquid} />} />
          <Row label="Minus due before then" leading={<IconBadge name="calendar-outline" tone="warn" size={30} />} right={<Money value={overview.data.obligationsTotal} />} />
          <Row label="Minus your reserve" leading={<IconBadge name="lock-closed-outline" tone="neutral" size={30} />} right={<Money value={overview.data.reserve} />} />
          {overview.data.obligations.length > 0 && (
            <>
              <Divider />
              <Caption>COMING UP</Caption>
              {overview.data.obligations.slice(0, 6).map((o) => (
                <Row
                  key={`${o.label}-${o.dueOn}`}
                  label={o.label}
                  detail={dayLabel(o.dueOn)}
                  right={<Money value={o.amount} size={14} />}
                  style={{ minHeight: 40 }}
                />
              ))}
            </>
          )}
        </Card>
      )}

      <SectionHeader title="Shortcuts" />
      <View style={styles.tileRow}>
        <ActionTile
          icon="file-tray-full-outline"
          label={waiting ? `Review inbox · ${waiting}` : 'Review inbox'}
          detail="Receipts & alerts"
          tone={waiting ? 'accent' : 'neutral'}
          onPress={() => router.push('/inbox')}
        />
        <ActionTile icon="sparkles-outline" label="Assistant" detail="Ask about your money" onPress={() => router.push('/assistant')} />
      </View>
      <View style={styles.tileRow}>
        <ActionTile
          icon="repeat-outline"
          label="Bills & salary"
          detail={overdue ? `${overdue} overdue` : 'Recurring & due'}
          badge={overdue ? String(overdue) : undefined}
          tone={overdue ? 'warn' : 'neutral'}
          onPress={() => router.push('/recurring')}
        />
        <ActionTile icon="pie-chart-outline" label="Budgets" detail="Monthly limits" onPress={() => router.push('/budgets')} />
      </View>

      {summary.data && netWorth && (
        <Card>
          <View style={styles.heroTop}>
            <View style={{ gap: 2 }}>
              <Caption>NET WORTH</Caption>
              <Money value={netWorth} size={28} weight="700" tone={netWorth.startsWith('-') ? 'bad' : undefined} />
            </View>
            <IconBadge name="trending-up-outline" tone="accent" size={40} />
          </View>
          {overview.data && overview.data.unrealized !== '0.00' && (
            <Row label="Of which unrealized gain or loss" right={<Money value={overview.data.unrealized} />} />
          )}
          <Divider />
          <Row label="Owed to you" leading={<IconBadge name="arrow-down-circle-outline" tone="accent" size={30} />} right={<Money value={receivable} />} />
          <Row label="You owe" leading={<IconBadge name="arrow-up-circle-outline" tone="danger" size={30} />} right={<Money value={summary.data.totalLiabilities} tone="bad" />} />
        </Card>
      )}

      {report.data && (
        <Card>
          <SectionHeader title={monthLabel(month)} detail="Income, spending and savings" />
          <View style={styles.statRow}>
            <Stat label="Income" value={report.data.income} tone="good" />
            <Stat label="Expenses" value={report.data.expenses} tone="bad" />
            <Stat label="Savings" value={report.data.savings} tone={report.data.savings.startsWith('-') ? 'bad' : undefined} />
          </View>
          {spending.length > 0 && (
            <>
              <Divider />
              <Caption>TOP SPENDING</Caption>
              {spending.map((c) => (
                <View key={c.id} style={{ gap: 6 }}>
                  <Row label={c.name} right={<Money value={c.amount} size={14} />} style={{ minHeight: 28 }} />
                  <ProgressBar
                    value={largestSpend ? (Number(toPaisa(c.amount)) / largestSpend) * 100 : 0}
                    tone={c.name.toLowerCase().includes('fee') ? 'warn' : 'accent'}
                    height={6}
                  />
                </View>
              ))}
            </>
          )}
        </Card>
      )}

      {liquid.length > 0 && (
        <Card padded={false} style={{ paddingHorizontal: space.l, paddingVertical: space.s }}>
          <SectionHeader title="Liquid accounts" actionLabel="See all" onAction={() => router.push('/accounts')} />
          {liquid.map((a) => (
            <Row
              key={a.id}
              leading={<IconBadge name="wallet-outline" tone="accent" size={34} />}
              label={a.name}
              right={<Money value={a.balance} tone={a.balance.startsWith('-') ? 'bad' : undefined} />}
              onPress={() => router.push({ pathname: '/account/[id]', params: { id: a.id } })}
            />
          ))}
        </Card>
      )}

      {overview.data && (
        <ActionForm
          key={overview.data.reserve}
          title="Money to keep aside"
          button="Save reserve"
          initial={{ amount: overview.data.reserve === '0.00' ? '' : overview.data.reserve }}
          fields={[{ name: 'amount', label: 'Never count this as spendable (Rs)', kind: 'money' }]}
          submit={(body) => api('PUT', '/settings/reserve', { body })}
        />
      )}

      <Card padded={false} style={{ paddingHorizontal: space.l, paddingVertical: space.s }}>
        <SectionHeader title="Recent" actionLabel="See all" onAction={() => router.push('/activity')} />
        {recent.map((e) => (
          <EntryRow key={e.id} entry={e} />
        ))}
        {entries.data && recent.length === 0 && (
          <EmptyState
            icon="receipt-outline"
            title="No transactions yet"
            message="Add opening balances from Accounts, then use + to record your first entry."
            actionLabel="Add an entry"
            onAction={() => router.push('/add')}
          />
        )}
      </Card>

      {error && <Banner icon="cloud-offline-outline" tone="warning">Pull down to try loading your books again.</Banner>}
    </Screen>
  );
}

const styles = StyleSheet.create({
  heroTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.m },
  statRow: { flexDirection: 'row', gap: space.s },
  stat: { flex: 1, gap: 4, backgroundColor: colors.raised, borderRadius: radius.md, paddingHorizontal: space.m, paddingVertical: space.m, minWidth: 0 },
  tileRow: { flexDirection: 'row', gap: space.m },
});
