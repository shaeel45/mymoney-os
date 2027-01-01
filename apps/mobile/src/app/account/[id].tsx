import * as Crypto from 'expo-crypto';
import { router, useLocalSearchParams } from 'expo-router';
import { useRef, useState } from 'react';
import { View } from 'react-native';
import { api, queryClient } from '../../lib/client';
import { today } from '../../lib/dates';
import { cleanAmount } from '../../lib/money';
import { useAccounts, useEntries } from '../../lib/queries';
import {
  Body,
  Button,
  Caption,
  Card,
  EmptyState,
  Field,
  IconBadge,
  Money,
  Pill,
  Row,
  Screen,
  SectionHeader,
  Status,
  type IoniconName,
} from '../../ui/components';
import { EntryRow } from '../../ui/entry-row';

const KIND_ICON: Record<string, IoniconName> = {
  BANK: 'business-outline', WALLET: 'phone-portrait-outline', CASH: 'cash-outline', CUSTOM: 'layers-outline',
  RECEIVABLE: 'person-add-outline', PAYABLE: 'person-remove-outline', INVESTMENT: 'trending-up-outline',
};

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
    } catch {
      // The API client already showed the reason in a toast.
    } finally {
      // A new key for the next, possibly corrected, attempt.
      key.current = Crypto.randomUUID();
      setBusy(false);
    }
  }

  return (
    <Screen
      onRefresh={() => void queryClient.invalidateQueries()}
      refreshing={accounts.isRefetching || entries.isRefetching}
    >
      <Status loading={accounts.isLoading || entries.isLoading} error={accounts.error ?? entries.error} onRetry={() => void queryClient.invalidateQueries()} />
      {account && (
        <Card tone={account.archived ? 'warn' : 'accent'}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
            <IconBadge name={KIND_ICON[account.kind] ?? 'wallet-outline'} tone={account.archived ? 'warn' : 'accent'} size={44} />
            <View style={{ flex: 1, gap: 2 }}>
              <SectionHeader title={account.name} detail={`${account.type === 'LIABILITY' ? 'Liability' : account.type === 'ASSET' ? 'Asset' : account.type} · ${account.kind.toLowerCase()}`} />
            </View>
            {account.archived && <Pill label="Archived" tone="warning" />}
          </View>
          <Money value={account.balance} size={32} weight="700" tone={account.balance.startsWith('-') ? 'bad' : undefined} />
          {!account.archived && (
            <>
              <Button title="Add entry here" icon="add-circle-outline" onPress={() => router.push({ pathname: '/add', params: { accountId: id } })} />
              {account.type === 'ASSET' && (
                <Button title="Import a statement" kind="secondary" icon="document-text-outline" onPress={() => router.push({ pathname: '/imports', params: { accountId: id } })} />
              )}
              <Button title="Check against a statement" kind="secondary" icon="shield-checkmark-outline" onPress={() => router.push({ pathname: '/reconcile/[id]', params: { id } })} />
            </>
          )}
        </Card>
      )}

      {account && entries.data && !hasOpening && !entries.hasNextPage && !account.archived && (
        <Card>
          <SectionHeader title="Opening balance" detail="The verified balance on the day you start" />
          <Body muted>Enter the verified balance on the day you start. Reverse it from the list if it is wrong.</Body>
          <Field label="Amount (Rs)" keyboardType="decimal-pad" value={amount} onChangeText={setAmount} placeholder="0" />
          <Field label="As of (YYYY-MM-DD)" value={date} onChangeText={setDate} placeholder="2027-01-01" />
          <Button
            title="Set opening balance"
            icon="checkmark-circle-outline"
            busy={busy}
            disabled={!amount}
            onPress={() => void act(async () => {
              await api('POST', `/accounts/${id}/opening-balance`, { body: { amount: cleanAmount(amount), occurredOn: date }, key: key.current });
              setAmount('');
            })}
          />
        </Card>
      )}

      <Card padded={false} style={{ paddingHorizontal: 16, paddingVertical: 8 }}>
        <SectionHeader title="History" detail={items.length ? `${items.length} loaded` : undefined} />
        {items.map((e) => <EntryRow key={e.id} entry={e} />)}
        {entries.data && !items.length && (
          <EmptyState icon="receipt-outline" title="Nothing recorded yet" message="Entries for this account will appear here." />
        )}
        {entries.hasNextPage && (
          <Button title="Show more" kind="secondary" compact busy={entries.isFetchingNextPage} onPress={() => void entries.fetchNextPage()} style={{ marginTop: 8 }} />
        )}
      </Card>

      {account && (
        <Card>
          <SectionHeader title="Manage account" detail="Rename or archive without losing history" />
          <Field label="Name" value={name ?? account.name} onChangeText={setName} maxLength={100} />
          <Button
            title="Rename"
            kind="secondary"
            busy={busy}
            disabled={!name?.trim() || name === account.name}
            onPress={() => void act(async () => { await api('PATCH', `/accounts/${id}`, { body: { name: name!.trim() } }); setName(null); })}
          />
          <Button
            title={account.archived ? 'Restore account' : 'Archive account'}
            kind="secondary"
            icon={account.archived ? 'refresh-outline' : 'archive-outline'}
            busy={busy}
            onPress={() => void act(() => api('PATCH', `/accounts/${id}`, { body: { archived: !account.archived } }))}
          />
          <Caption>Archived accounts keep their history and can be restored at any time.</Caption>
        </Card>
      )}
    </Screen>
  );
}
