import { useState } from 'react';
import { Alert, StyleSheet, Switch, View } from 'react-native';
import { api, queryClient, queue, signOut, usePending } from '../lib/client';
import { useBackupStatus, useCategories } from '../lib/queries';
import { useSession } from '../lib/session';
import {
  Banner,
  Body,
  Button,
  Caption,
  Card,
  Chips,
  Field,
  IconBadge,
  Pill,
  Row,
  Screen,
  SectionHeader,
} from '../ui/components';
import { colors, radius, space } from '../ui/theme';
import { toast } from '../ui/toast';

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
    const before = usePending.getState().items.length;
    await queue.flush();
    setSyncing(false);
    const after = usePending.getState().items.length;
    if (before === 0) toast.info('Nothing to send', 'All entries are already on the server.');
    else if (after === 0) toast.success('Waiting entries sent', 'Your books are up to date.');
    else if (after === before) toast.info('Still waiting', 'The server could not be reached yet.');
    else toast.success('Some entries sent', `${before - after} sent, ${after} still waiting.`);
  }

  async function addCategory() {
    try {
      await api('POST', '/categories', { body: { name: name.trim(), type } });
      setName('');
      await queryClient.invalidateQueries();
    } catch {
      // The API client already showed the reason in a toast.
    }
  }

  const discard = (key: string) =>
    Alert.alert('Delete this waiting entry?', 'It has not been saved on the server.', [
      { text: 'Keep', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: () => void queue.remove(key)
          .then(() => toast.info('Waiting entry deleted', 'It will not be sent.'))
          .catch((e: Error) => toast.error('Could not delete entry', e.message)),
      },
    ]);

  const logout = () =>
    Alert.alert('Sign out?', pending.length ? 'Waiting entries stay on this phone and send after you sign in again.' : '', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Sign out', onPress: () => void signOut() },
    ]);

  const last = backup.data?.lastSucceededAt;
  return (
    <Screen>
      <Caption>Server, security, categories and entries waiting to send.</Caption>

      <Card>
        <SectionHeader
          title="Waiting to send"
          detail={pending.length ? `${pending.length} ${pending.length === 1 ? 'entry' : 'entries'} on this phone` : 'Nothing waiting'}
        />
        {pending.map((p) => (
          <View key={p.key} style={styles.pendingBox}>
            <Body>{p.label}</Body>
            {p.error ? (
              <Banner icon="alert-circle-outline" tone="warning">{`Refused: ${p.error}`}</Banner>
            ) : (
              <Caption>Waiting for the server</Caption>
            )}
            <View style={styles.pendingActions}>
              {p.error ? (
                <Button
                  title="Try again"
                  kind="secondary"
                  compact
                  icon="refresh-outline"
                  style={{ flex: 1 }}
                  onPress={() => void queue.retry(p.key).then(sync).catch((e: Error) => toast.error('Could not retry', e.message))}
                />
              ) : null}
              <Button title="Delete" kind="danger" compact icon="trash-outline" style={{ flex: 1 }} onPress={() => discard(p.key)} />
            </View>
          </View>
        ))}
        {pending.length ? (
          <Button title="Send now" icon="cloud-upload-outline" busy={syncing} onPress={() => void sync()} />
        ) : (
          <Body muted>Offline entries will appear here until they reach the server.</Body>
        )}
      </Card>

      <Card>
        <Row
          leading={<IconBadge name="finger-print-outline" tone="accent" size={38} />}
          label="Lock with fingerprint or screen lock"
          detail={lockEnabled ? 'Required when you come back' : 'Not required'}
          right={
            <Switch
              value={lockEnabled}
              onValueChange={(v) => void update({ lockEnabled: v }).catch((e: Error) => toast.error('Lock not changed', e.message))}
              trackColor={{ false: colors.raisedHigh, true: colors.accentDim }}
              thumbColor={lockEnabled ? colors.onAccent : colors.textDim}
            />
          }
        />
        <Body muted>A phone without a screen lock cannot be locked by the app.</Body>
      </Card>

      <Card>
        <SectionHeader title="Categories" detail="Used for income and spending" />
        {categories.data?.length ? (
          <View style={styles.tags}>
            {categories.data.map((c) => (
              <Pill key={c.id} label={c.name} tone={c.type === 'INCOME' ? 'positive' : 'neutral'} />
            ))}
          </View>
        ) : (
          <Body muted>{categories.isLoading ? 'Loading categories…' : 'No categories yet.'}</Body>
        )}
        <Chips options={[{ value: 'EXPENSE', label: 'Expense' }, { value: 'INCOME', label: 'Income' }]} value={type} onChange={setType} />
        <Field label="New category" leadingIcon="pricetag-outline" value={name} onChangeText={setName} maxLength={100} placeholder="e.g. Groceries" />
        <Button title="Add category" kind="secondary" icon="add-circle-outline" disabled={!name.trim()} onPress={() => void addCategory()} />
      </Card>

      <Card>
        <SectionHeader title="Server" detail="Where your books live" />
        <Row leading={<IconBadge name="globe-outline" tone="info" size={34} />} label="Server address" detail={baseUrl} style={{ minHeight: 44, alignItems: 'flex-start' }} />
        <Row leading={<IconBadge name="mail-outline" tone="info" size={34} />} label="Signed in as" detail={email} style={{ minHeight: 44, alignItems: 'flex-start' }} />
        <Row
          leading={<IconBadge name="cloud-done-outline" tone={last ? 'accent' : 'warn'} size={34} />}
          label="Last backup"
          detail={last ? new Date(last).toLocaleString() : 'No successful backup recorded yet.'}
          style={{ minHeight: 44, alignItems: 'flex-start' }}
        />
        <Button title="Sign out" kind="secondary" icon="log-out-outline" onPress={logout} />
      </Card>
    </Screen>
  );
}

const styles = StyleSheet.create({
  pendingBox: { gap: space.s, backgroundColor: colors.raised, borderRadius: radius.md, borderWidth: 1, borderColor: colors.border, padding: space.m },
  pendingActions: { flexDirection: 'row', gap: space.s },
  tags: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
});
