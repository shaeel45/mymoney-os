import { accountKinds } from '@mymoney/contracts';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { api, queryClient } from '../lib/client';
import { Body, Button, Chips, Field, Screen } from '../ui/components';

const LABEL = {
  BANK: 'Bank', WALLET: 'Mobile wallet', CASH: 'Cash', CUSTOM: 'Other',
  RECEIVABLE: 'Person who owes me', PAYABLE: 'Person I owe', INVESTMENT: 'Investment',
};

export default function NewAccount() {
  const params = useLocalSearchParams<{ kind?: string }>();
  const [kind, setKind] = useState(accountKinds.find((k) => k === params.kind) ?? 'BANK');
  const [name, setName] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function save() {
    setBusy(true);
    setError('');
    try {
      await api('POST', '/accounts', { body: { name: name.trim(), kind } });
      await queryClient.invalidateQueries();
      router.back();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Screen>
      <Chips label="Kind" options={accountKinds.map((k) => ({ value: k, label: LABEL[k] }))} value={kind} onChange={setKind} />
      <Field label="Name" value={name} onChangeText={setName} maxLength={100} error={error} />
      <Body muted>No money is added by creating an account.</Body>
      <Button title="Create" busy={busy} disabled={!name.trim()} onPress={() => void save()} />
    </Screen>
  );
}
