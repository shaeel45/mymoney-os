import * as DocumentPicker from 'expo-document-picker';
import { File } from 'expo-file-system';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { moneyAccounts } from '../features/options';
import { api, queryClient } from '../lib/client';
import { useGet, useRefs } from '../lib/queries';
import { Body, Button, Card, Chips, Field, Row, Screen, Status, Title } from '../ui/components';

interface Batch { id: string; accountId: string; fileName: string; createdAt: string; rows: number; saved: number; waiting: number }

export default function Imports() {
  const params = useLocalSearchParams<{ accountId?: string }>();
  const refs = useRefs();
  const batches = useGet<Batch[]>('/imports');
  const [accountId, setAccount] = useState(params.accountId ?? '');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const accounts = moneyAccounts(refs);

  async function choose() {
    setError('');
    const picked = await DocumentPicker.getDocumentAsync({ type: '*/*', copyToCacheDirectory: true });
    if (picked.canceled) return;
    const asset = picked.assets[0];
    const file = new File(asset.uri);
    setBusy(true);
    try {
      const contentBase64 = await file.base64();
      const result = await api<{ id: string; seenBefore: boolean }>('POST', '/imports', {
        body: { accountId, fileName: asset.name, contentBase64, ...(password && { password }) },
        timeoutMs: 120_000,
      });
      setPassword('');
      await queryClient.invalidateQueries();
      router.push({ pathname: '/import/[id]', params: { id: result.id, seen: result.seenBefore ? 'yes' : '' } });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      // The statement copy should not stay on the phone.
      try { file.delete(); } catch { /* already removed by the system */ }
      setBusy(false);
    }
  }

  return (
    <Screen onRefresh={() => void batches.refetch()} refreshing={batches.isRefetching}>
      <Card>
        <Title>New statement</Title>
        <Chips label="Into which account" options={accounts} value={accountId} onChange={setAccount} />
        <Field label="PDF password, only if the file has one" value={password} onChangeText={setPassword} secureTextEntry autoCapitalize="none" />
        {error ? <Body>{error}</Body> : null}
        <Button title="Choose CSV, Excel or PDF" busy={busy} disabled={!accountId} onPress={() => void choose()} />
        <Body muted>Nothing is saved until you review it. CSV or Excel is more reliable than PDF.</Body>
      </Card>
      <Status loading={batches.isLoading} error={batches.error} onRetry={() => void batches.refetch()} />
      {Boolean(batches.data?.length) && (
        <Card>
          <Title>Earlier uploads</Title>
          {batches.data!.map((b) => (
            <Row
              key={b.id}
              label={b.fileName}
              detail={`${refs.find((r) => r.id === b.accountId)?.name ?? ''} · ${b.saved} saved, ${b.waiting} waiting`}
              onPress={() => router.push({ pathname: '/import/[id]', params: { id: b.id } })}
            />
          ))}
        </Card>
      )}
    </Screen>
  );
}
