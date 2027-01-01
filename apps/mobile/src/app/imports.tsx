import * as DocumentPicker from 'expo-document-picker';
import { File } from 'expo-file-system';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Text } from 'react-native';
import { moneyAccounts } from '../features/options';
import { api, queryClient } from '../lib/client';
import { useGet, useRefs } from '../lib/queries';
import { Body, Button, Caption, Card, Chips, Field, IconBadge, Row, Screen, SectionHeader, Status } from '../ui/components';
import { colors, space } from '../ui/theme';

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
      <Caption>Nothing is saved until you review every row.</Caption>
      <Card>
        <SectionHeader title="New statement" detail="Review before anything posts" />
        <Chips label="Into which account" options={accounts} value={accountId} onChange={setAccount} />
        <Field
          label="PDF password, only if the file has one"
          leadingIcon="lock-closed-outline"
          value={password}
          onChangeText={setPassword}
          secureTextEntry
          autoCapitalize="none"
        />
        {error ? <Text style={{ color: colors.danger, fontSize: 13, lineHeight: 18 }}>{error}</Text> : null}
        <Button title="Choose CSV, Excel or PDF" icon="document-attach-outline" busy={busy} disabled={!accountId} onPress={() => void choose()} />
        <Body muted>CSV or Excel is more reliable than PDF. The uploaded copy is removed from this phone afterwards.</Body>
      </Card>

      <Status loading={batches.isLoading} error={batches.error} onRetry={() => void batches.refetch()} />
      {Boolean(batches.data?.length) && (
        <Card padded={false} style={{ paddingHorizontal: space.l, paddingVertical: space.s }}>
          <SectionHeader title="Earlier uploads" detail={`${batches.data!.length} ${batches.data!.length === 1 ? 'file' : 'files'}`} />
          {batches.data!.map((b) => (
            <Row
              key={b.id}
              leading={<IconBadge name="document-text-outline" tone="info" size={34} />}
              label={b.fileName}
              detail={`${refs.find((r) => r.id === b.accountId)?.name ?? ''} · ${b.saved} saved, ${b.waiting} waiting`}
              onPress={() => router.push({ pathname: '/import/[id]', params: { id: b.id } })}
              chevron
            />
          ))}
        </Card>
      )}
      {batches.data && batches.data.length === 0 && <Body muted>No earlier uploads yet.</Body>}
    </Screen>
  );
}
