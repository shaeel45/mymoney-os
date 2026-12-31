import * as Crypto from 'expo-crypto';
import { router, useLocalSearchParams } from 'expo-router';
import { useRef, useState } from 'react';
import { Alert } from 'react-native';
import { api, queryClient } from '../../lib/client';
import { today } from '../../lib/dates';
import { cleanAmount } from '../../lib/money';
import { useAccounts, useEntries } from '../../lib/queries';
import { Body, Button, Card, Field, Money, Screen, Status, Title } from '../../ui/components';
import { EntryRow } from '../../ui/entry-row';

export default function AccountDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const accounts = useAccounts();
  const entries = useEntries(id);
  const account = accounts.data?.find((a) => a.id === id);
  const items = entries.data?.pages.flatMap((p) => p.items) ?? [];
  const hasOpening = items.some((e) => e.type === 'OPENING' && !e.reversedById);
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState(today());
  const [name, setName] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const key = useRef(Crypto.randomUUID());

  async function act(work: () => Promise<unknown>) {
    setBusy(true);
    try {
      await work();
      await queryClient.invalidateQueries();
    } catch (e) {
      Alert.alert('Not done', (e as Error).message);
    } finally {
      // A new key for the next, possibly corrected, attempt.
      key.current = Crypto.randomUUID();
      setBusy(false);
    }
  }

  return (
    <Screen onRefresh={() => void queryClient.invalidateQueries()}>
      <Status loading={accounts.isLoading || entries.isLoading} error={accounts.error ?? entries.error} />
      {account && (
        <Card>
          <Title>{account.name}</Title>
          <Money value={account.balance} size={30} />
          {!account.archived && (
            <Button title="Add entry here" onPress={() => router.push({ pathname: '/add', params: { accountId: id } })} />
          )}
          {account.type === 'ASSET' && !account.archived && (
            <Button title="Import a statement" kind="secondary" onPress={() => router.push({ pathname: '/imports', params: { accountId: id } })} />
          )}
          <Button title="Check against a statement" kind="secondary" onPress={() => router.push({ pathname: '/reconcile/[id]', params: { id } })} />
        </Card>
      )}
      {account && entries.data && !hasOpening && !entries.hasNextPage && (
        <Card>
          <Title>Opening balance</Title>
          <Body muted>Enter the verified balance on the day you start. Reverse it from the list if it is wrong.</Body>
          <Field label="Amount (Rs)" keyboardType="decimal-pad" value={amount} onChangeText={setAmount} />
          <Field label="As of (YYYY-MM-DD)" value={date} onChangeText={setDate} />
          <Button
            title="Set opening balance"
            busy={busy}
            disabled={!amount}
            onPress={() => void act(async () => {
              await api('POST', `/accounts/${id}/opening-balance`, { body: { amount: cleanAmount(amount), occurredOn: date }, key: key.current });
              setAmount('');
            })}
          />
        </Card>
      )}
      <Card>
        <Title>History</Title>
        {items.map((e) => <EntryRow key={e.id} entry={e} />)}
        {entries.data && !items.length && <Body muted>Nothing recorded yet.</Body>}
        {entries.hasNextPage && <Button title="Show more" kind="secondary" busy={entries.isFetchingNextPage} onPress={() => void entries.fetchNextPage()} />}
      </Card>
      {account && (
        <Card>
          <Field label="Name" value={name ?? account.name} onChangeText={setName} maxLength={100} />
          <Button title="Rename" kind="secondary" busy={busy} disabled={!name?.trim() || name === account.name}
            onPress={() => void act(async () => { await api('PATCH', `/accounts/${id}`, { body: { name: name!.trim() } }); setName(null); })} />
          <Button title={account.archived ? 'Restore account' : 'Archive account'} kind="secondary" busy={busy}
            onPress={() => void act(() => api('PATCH', `/accounts/${id}`, { body: { archived: !account.archived } }))} />
        </Card>
      )}
    </Screen>
  );
}
