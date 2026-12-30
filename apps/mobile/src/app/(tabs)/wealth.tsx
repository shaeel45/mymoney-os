import { router } from 'expo-router';
import { dayLabel } from '../../lib/dates';
import { useGet } from '../../lib/queries';
import type { Committee, Investment, Person } from '../../lib/types';
import { Body, Button, Card, Money, Row, Screen, Status, Title } from '../../ui/components';

export default function Wealth() {
  const investments = useGet<Investment[]>('/investments');
  const committees = useGet<Committee[]>('/committees');
  const people = useGet<Person[]>('/people');
  const queries = [investments, committees, people];
  const reload = () => queries.forEach((q) => void q.refetch());

  return (
    <Screen onRefresh={reload} refreshing={queries.some((q) => q.isRefetching)}>
      <Status loading={queries.some((q) => q.isLoading)} error={queries.find((q) => q.error)?.error} onRetry={reload} />
      <Card>
        <Title>Investments</Title>
        {investments.data?.map((i) => (
          <Row key={i.id} label={i.name} detail={i.category} right={<Money value={i.value} />} onPress={() => router.push({ pathname: '/investment/[id]', params: { id: i.id } })} />
        ))}
        {investments.data?.length === 0 && <Body muted>No investments yet.</Body>}
        <Button title="New investment" kind="secondary" onPress={() => router.push({ pathname: '/create', params: { what: 'investment' } })} />
      </Card>
      <Card>
        <Title>Committees</Title>
        {committees.data?.map((c) => (
          <Row
            key={c.id}
            label={c.name}
            detail={`${c.paidInstallments}/${c.totalInstallments} paid${c.next ? ` · next ${dayLabel(c.next.dueOn)}` : ''}`}
            right={<Money value={c.installmentAmount} />}
            onPress={() => router.push({ pathname: '/committee/[id]', params: { id: c.id } })}
          />
        ))}
        {committees.data?.length === 0 && <Body muted>No committees yet.</Body>}
        <Button title="New committee" kind="secondary" onPress={() => router.push({ pathname: '/create', params: { what: 'committee' } })} />
      </Card>
      <Card>
        <Title>People</Title>
        {people.data?.map((p) => (
          <Row
            key={p.id}
            label={p.name}
            detail={p.youOwe !== '0.00' ? 'You owe' : 'Owes you'}
            right={<Money value={p.youOwe !== '0.00' ? p.youOwe : p.owesYou} tone={p.youOwe !== '0.00' ? 'bad' : 'good'} />}
            onPress={() => router.push({ pathname: '/person/[id]', params: { id: p.id } })}
          />
        ))}
        {people.data?.length === 0 && <Body muted>Nobody added yet.</Body>}
        <Button title="New person" kind="secondary" onPress={() => router.push({ pathname: '/create', params: { what: 'person' } })} />
      </Card>
    </Screen>
  );
}
