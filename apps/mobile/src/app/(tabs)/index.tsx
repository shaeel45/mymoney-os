import { router } from 'expo-router';
import { usePending } from '../../lib/client';
import { currentMonth, monthLabel } from '../../lib/dates';
import { sum } from '../../lib/money';
import { useAccounts, useEntries, useMonthReport, useSummary } from '../../lib/queries';
import { Body, Card, Money, Row, Screen, Status, Title } from '../../ui/components';
import { EntryRow } from '../../ui/entry-row';

export default function Home() {
  const month = currentMonth();
  const summary = useSummary();
  const accounts = useAccounts();
  const report = useMonthReport(month);
  const entries = useEntries();
  const pending = usePending((s) => s.items);
  const queries = [summary, accounts, report, entries];
  const reload = () => queries.forEach((q) => void q.refetch());
  const error = queries.find((q) => q.error)?.error;

  const list = accounts.data?.filter((a) => !a.archived) ?? [];
  const receivable = sum(list.filter((a) => a.kind === 'RECEIVABLE').map((a) => a.balance));
  const recent = entries.data?.pages[0]?.items.slice(0, 5) ?? [];

  return (
    <Screen onRefresh={reload} refreshing={queries.some((q) => q.isRefetching)}>
      {pending.length > 0 && (
        <Card>
          <Row
            label={`${pending.length} ${pending.length === 1 ? 'entry' : 'entries'} waiting on this phone`}
            detail={pending.some((p) => p.error) ? 'Some were refused. Open to review.' : 'Not in your balances yet.'}
            onPress={() => router.push('/settings')}
          />
        </Card>
      )}
      <Status loading={queries.some((q) => q.isLoading)} error={error} onRetry={reload} />
      {summary.data && (
        <Card>
          <Body muted>Net worth</Body>
          <Money value={summary.data.netWorth} size={32} />
          <Row label="Liquid money" right={<Money value={summary.data.liquidAssets} />} />
          <Row label="Owed to you" right={<Money value={receivable} />} />
          <Row label="You owe" right={<Money value={summary.data.totalLiabilities} />} />
        </Card>
      )}
      {report.data && (
        <Card>
          <Title>{monthLabel(month)}</Title>
          <Row label="Income" right={<Money value={report.data.income} tone="good" />} />
          <Row label="Expenses" right={<Money value={report.data.expenses} tone="bad" />} />
          <Row label="Savings" right={<Money value={report.data.savings} />} />
          {report.data.categories.filter((c) => c.type === 'EXPENSE').slice(0, 4).map((c) => (
            <Row key={c.id} label={c.name} right={<Money value={c.amount} />} />
          ))}
        </Card>
      )}
      {list.length > 0 && (
        <Card>
          <Title>Accounts</Title>
          {list.filter((a) => a.isLiquid).map((a) => (
            <Row key={a.id} label={a.name} right={<Money value={a.balance} />} onPress={() => router.push({ pathname: '/account/[id]', params: { id: a.id } })} />
          ))}
        </Card>
      )}
      <Card>
        <Title>Recent</Title>
        {recent.map((e) => <EntryRow key={e.id} entry={e} />)}
        {entries.data && recent.length === 0 && <Body muted>No transactions yet. Add opening balances from Accounts, then use +.</Body>}
      </Card>
    </Screen>
  );
}
