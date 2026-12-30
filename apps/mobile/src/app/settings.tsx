import { useState } from 'react';
import { Alert, Switch } from 'react-native';
import { api, queryClient, queue, signOut, usePending } from '../lib/client';
import { useBackupStatus, useCategories } from '../lib/queries';
import { useSession } from '../lib/session';
import { Body, Button, Card, Chips, Field, Row, Screen, Title } from '../ui/components';

export default function Settings() {
  const { baseUrl, email, lockEnabled, update } = useSession();
  const pending = usePending((s) => s.items);
  const backup = useBackupStatus();
  const categories = useCategories();
  const [name, setName] = useState('');
  const [type, setType] = useState<'EXPENSE' | 'INCOME'>('EXPENSE');
  const [syncing, setSyncing] = useState(false);

  async function sync() {
    setSyncing(true);
    await queue.flush();
    setSyncing(false);
  }

  async function addCategory() {
    try {
      await api('POST', '/categories', { body: { name: name.trim(), type } });
      setName('');
      await queryClient.invalidateQueries();
    } catch (e) {
      Alert.alert('Not added', (e as Error).message);
    }
  }

  const discard = (key: string) =>
    Alert.alert('Delete this waiting entry?', 'It has not been saved on the server.', [
      { text: 'Keep', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: () => void queue.remove(key) },
    ]);

  const logout = () =>
    Alert.alert('Sign out?', pending.length ? 'Waiting entries stay on this phone and send after you sign in again.' : '', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Sign out', onPress: () => void signOut() },
    ]);

  const last = backup.data?.lastSucceededAt;
  return (
    <Screen>
      <Card>
        <Title>Waiting to send</Title>
        {pending.map((p) => (
          <Card key={p.key}>
            <Body>{p.label}</Body>
            <Body muted>{p.error ? `Refused: ${p.error}` : 'Waiting for the server'}</Body>
            {p.error && <Button title="Try again" kind="secondary" onPress={() => void queue.retry(p.key).then(sync)} />}
            <Button title="Delete" kind="danger" onPress={() => discard(p.key)} />
          </Card>
        ))}
        {pending.length ? <Button title="Send now" busy={syncing} onPress={() => void sync()} /> : <Body muted>Nothing waiting.</Body>}
      </Card>
      <Card>
        <Title>Security</Title>
        <Row label="Lock with fingerprint or screen lock" right={<Switch value={lockEnabled} onValueChange={(v) => void update({ lockEnabled: v })} />} />
        <Body muted>A phone without a screen lock cannot be locked by the app.</Body>
      </Card>
      <Card>
        <Title>Categories</Title>
        <Body muted>{categories.data?.map((c) => c.name).join(', ') ?? ''}</Body>
        <Chips options={[{ value: 'EXPENSE', label: 'Expense' }, { value: 'INCOME', label: 'Income' }]} value={type} onChange={setType} />
        <Field label="New category" value={name} onChangeText={setName} maxLength={100} />
        <Button title="Add category" kind="secondary" disabled={!name.trim()} onPress={() => void addCategory()} />
      </Card>
      <Card>
        <Title>Server</Title>
        <Body>{baseUrl}</Body>
        <Body muted>{email}</Body>
        <Body muted>{last ? `Last backup: ${new Date(last).toLocaleString()}` : 'No successful backup recorded yet.'}</Body>
        <Button title="Sign out" kind="secondary" onPress={logout} />
      </Card>
    </Screen>
  );
}
