import * as Crypto from 'expo-crypto';
import { useLocalSearchParams } from 'expo-router';
import { useRef, useState } from 'react';
import { Alert } from 'react-native';
import { api, queryClient } from '../../lib/client';
import { dayLabel } from '../../lib/dates';
import { useEntry } from '../../lib/queries';
import { Body, Button, Card, Field, Money, Row, Screen, Status, Title } from '../../ui/components';

export default function Transaction() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const entry = useEntry(id);
  const [notes, setNotes] = useState<string | null>(null);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const key = useRef(Crypto.randomUUID());
  const e = entry.data;

  async function act(work: () => Promise<unknown>) {
    setBusy(true);
    try {
      await work();
      await queryClient.invalidateQueries();
    } catch (err) {
      Alert.alert('Not done', (err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const confirmReverse = () =>
    Alert.alert('Reverse this entry?', 'The original stays in history and an opposite entry is added.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Reverse',
        style: 'destructive',
        onPress: () => void act(() => api('POST', `/transactions/${id}/reverse`, { body: { reason: reason.trim() }, key: key.current })),
      },
    ]);

  return (
    <Screen>
      <Status loading={entry.isLoading} error={entry.error} onRetry={() => void entry.refetch()} />
      {e && (
        <>
          <Card>
            <Title>{e.description}</Title>
            <Body muted>{`${e.type} · ${dayLabel(e.occurredOn)}${e.counterparty ? ` · ${e.counterparty}` : ''}`}</Body>
            {e.lines.map((l, i) => (
              <Row key={i} label={l.accountName} detail={l.side === 'DEBIT' ? 'Debit' : 'Credit'} right={<Money value={l.amount} />} />
            ))}
            {e.reversedById && <Body muted>This entry has been reversed.</Body>}
          </Card>
          <Card>
            <Field label="Notes" multiline maxLength={2000} value={notes ?? e.notes ?? ''} onChangeText={setNotes} />
            <Button
              title="Save notes"
              kind="secondary"
              busy={busy}
              disabled={notes === null}
              onPress={() => void act(async () => {
                await api('PATCH', `/transactions/${id}`, { body: { notes: notes || null } });
                setNotes(null);
              })}
            />
          </Card>
          {e.type !== 'REVERSAL' && !e.reversedById && (
            <Card>
              <Field label="Why reverse it?" value={reason} onChangeText={setReason} maxLength={180} />
              <Button title="Reverse entry" kind="danger" busy={busy} disabled={!reason.trim()} onPress={confirmReverse} />
            </Card>
          )}
        </>
      )}
    </Screen>
  );
}
