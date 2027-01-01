import { router } from 'expo-router';
import { usePending } from '../../lib/client';
import { currentMonth, monthLabel } from '../../lib/dates';
import { sum } from '../../lib/money';
import { useAccounts, useEntries, useGet, useMonthReport, useSummary } from '../../lib/queries';
import type { Overview, Recurring, Suggestion } from '../../lib/types';
import { dayLabel } from '../../lib/dates';
import { ActionForm } from '../../ui/action-form';
import { api } from '../../lib/client';
import { Body, Button, Card, Money, Row, Screen, Status, Title } from '../../ui/components';
import { EntryRow } from '../../ui/entry-row';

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
      {overview.data && (
        <Card>
          <Body muted>Available to spend</Body>
          <Money value={overview.data.availableToSpend} size={32} tone={overview.data.availableToSpend.startsWith('-') ? 'bad' : 'good'} />
          <Body muted>{`Until ${overview.data.untilSalary ? 'your salary on ' : ''}${dayLabel(overview.data.until)}`}</Body>
          <Row label="Liquid money" right={<Money value={overview.data.liquid} />} />
          <Row label="Minus due before then" right={<Money value={overview.data.obligationsTotal} />} />
          <Row label="Minus your reserve" right={<Money value={overview.data.reserve} />} />
          {overview.data.obligations.slice(0, 6).map((o) => (
            <Row key={`${o.label}-${o.dueOn}`} label={o.label} detail={dayLabel(o.dueOn)} right={<Money value={o.amount} size={14} />} />
          ))}
        </Card>
      )}
      <Button title={waiting ? `Review inbox (${waiting})` : 'Review inbox and receipts'} kind={waiting ? 'primary' : 'secondary'} onPress={() => router.push('/inbox')} />
      <Button title="Ask the assistant" kind="secondary" onPress={() => router.push('/assistant')} />
      <Button title={overdue ? `Bills and salary (${overdue} overdue)` : 'Bills and salary'} kind="secondary" onPress={() => router.push('/recurring')} />
      <Button title="Budgets" kind="secondary" onPress={() => router.push('/budgets')} />
      {summary.data && (
        <Card>
          <Body muted>Net worth</Body>
          <Money value={overview.data?.netWorth ?? summary.data.netWorth} size={28} />
          {overview.data && overview.data.unrealized !== '0.00' && (
            <Row label="Of which unrealized gain or loss" right={<Money value={overview.data.unrealized} />} />
          )}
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
      <Card>
        <Title>Recent</Title>
        {recent.map((e) => <EntryRow key={e.id} entry={e} />)}
        {entries.data && recent.length === 0 && <Body muted>No transactions yet. Add opening balances from Accounts, then use +.</Body>}
      </Card>
    </Screen>
  );
}
