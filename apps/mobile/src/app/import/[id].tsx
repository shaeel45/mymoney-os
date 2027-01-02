import * as Crypto from 'expo-crypto';
import { router, useLocalSearchParams } from 'expo-router';
import { useRef, useState } from 'react';
import { Alert, FlatList, Modal, Switch, View } from 'react-native';
import { columnOptions, rowState, saveAll, withAmountMode, type ImportRow, type ImportView, type Mapping, type Progress } from '../../features/import';
import { categories } from '../../features/options';
import { ApiError, RetryableError, SessionError } from '../../lib/api';
import { api, queryClient } from '../../lib/client';
import { dayLabel } from '../../lib/dates';
import { useGet, useRefs } from '../../lib/queries';
import {
  Banner,
  Body,
  Button,
  Caption,
  Card,
  Chips,
  Divider,
  IconBadge,
  Money,
  Pill,
  Row,
  Screen,
  SectionHeader,
  Status,
  Title,
} from '../../ui/components';
import { colors, space } from '../../ui/theme';
import { toast } from '../../ui/toast';

function MappingEditor({ view, onRead }: { view: ImportView; onRead: (m: Mapping) => Promise<void> }) {
  const [mapping, setMapping] = useState(view.mapping);
  const [busy, setBusy] = useState(false);
  const columns = columnOptions(view.mapping, view.sample);
  const optional = [{ value: '', label: 'None' }, ...columns];
  const two = mapping.amount === undefined;
  const set = (patch: Partial<Mapping>) => setMapping((m) => ({ ...m, ...patch }));
  const pick = (label: string, value: number | undefined, onChange: (v: number) => void) => (
    <Chips label={label} options={columns} value={String(value ?? '')} onChange={(v) => onChange(Number(v))} />
  );

  return (
    <Card>
      <SectionHeader title="Check the columns" detail="Tell the app which column holds what" />
      <View style={{ gap: 4, backgroundColor: colors.raised, borderRadius: 12, padding: space.m }}>
        {view.sample.slice(mapping.headerRow, mapping.headerRow + 4).map((r, i) => (
          <Body key={i} muted={i > 0} style={{ fontSize: 12.5, lineHeight: 18 }}>{r.join('  |  ')}</Body>
        ))}
      </View>
      {pick('Date', mapping.date, (date) => set({ date }))}
      {pick('Description', mapping.description[0], (d) => set({ description: [d] }))}
      <Chips label="Amounts are in" options={[{ value: 'one', label: 'One column' }, { value: 'two', label: 'Separate out and in' }]} value={two ? 'two' : 'one'} onChange={(v) => setMapping((m) => withAmountMode(m, v))} />
      {two ? (
        <>
          {pick('Money out (debit)', mapping.debit, (debit) => set({ debit }))}
          {pick('Money in (credit)', mapping.credit, (credit) => set({ credit }))}
        </>
      ) : (
        <>
          {pick('Amount', mapping.amount, (amount) => set({ amount }))}
          <Row
            label="Money out is shown as positive"
            right={
              <Switch
                value={mapping.invertSign}
                onValueChange={(invertSign) => set({ invertSign })}
                trackColor={{ false: colors.raisedHigh, true: colors.accentDim }}
                thumbColor={mapping.invertSign ? colors.onAccent : colors.textDim}
              />
            }
          />
        </>
      )}
      <Chips label="Balance column" options={optional} value={String(mapping.balance ?? '')} onChange={(v) => set({ balance: v === '' ? undefined : Number(v) })} />
      <Chips label="Dates like 03/04/2025 mean" options={[{ value: 'DMY', label: '3 April' }, { value: 'MDY', label: '4 March' }]} value={mapping.dateOrder} onChange={(dateOrder) => set({ dateOrder })} />
      <Button
        title="Read the file"
        icon="reader-outline"
        busy={busy}
        onPress={() => {
          setBusy(true);
          void onRead(mapping).finally(() => setBusy(false));
        }}
      />
    </Card>
  );
}

export default function ImportReview() {
  const { id, seen } = useLocalSearchParams<{ id: string; seen?: string }>();
  const view = useGet<ImportView>(`/imports/${id}`);
  const refs = useRefs().filter((r) => !r.archived);
  const [editing, setEditing] = useState<ImportRow | null>(null);
  const [remap, setRemap] = useState(false);
  const [progress, setProgress] = useState('');
  const [busy, setBusy] = useState(false);
  const openingKey = useRef(Crypto.randomUUID());
  const v = view.data;

  async function act(work: () => Promise<unknown>) {
    setBusy(true);
    try {
      await work();
    } catch (e) {
      // API refusals are already toasted by the client; only local errors need telling.
      if (!(e instanceof ApiError || e instanceof RetryableError || e instanceof SessionError)) {
        toast.error('Not done', (e as Error).message);
      }
    } finally {
      // Some rows may have been saved even if a later step failed.
      await queryClient.invalidateQueries();
      setProgress('');
      setBusy(false);
    }
  }

  const assign = (body: object) => act(() => api('PATCH', `/imports/${id}/rows`, { body, timeoutMs: 60_000 }));

  const save = () =>
    act(async () => {
      const result = await saveAll(
        () => api<Progress>('POST', `/imports/${id}/confirm`, { timeoutMs: 120_000, silent: true }),
        (done, remaining) => setProgress(`${done} saved, ${remaining} to go`),
      );
      const problems = result.failed.map((f) => `Line ${f.line}: ${f.reason}`).slice(0, 8).join('\n');
      toast.success(`${result.done} rows saved`, problems || 'Now compare the balance with your statement.');
      if (result.failed.length) toast.error('Some lines need attention', `${result.failed.length} could not be saved.`);
    });

  const undo = () =>
    Alert.alert('Undo this import?', 'Everything it posted is reversed. Entries you made yourself stay.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Undo',
        style: 'destructive',
        onPress: () =>
          void act(async () => {
            let remaining = 1;
            while (remaining > 0) {
              ({ remaining } = await api<{ remaining: number }>('POST', `/imports/${id}/undo`, { timeoutMs: 120_000, silent: true }));
              setProgress(`${remaining} left to reverse`);
            }
            toast.success('Import undone', 'Everything it posted has been reversed.');
          }),
      },
    ]);

  if (!v) {
    return (
      <Screen>
        <Status loading={view.isLoading} error={view.error} onRetry={() => void view.refetch()} />
      </Screen>
    );
  }

  const read = (mapping: Mapping) =>
    act(async () => {
      await api('PUT', `/imports/${id}/mapping`, { body: mapping, timeoutMs: 120_000 });
      setRemap(false);
    });

  if (!v.rows.length || remap) {
    return (
      <Screen>
        {seen ? <Banner icon="copy-outline" tone="info">This exact file was uploaded before. Lines already imported will be skipped.</Banner> : null}
        <MappingEditor view={v} onRead={read} />
      </Screen>
    );
  }

  const s = v.summary;
  const ownAccounts = refs
    .filter((r) => (r.type === 'ASSET' || r.type === 'LIABILITY') && r.kind !== 'COMMITTEE' && r.id !== v.accountId)
    .map((r) => ({ value: r.id, label: r.name }));
  const name = (row: ImportRow) => refs.find((r) => r.id === (row.categoryId ?? row.otherAccountId))?.name;
  const editingMoneyIn = editing?.amount && !editing.amount.startsWith('-');

  const header = (
    <View style={{ gap: space.m, marginBottom: space.s }}>
      <Card tone={s.saved > 0 ? 'accent' : 'default'}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.m }}>
          <IconBadge name="document-text-outline" tone="info" size={42} />
          <View style={{ flex: 1, gap: 2 }}>
            <SectionHeader title={v.accountName} detail={v.fileName} />
          </View>
        </View>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.s }}>
          <Pill label={`${s.toImport} to import`} tone="info" />
          <Pill label={`${s.toLink} match your entries`} tone="neutral" />
          <Pill label={`${s.saved} saved`} tone={s.saved > 0 ? 'positive' : 'neutral'} />
        </View>
        <Caption>{`${s.duplicates} already imported · ${s.beforeCutoff} before opening balance · ${s.unreadable} unreadable`}</Caption>
        {v.openingDate && <Caption>{`Opening balance as of ${dayLabel(v.openingDate)}: earlier lines are left out.`}</Caption>}
      </Card>

      {v.suggestedOpening && (
        <Card tone="warn">
          <SectionHeader title="Opening balance" detail="Found in the file" />
          <Body muted>{`The file’s balance column shows this at the end of ${dayLabel(v.suggestedOpening.asOf)}. Check it on the statement first.`}</Body>
          <Money value={v.suggestedOpening.amount} size={26} weight="700" />
          {v.suggestedOpening.amount.startsWith('-') || v.suggestedOpening.amount === '0.00' ? (
            <Body muted>No opening balance can be set from this figure. Save the rows, then reconcile.</Body>
          ) : (
            <Button
              title="Use as opening balance"
              kind="secondary"
              icon="checkmark-circle-outline"
              busy={busy}
              onPress={() =>
                void act(async () => {
                  await api('POST', `/accounts/${v.accountId}/opening-balance`, {
                    body: { amount: v.suggestedOpening!.amount, occurredOn: v.suggestedOpening!.asOf },
                    key: openingKey.current,
                  });
                  // Re-reading is only possible before anything was saved.
                  if (s.saved === 0) await api('PUT', `/imports/${id}/mapping`, { body: v.mapping, timeoutMs: 120_000 });
                })
              }
            />
          )}
        </Card>
      )}

      {s.needCategory > 0 && (
        <Card>
          <SectionHeader title={`${s.needCategory} rows need a category`} detail="Tap a row below, or assign the rest at once" />
          <Chips label="Remaining money out" options={categories(refs, 'EXPENSE')} value="" onChange={(categoryId) => void assign({ scope: 'ALL_UNASSIGNED_OUT', categoryId })} />
          <Chips label="Remaining money in" options={categories(refs, 'INCOME')} value="" onChange={(categoryId) => void assign({ scope: 'ALL_UNASSIGNED_IN', categoryId })} />
        </Card>
      )}

      {progress ? (
        <Card style={{ paddingVertical: space.m, gap: space.s }}>
          <Body>{progress}</Body>
          <Caption>Keep this screen open while rows are saved.</Caption>
        </Card>
      ) : null}

      {s.toImport + s.toLink > 0 && (
        <Button title={`Save ${s.toImport + s.toLink} rows`} icon="cloud-upload-outline" busy={busy} disabled={s.needCategory > 0} onPress={() => void save()} />
      )}
      {s.needCategory > 0 && <Caption>Give every row a category before saving.</Caption>}
      <View style={{ flexDirection: 'row', gap: space.s }}>
        {s.saved === 0 && <Button title="Change columns" kind="secondary" compact style={{ flex: 1 }} onPress={() => setRemap(true)} />}
        {s.saved === 0 && (
          <Button
            title="Discard"
            kind="secondary"
            compact
            style={{ flex: 1 }}
            busy={busy}
            onPress={() => void act(async () => { await api('DELETE', `/imports/${id}`); router.back(); })}
          />
        )}
      </View>
      {s.saved > 0 && v.statementClosing && (
        <Button
          title="Compare with statement balance"
          kind="secondary"
          icon="shield-checkmark-outline"
          busy={busy}
          onPress={() =>
            void act(async () => {
              await api('POST', '/reconciliations', { body: { accountId: v.accountId, asOf: v.statementClosing!.asOf, statementBalance: v.statementClosing!.amount } });
              router.push({ pathname: '/reconcile/[id]', params: { id: v.accountId } });
            })
          }
        />
      )}
      {s.saved > 0 && <Button title="Undo this import" kind="danger" icon="return-up-back-outline" busy={busy} onPress={undo} />}

      <SectionHeader title="Rows" detail={s.toImport + s.toLink > 0 ? 'Tap a row to choose its category' : 'Nothing left to import'} />
    </View>
  );

  return (
    <>
      <FlatList
        style={{ flex: 1, backgroundColor: colors.bg }}
        contentContainerStyle={{ padding: space.l, paddingBottom: 80 }}
        data={v.rows}
        keyExtractor={(r) => r.id}
        keyboardShouldPersistTaps="handled"
        ListHeaderComponent={header}
        ItemSeparatorComponent={() => <Divider />}
        renderItem={({ item }) => (
          <View style={{ opacity: item.decision === 'SKIP' || item.status === 'DUPLICATE' ? 0.55 : 1 }}>
            <Row
              label={item.description}
              detail={`${item.date ? dayLabel(item.date) : `Line ${item.line}`} · ${name(item) ? `${name(item)} · ` : ''}${rowState(item)}`}
              right={
                <View style={{ alignItems: 'flex-end', gap: 4 }}>
                  {item.amount ? <Money value={item.amount} size={14} tone={item.amount.startsWith('-') ? 'bad' : 'good'} /> : null}
                  {item.saved ? <Pill label="Saved" tone="positive" /> : item.status === 'INVALID' ? <Pill label="Unreadable" tone="warning" /> : null}
                </View>
              }
              onPress={item.saved || item.status === 'INVALID' || item.status === 'BEFORE_CUTOFF' ? undefined : () => setEditing(item)}
              chevron={!(item.saved || item.status === 'INVALID' || item.status === 'BEFORE_CUTOFF')}
            />
          </View>
        )}
      />
      <Modal visible={Boolean(editing)} animationType="slide" onRequestClose={() => setEditing(null)}>
        {editing && (
          <Screen contentStyle={{ gap: space.m }}>
            <Title>{editing.description}</Title>
            {editing.amount && <Money value={editing.amount} size={26} weight="700" />}
            {editing.note && <Body muted>{editing.note}</Body>}
            {editing.matchEntryId && (
              <Button title="It is the same payment: link it" kind="secondary" icon="link-outline" onPress={() => { void assign({ scope: 'ONE', rowId: editing.id, decision: 'LINK' }); setEditing(null); }} />
            )}
            <Chips
              label={editingMoneyIn ? 'Income category, or an expense category for a refund' : 'Expense category'}
              options={[...(editingMoneyIn ? categories(refs, 'INCOME') : []), ...categories(refs, 'EXPENSE')]}
              value={editing.categoryId ?? ''}
              onChange={(categoryId) => setEditing({ ...editing, categoryId, otherAccountId: null })}
            />
            <Chips
              label={editingMoneyIn ? 'Or a transfer from your account' : 'Or a transfer to your account'}
              options={ownAccounts}
              value={editing.otherAccountId ?? ''}
              onChange={(otherAccountId) => setEditing({ ...editing, otherAccountId, categoryId: null })}
            />
            {[['ONE', 'Import this row'], ['SAME_DESCRIPTION', 'Apply to all with this description']].map(([scope, title]) => (
              <Button
                key={scope}
                title={title}
                kind={scope === 'ONE' ? 'primary' : 'secondary'}
                disabled={!editing.categoryId && !editing.otherAccountId}
                onPress={() => {
                  void assign({
                    scope,
                    rowId: editing.id,
                    decision: 'IMPORT',
                    ...(editing.categoryId ? { categoryId: editing.categoryId } : { otherAccountId: editing.otherAccountId }),
                  });
                  setEditing(null);
                }}
              />
            ))}
            <Button title="Skip this row" kind="secondary" icon="play-skip-forward-outline" onPress={() => { void assign({ scope: 'ONE', rowId: editing.id, decision: 'SKIP' }); setEditing(null); }} />
            <Button title="Close" kind="ghost" onPress={() => setEditing(null)} />
          </Screen>
        )}
      </Modal>
    </>
  );
}
