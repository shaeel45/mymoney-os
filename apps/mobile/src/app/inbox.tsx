import * as Crypto from 'expo-crypto';
import { File } from 'expo-file-system';
import * as ImagePicker from 'expo-image-picker';
import { router } from 'expo-router';
import { useRef, useState } from 'react';
import { Alert } from 'react-native';
import MoneyCapture from '../../modules/money-capture';
import { categories, moneyAccounts } from '../features/options';
import { syncCaptured } from '../lib/capture';
import { api, queryClient } from '../lib/client';
import { dayLabel } from '../lib/dates';
import { useGet, useRefs } from '../lib/queries';
import type { Hints, Suggestion } from '../lib/types';
import { Body, Button, Card, Chips, Field, Money, Row, Screen, Status, Title } from '../ui/components';

const SOURCE = { NOTIFICATION: 'From a notification', RECEIPT: 'From a receipt', ASSISTANT: 'From the assistant' };

async function run(work: () => Promise<unknown>) {
  try {
    await work();
  } catch (e) {
    Alert.alert('Not done', (e as Error).message);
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
      <Title>{item.description}</Title>
      <Body muted>{`${SOURCE[item.source]} · ${dayLabel(item.occurredOn)}`}</Body>
      {item.detail ? <Body muted>{item.detail}</Body> : null}
      {item.possibleDuplicate ? <Body>{`You may already have this: ${item.possibleDuplicate}`}</Body> : null}
      <Field label="Amount (Rs)" keyboardType="decimal-pad" value={amount} onChangeText={setAmount} />
      <Field label="Date (YYYY-MM-DD)" value={date} onChangeText={setDate} />
      <Field label="Description" value={description} onChangeText={setDescription} maxLength={200} />
      <Chips options={[{ value: 'out', label: 'Money out' }, { value: 'in', label: 'Money in' }]} value={moneyIn ? 'in' : 'out'}
        onChange={(v) => { setMoneyIn(v === 'in'); setCategory(''); }} />
      <Chips label="Account" options={accounts} value={accountId} onChange={setAccount} />
      <Chips label="Category" options={categories(refs, moneyIn ? 'INCOME' : 'EXPENSE')} value={categoryId} onChange={(v) => { setCategory(v); setOther(''); }} />
      <Chips label="Or a transfer with" options={accounts.filter((a) => a.value !== accountId)} value={otherId} onChange={(v) => { setOther(v); setCategory(''); }} />
      <Button title="Record it" busy={busy} disabled={!amount || !accountId || (!categoryId && !otherId) || !description.trim()} onPress={() => void confirm()} />
      <Button title="Not a transaction" kind="secondary" onPress={() => void run(() => api('POST', `/suggestions/${item.id}/reject`))} />
    </Card>
  );
}

export default function Inbox() {
  const pending = useGet<Suggestion[]>('/suggestions');
  const hints = useGet<Hints>('/automation/hints');
  const [scanning, setScanning] = useState(false);

  async function scan(camera: boolean) {
    if (!MoneyCapture) return Alert.alert('Not available', 'Receipt scanning needs the installed APK.');
    if (camera && !(await ImagePicker.requestCameraPermissionsAsync()).granted) return;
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
        if (made.status !== 'PENDING') Alert.alert('Seen before', 'This receipt was already dealt with.');
      } finally {
        // The photo copy is not needed after its text is read.
        try { new File(uri).delete(); } catch { /* already gone */ }
      }
    });
    setScanning(false);
  }

  const key = () => Crypto.randomUUID();
  const h = hints.data;

  return (
    <Screen onRefresh={() => void syncCaptured().then(() => Promise.all([pending.refetch(), hints.refetch()]))} refreshing={pending.isRefetching}>
      <Button title="Scan a receipt" busy={scanning} onPress={() => void scan(true)} />
      <Button title="Choose a receipt photo" kind="secondary" onPress={() => void scan(false)} />
      <Button title="Notifications and reminders" kind="secondary" onPress={() => router.push('/automation')} />
      <Status loading={pending.isLoading} error={pending.error} onRetry={() => void pending.refetch()} />
      {pending.data?.map((s) => <Item key={s.id} item={s} />)}
      {pending.data && !pending.data.length && <Body muted>Nothing is waiting for review.</Body>}

      {h && (h.transfers.length > 0 || h.recurring.length > 0 || h.duplicates.length > 0) && <Title>Worth a look</Title>}
      {h?.transfers.map((t) => (
        <Card key={t.expenseId}>
          <Body>{`${t.from} → ${t.to} on ${dayLabel(t.date)} looks like a transfer recorded as spending and income.`}</Body>
          <Money value={t.amount} />
          <Button title="Make it one transfer" kind="secondary"
            onPress={() => void run(() => api('POST', '/automation/merge-transfer', { body: { expenseId: t.expenseId, incomeId: t.incomeId }, key: key() }))} />
        </Card>
      ))}
      {h?.recurring.map((r) => (
        <Card key={`${r.name}-${r.accountId}`}>
          <Body>{`${r.name} repeats monthly.`}</Body>
          <Money value={r.amount} />
          <Button title="Add as a bill" kind="secondary"
            onPress={() => void run(() => api('POST', '/recurring', { body: { ...r, name: r.name.slice(0, 60), type: 'EXPENSE', frequency: 'MONTHLY' } }))} />
        </Card>
      ))}
      {h?.duplicates.map((d) => (
        <Card key={d.entryId}>
          <Row label={`${d.description}: ${d.count} identical entries`} detail={dayLabel(d.date)} right={<Money value={d.amount} />}
            onPress={() => router.push({ pathname: '/transaction/[id]', params: { id: d.entryId } })} />
        </Card>
      ))}
    </Screen>
  );
}
