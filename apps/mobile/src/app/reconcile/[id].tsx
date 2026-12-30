import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { adjustmentParams, explain, parseStatement, searchFrom } from '../../features/reconcile';
import { api, queryClient } from '../../lib/client';
import { dayLabel, today } from '../../lib/dates';
import { useAccounts, useEntries, useReconciliations } from '../../lib/queries';
import { Body, Button, Card, Field, Money, Row, Screen, Status, Title } from '../../ui/components';
import { EntryRow } from '../../ui/entry-row';

export default function Reconcile() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const account = useAccounts().data?.find((a) => a.id === id);
  const history = useReconciliations(id);
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState(today());
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  // Show the one just entered or tapped; otherwise the newest statement date.
  const [selected, setSelected] = useState('');
  const current = history.data?.find((r) => r.id === selected) ?? history.data?.[0];
  const open = current?.status === 'MISMATCHED' ? current : undefined;
  const from = open && history.data ? searchFrom(history.data, open) : undefined;
  const entries = useEntries(id, { from, to: open?.asOf, enabled: Boolean(open) });
  const items = entries.data?.pages.flatMap((p) => p.items) ?? [];
  const owed = account?.type === 'LIABILITY';

  async function compare() {
    const statementBalance = parseStatement(amount);
    if (statementBalance === null) return setError('Enter the balance as a number, for example 12500.50');
    setBusy(true);
    setError('');
    try {
      const saved = await api<{ id: string }>('POST', '/reconciliations', { body: { accountId: id, asOf: date, statementBalance } });
      await queryClient.invalidateQueries();
      setSelected(saved.id);
      setAmount('');
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Screen onRefresh={() => void queryClient.invalidateQueries()}>
      <Card>
        <Title>{account?.name ?? 'Account'}</Title>
        <Field label={owed ? 'Amount you owe, per the statement' : 'Balance on the statement or counted cash'} keyboardType="numeric" value={amount} onChangeText={setAmount} />
        <Field label="Statement date (YYYY-MM-DD, end of that day)" value={date} onChangeText={setDate} error={error} />
        <Button title="Compare" busy={busy} disabled={!amount} onPress={() => void compare()} />
      </Card>

      <Status loading={history.isLoading} error={history.error} onRetry={() => void history.refetch()} />

      {current && account && (
        <Card>
          <Title>{`${current.status === 'MATCHED' ? 'Matched' : 'Does not match'} · ${dayLabel(current.asOf)}`}</Title>
          <Row label="Statement" right={<Money value={current.statementBalance} />} />
          <Row label="Your records" right={<Money value={current.ledgerBalance} />} />
          <Row label="Difference" right={<Money value={current.difference} tone={current.status === 'MATCHED' ? 'good' : 'bad'} />} />
          <Body muted>{explain(current, account.type)}</Body>
          {open && (
            <Button
              title="Record an adjustment instead"
              kind="secondary"
              onPress={() => router.push({ pathname: '/add', params: adjustmentParams(open) })}
            />
          )}
        </Card>
      )}

      {open && (
        <Card>
          <Title>{from ? `Entries since ${dayLabel(from)}` : 'Entries up to the statement date'}</Title>
          <Body muted>Tick these off against the statement. Add what is missing before using an adjustment.</Body>
          {items.map((e) => <EntryRow key={e.id} entry={e} />)}
          {entries.data && !items.length && <Body muted>No entries in this period.</Body>}
          {entries.hasNextPage && <Button title="Show more" kind="secondary" onPress={() => void entries.fetchNextPage()} />}
        </Card>
      )}

      {history.data && history.data.length > 1 && (
        <Card>
          <Title>Other statements</Title>
          {history.data.filter((r) => r.id !== current?.id).map((r) => (
            <Row
              key={r.id}
              onPress={() => setSelected(r.id)}
              label={dayLabel(r.asOf)}
              detail={`${r.status === 'MATCHED' ? 'Matched' : 'Does not match'}${r.changedSince ? ' · records changed since' : ''}`}
              right={<Money value={r.statementBalance} tone={r.status === 'MATCHED' ? 'good' : 'bad'} />}
            />
          ))}
        </Card>
      )}
    </Screen>
  );
}
