import { useLocalSearchParams } from 'expo-router';
import { moneyAccounts } from '../../features/options';
import { api } from '../../lib/client';
import { today } from '../../lib/dates';
import { useGet, useRefs } from '../../lib/queries';
import type { Entry, Person } from '../../lib/types';
import { ActionForm } from '../../ui/action-form';
import { Body, Card, Money, Row, Screen, Status, Title } from '../../ui/components';
import { EntryRow } from '../../ui/entry-row';

export default function PersonDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const item = useGet<Person & { entries: Entry[] }>(`/people/${id}`);
  const refs = useRefs();
  const p = item.data;

  return (
    <Screen onRefresh={() => void item.refetch()} refreshing={item.isRefetching}>
      <Status loading={item.isLoading} error={item.error} onRetry={() => void item.refetch()} />
      {p && (
        <>
          <Card>
            <Title>{p.name}</Title>
            <Row label="Owes you" right={<Money value={p.owesYou} tone="good" />} />
            <Row label="You owe" right={<Money value={p.youOwe} tone="bad" />} />
          </Card>
          <ActionForm
            title="Money between you"
            button="Save"
            initial={{ action: 'LEND', occurredOn: today() }}
            fields={[
              { name: 'action', label: 'What happened', kind: 'choice', options: [{ value: 'LEND', label: 'I lent' }, { value: 'RECEIVE_REPAYMENT', label: 'They repaid me' }, { value: 'BORROW', label: 'I borrowed' }, { value: 'REPAY', label: 'I repaid' }] },
              { name: 'amount', label: 'Amount (Rs)', kind: 'money' },
              { name: 'accountId', label: 'Account', kind: 'choice', options: moneyAccounts(refs) },
              { name: 'occurredOn', label: 'Date', kind: 'date' },
            ]}
            submit={(body, key) => api('POST', `/people/${id}/actions`, { body, key })}
          />
          <ActionForm
            key={`${p.lentDueOn}-${p.borrowedDueOn}`}
            title="Due dates"
            button="Save dates"
            initial={{ lentDueOn: p.lentDueOn ?? '', borrowedDueOn: p.borrowedDueOn ?? '' }}
            fields={[
              { name: 'lentDueOn', label: 'They should repay by', kind: 'date', optional: true },
              { name: 'borrowedDueOn', label: 'I should repay by', kind: 'date', optional: true },
            ]}
            submit={(body) => api('PATCH', `/people/${id}`, { body: { lentDueOn: body.lentDueOn ?? null, borrowedDueOn: body.borrowedDueOn ?? null } })}
          />
          <Card>
            <Title>History</Title>
            {p.entries.map((e) => <EntryRow key={e.id} entry={e} />)}
            {!p.entries.length && <Body muted>Nothing recorded yet.</Body>}
          </Card>
          <Body muted>A gift or payment that will not be repaid is an ordinary expense: add it with + and enter this name.</Body>
        </>
      )}
    </Screen>
  );
}
