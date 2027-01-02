import * as Crypto from 'expo-crypto';
import { File } from 'expo-file-system';
import * as ImagePicker from 'expo-image-picker';
import { router } from 'expo-router';
import { useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import MoneyCapture from '../../modules/money-capture';
import { categories, moneyAccounts } from '../features/options';
import { syncCaptured } from '../lib/capture';
import { ApiError, RetryableError, SessionError } from '../lib/api';
import { api, queryClient } from '../lib/client';
import { dayLabel } from '../lib/dates';
import { useGet, useRefs } from '../lib/queries';
import type { Hints, Suggestion } from '../lib/types';
import {
  ActionTile,
  Banner,
  Body,
  Button,
  Caption,
  Card,
  Chips,
  EmptyState,
  Field,
  IconBadge,
  Money,
  Row,
  Screen,
  SectionHeader,
  Status,
  Title,
  type IoniconName,
} from '../ui/components';
import { colors, space } from '../ui/theme';
import { toast } from '../ui/toast';

const SOURCE = { NOTIFICATION: 'From a notification', RECEIPT: 'From a receipt', ASSISTANT: 'From the assistant' };
const SOURCE_ICON: Record<Suggestion['source'], IoniconName> = {
  NOTIFICATION: 'notifications-outline',
  RECEIPT: 'receipt-outline',
  ASSISTANT: 'sparkles-outline',
};

async function run(work: () => Promise<unknown>) {
  try {
    await work();
  } catch (e) {
    // API refusals are already toasted by the client; only local errors need telling.
    if (!(e instanceof ApiError || e instanceof RetryableError || e instanceof SessionError)) {
      toast.error('Not done', (e as Error).message);
    }
  } finally {
    await queryClient.invalidateQueries();
  }
}

function Item({ item }: { item: Suggestion }) {
  const refs = useRefs();
  const [amount, setAmount] = useState(item.amount ?? '');
  const [date, setDate] = useState(item.occurredOn);
  const [description, setDescription] = useState(item.description);
  const [moneyIn, setMoneyIn] = useState(item.moneyIn);
  const [accountId, setAccount] = useState(item.accountId ?? '');
  const [categoryId, setCategory] = useState(item.categoryId ?? '');
  const [otherId, setOther] = useState(item.toAccountId ?? '');
  const [busy, setBusy] = useState(false);
  const attempt = useRef<{ signature: string; key: string } | null>(null);
  const accounts = moneyAccounts(refs);

  const confirm = async () => {
    const body = {
      accountId, amount: amount.replace(/[,\s]/g, ''), occurredOn: date, description: description.trim(), moneyIn,
      ...(otherId ? { otherAccountId: otherId } : { categoryId }),
    };
    const signature = JSON.stringify(body);
    if (attempt.current?.signature !== signature) attempt.current = { signature, key: Crypto.randomUUID() };
    setBusy(true);
    await run(() => api('POST', `/suggestions/${item.id}/confirm`, { body, key: attempt.current!.key }));
    setBusy(false);
  };

  return (
    <Card>
      <Row
        leading={<IconBadge name={SOURCE_ICON[item.source]} tone="info" size={36} />}
        label={description}
        detail={`${SOURCE[item.source]} · ${dayLabel(item.occurredOn)}`}
        style={{ minHeight: 40, alignItems: 'flex-start' }}
      />
      {item.detail ? <Body muted>{item.detail}</Body> : null}
      {item.possibleDuplicate ? (
        <Banner icon="copy-outline" tone="warning">{`You may already have this: ${item.possibleDuplicate}`}</Banner>
      ) : null}
      <View style={{ gap: space.s }}>
        <Field label="Amount (Rs)" keyboardType="decimal-pad" value={amount} onChangeText={setAmount} />
        <Field label="Date (YYYY-MM-DD)" value={date} onChangeText={setDate} />
        <Field label="Description" value={description} onChangeText={setDescription} maxLength={200} />
      </View>
      <Chips options={[{ value: 'out', label: 'Money out' }, { value: 'in', label: 'Money in' }]} value={moneyIn ? 'in' : 'out'}
        onChange={(v) => { setMoneyIn(v === 'in'); setCategory(''); }} />
      <Chips label="Account" options={accounts} value={accountId} onChange={setAccount} />
      <Chips label="Category" options={categories(refs, moneyIn ? 'INCOME' : 'EXPENSE')} value={categoryId} onChange={(v) => { setCategory(v); setOther(''); }} />
      <Chips label="Or a transfer with" options={accounts.filter((a) => a.value !== accountId)} value={otherId} onChange={(v) => { setOther(v); setCategory(''); }} />
      <Button title="Record it" icon="checkmark-circle-outline" busy={busy} disabled={!amount || !accountId || (!categoryId && !otherId) || !description.trim()} onPress={() => void confirm()} />
      <Button title="Not a transaction" kind="secondary" icon="close-circle-outline" onPress={() => void run(() => api('POST', `/suggestions/${item.id}/reject`))} />
    </Card>
  );
}

export default function Inbox() {
  const pending = useGet<Suggestion[]>('/suggestions');
  const hints = useGet<Hints>('/automation/hints');
  const [scanning, setScanning] = useState(false);

  async function scan(camera: boolean) {
    if (!MoneyCapture) return toast.error('Not available', 'Receipt scanning needs the installed APK.');
    if (camera && !(await ImagePicker.requestCameraPermissionsAsync()).granted) {
      return toast.info('Camera permission needed', 'Allow camera access to scan a receipt.');
    }
    const options: ImagePicker.ImagePickerOptions = { quality: 0.8 };
    const picked = camera ? await ImagePicker.launchCameraAsync(options) : await ImagePicker.launchImageLibraryAsync(options);
    if (picked.canceled) return;
    const uri = picked.assets[0].uri;
    setScanning(true);
    await run(async () => {
      try {
        const lines = (await MoneyCapture!.recognizeText(uri)).map((l) => l.slice(0, 200)).slice(0, 300);
        if (!lines.length) throw new Error('No text was found in the photo.');
        const made = await api<{ status: string }>('POST', '/suggestions/receipt', { body: { lines } });
        if (made.status !== 'PENDING') toast.info('Seen before', 'This receipt was already dealt with.');
      } finally {
        // The photo copy is not needed after its text is read.
        try { new File(uri).delete(); } catch { /* already gone */ }
      }
    });
    setScanning(false);
  }

  const key = () => Crypto.randomUUID();
  const h = hints.data;
  const hasHints = Boolean(h && (h.transfers.length > 0 || h.recurring.length > 0 || h.duplicates.length > 0));
  const count = pending.data?.length ?? 0;

  return (
    <Screen onRefresh={() => void syncCaptured().then(() => Promise.all([pending.refetch(), hints.refetch()]))} refreshing={pending.isRefetching}>
      <Caption>Unclear alerts, receipts and assistant proposals wait here. Nothing from this list posts until you confirm it.</Caption>
      <View style={styles.tileRow}>
        <ActionTile icon="camera-outline" label="Scan a receipt" detail="Use the camera" tone="accent" onPress={() => (scanning ? undefined : void scan(true))} />
        <ActionTile icon="image-outline" label="Receipt photo" detail="Choose from gallery" onPress={() => (scanning ? undefined : void scan(false))} />
      </View>
      <Button title="Notifications and reminders" kind="secondary" icon="notifications-outline" onPress={() => router.push('/automation')} />

      <SectionHeader title={count ? `Waiting for review · ${count}` : 'Waiting for review'} detail="Confirm, edit or dismiss each one" />
      <Status loading={pending.isLoading} error={pending.error} onRetry={() => void pending.refetch()} />
      {pending.data?.map((s) => <Item key={s.id} item={s} />)}
      {pending.data && !pending.data.length && (
        <EmptyState icon="checkmark-done-outline" title="Nothing is waiting for review" message="Unclear notifications and new receipt scans will appear here." />
      )}

      {hasHints && h && <SectionHeader title="Worth a look" detail="Patterns spotted in your records" />}
      {h?.transfers.map((t) => (
        <Card key={t.expenseId}>
          <Row
            leading={<IconBadge name="swap-horizontal-outline" tone="info" size={34} />}
            label={`${t.from} → ${t.to} on ${dayLabel(t.date)}`}
            detail="Looks like a transfer recorded as spending and income."
            right={<Money value={t.amount} />}
            style={{ minHeight: 44, alignItems: 'flex-start' }}
          />
          <Button title="Make it one transfer" kind="secondary" compact onPress={() => void run(() => api('POST', '/automation/merge-transfer', { body: { expenseId: t.expenseId, incomeId: t.incomeId }, key: key() }))} />
        </Card>
      ))}
      {h?.recurring.map((r) => (
        <Card key={`${r.name}-${r.accountId}`}>
          <Row
            leading={<IconBadge name="repeat-outline" tone="warn" size={34} />}
            label={`${r.name} repeats monthly`}
            detail="Add it as a recurring bill so due days are tracked."
            right={<Money value={r.amount} />}
            style={{ minHeight: 44, alignItems: 'flex-start' }}
          />
          <Button title="Add as a bill" kind="secondary" compact onPress={() => void run(() => api('POST', '/recurring', { body: { ...r, name: r.name.slice(0, 60), type: 'EXPENSE', frequency: 'MONTHLY' } }))} />
        </Card>
      ))}
      {h?.duplicates.map((d) => (
        <Card key={d.entryId} padded={false} style={{ paddingHorizontal: space.l, paddingVertical: 2 }}>
          <Row
            leading={<IconBadge name="copy-outline" tone="warn" size={34} />}
            label={`${d.description}: ${d.count} identical entries`}
            detail={dayLabel(d.date)}
            right={<Money value={d.amount} />}
            onPress={() => router.push({ pathname: '/transaction/[id]', params: { id: d.entryId } })}
            chevron
          />
        </Card>
      ))}
    </Screen>
  );
}

const styles = StyleSheet.create({
  tileRow: { flexDirection: 'row', gap: space.m },
});
