import * as Crypto from 'expo-crypto';
import { useLocalSearchParams } from 'expo-router';
import { useRef, useState } from 'react';
import { Alert, View } from 'react-native';
import { api, queryClient } from '../../lib/client';
import { dayLabel } from '../../lib/dates';
import { useEntry } from '../../lib/queries';
import { Body, Button, Caption, Card, Field, IconBadge, Money, Pill, Row, Screen, SectionHeader, Status } from '../../ui/components';
import { space } from '../../ui/theme';
import { toast } from '../../ui/toast';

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
    } catch {
      // The API client already showed the reason in a toast.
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
        onPress: () =>
          void act(async () => {
            await api('POST', `/transactions/${id}/reverse`, { body: { reason: reason.trim() }, key: key.current });
            setReason('');
          }),
      },
    ]);

  const reversed = Boolean(e?.reversedById);

  return (
    <Screen>
      <Status loading={entry.isLoading} error={entry.error} onRetry={() => void entry.refetch()} />
      {e && (
        <>
          <Card tone={reversed ? 'warn' : 'default'}>
            <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: space.m }}>
              <IconBadge
                name={e.type === 'REVERSAL' ? 'swap-horizontal-outline' : e.type === 'INCOME' || e.type === 'OPENING' ? 'arrow-down-outline' : 'arrow-up-outline'}
                tone={reversed ? 'warn' : e.type === 'INCOME' || e.type === 'OPENING' ? 'accent' : 'danger'}
                size={42}
              />
              <View style={{ flex: 1, gap: 2 }}>
                <SectionHeader title={e.description} detail={`${e.type.toLowerCase()} · ${dayLabel(e.occurredOn)}${e.counterparty ? ` · ${e.counterparty}` : ''}`} />
              </View>
            </View>
            {reversed && (
              <Pill label="Reversed" tone="warning" icon="return-up-back-outline" />
            )}
            {e.lines.map((l, i) => (
              <Row
                key={i}
                label={l.accountName}
                detail={l.side === 'DEBIT' ? 'Debit' : 'Credit'}
                right={<Money value={l.amount} />}
                style={{ minHeight: 40 }}
              />
            ))}
            {reversed && <Caption>The original stays in history and its opposite entry stands in its place.</Caption>}
          </Card>

          <Card>
            <SectionHeader title="Notes" detail="Only notes can be changed on a posted entry" />
            <Field label="Notes" multiline maxLength={2000} value={notes ?? e.notes ?? ''} onChangeText={setNotes} placeholder="Why this entry was made…" />
            <Button
              title="Save notes"
              kind="secondary"
              icon="create-outline"
              busy={busy}
              disabled={notes === null}
              onPress={() =>
                void act(async () => {
                  await api('PATCH', `/transactions/${id}`, { body: { notes: notes || null } });
                  setNotes(null);
                })
              }
            />
          </Card>

          {e.type !== 'REVERSAL' && !e.reversedById && (
            <Card tone="danger">
              <SectionHeader title="Reverse entry" detail="Nothing is edited or deleted; an opposite entry is posted" />
              <Field label="Why reverse it?" value={reason} onChangeText={setReason} maxLength={180} placeholder="Entered twice, wrong amount…" />
              <Button title="Reverse entry" kind="danger" icon="return-up-back-outline" busy={busy} disabled={!reason.trim()} onPress={() => { if (!reason.trim()) return toast.info('Add a reason', 'Say why this entry is being reversed.'); confirmReverse(); }} />
            </Card>
          )}
        </>
      )}
    </Screen>
  );
}
