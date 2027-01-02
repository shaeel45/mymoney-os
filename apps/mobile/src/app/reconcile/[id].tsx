import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { adjustmentParams, explain, parseStatement, searchFrom } from '../../features/reconcile';
import { api, queryClient } from '../../lib/client';
import { dayLabel, today } from '../../lib/dates';
import { useAccounts, useEntries, useReconciliations } from '../../lib/queries';
import { Body, Button, Card, Field, IconBadge, Money, Pill, Row, Screen, SectionHeader, Status } from '../../ui/components';
import { EntryRow } from '../../ui/entry-row';
import { space } from '../../ui/theme';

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
  const matched = current?.status === 'MATCHED';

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
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.m }}>
          <IconBadge name="shield-checkmark-outline" tone={matched ? 'accent' : open ? 'warn' : 'info'} size={40} />
          <View style={{ flex: 1 }}>
            <SectionHeader title={account?.name ?? 'Account'} detail="Compare your records with a statement or counted cash" />
          </View>
        </View>
        <Field label={owed ? 'Amount you owe, per the statement' : 'Balance on the statement or counted cash'} keyboardType="numeric" value={amount} onChangeText={setAmount} placeholder="0.00" />
        <Field label="Statement date (YYYY-MM-DD, end of that day)" value={date} onChangeText={setDate} error={error} placeholder="2027-01-01" />
        <Button title="Compare" icon="git-compare-outline" busy={busy} disabled={!amount} onPress={() => void compare()} />
      </Card>

      <Status loading={history.isLoading} error={history.error} onRetry={() => void history.refetch()} />

      {current && account && (
        <Card tone={matched ? 'accent' : 'warn'}>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.m }}>
            <View style={{ flex: 1 }}>
              <SectionHeader title={matched ? 'Matched' : 'Does not match'} detail={dayLabel(current.asOf)} />
            </View>
            <Pill
              label={matched ? 'Balanced' : 'Difference found'}
              tone={matched ? 'positive' : 'warning'}
              icon={matched ? 'checkmark-circle-outline' : 'alert-circle-outline'}
            />
          </View>
          <Row label="Statement" right={<Money value={current.statementBalance} />} />
          <Row label="Your records" right={<Money value={current.ledgerBalance} />} />
          <Row label="Difference" right={<Money value={current.difference} tone={matched ? 'good' : 'bad'} />} />
          <Body muted>{explain(current, account.type)}</Body>
          {current.changedSince && <Body muted>Records changed since this check. Compare again to be sure.</Body>}
          {open && (
            <Button
              title="Record an adjustment instead"
              kind="secondary"
              icon="create-outline"
              onPress={() => router.push({ pathname: '/add', params: adjustmentParams(open) })}
            />
          )}
        </Card>
      )}

      {open && (
        <Card padded={false} style={{ paddingHorizontal: space.l, paddingVertical: space.s }}>
          <SectionHeader title={from ? `Entries since ${dayLabel(from)}` : 'Entries up to the statement date'} />
          <Body muted>Tick these off against the statement. Add what is missing before using an adjustment.</Body>
          {items.map((e) => <EntryRow key={e.id} entry={e} />)}
          {entries.data && !items.length && <Body muted>No entries in this period.</Body>}
          {entries.hasNextPage && <Button title="Show more" kind="secondary" compact busy={entries.isFetchingNextPage} onPress={() => void entries.fetchNextPage()} style={{ marginTop: space.s }} />}
        </Card>
      )}

      {history.data && history.data.length > 1 && (
        <Card padded={false} style={{ paddingHorizontal: space.l, paddingVertical: space.s }}>
          <SectionHeader title="Other statements" detail="Tap one to bring it back" />
          {history.data.filter((r) => r.id !== current?.id).map((r) => (
            <Row
              key={r.id}
              leading={<IconBadge name={r.status === 'MATCHED' ? 'checkmark-circle-outline' : 'alert-circle-outline'} tone={r.status === 'MATCHED' ? 'accent' : 'warn'} size={32} />}
              onPress={() => setSelected(r.id)}
              label={dayLabel(r.asOf)}
              detail={`${r.status === 'MATCHED' ? 'Matched' : 'Does not match'}${r.changedSince ? ' · records changed since' : ''}`}
              right={<Money value={r.statementBalance} tone={r.status === 'MATCHED' ? 'good' : 'bad'} />}
              chevron
            />
          ))}
        </Card>
      )}
    </Screen>
  );
}
