import { router } from 'expo-router';
import { View } from 'react-native';
import { dayLabel } from '../../lib/dates';
import { useGet } from '../../lib/queries';
import type { Committee, Investment, Person } from '../../lib/types';
import { Body, Button, Card, EmptyState, IconBadge, Money, PageHeader, ProgressBar, Row, Screen, SectionHeader, Status } from '../../ui/components';
import { space } from '../../ui/theme';

export default function Wealth() {
  const investments = useGet<Investment[]>('/investments');
  const committees = useGet<Committee[]>('/committees');
  const people = useGet<Person[]>('/people');
  const queries = [investments, committees, people];
  const reload = () => queries.forEach((q) => void q.refetch());

  return (
    <Screen topInset onRefresh={reload} refreshing={queries.some((q) => q.isRefetching)}>
      <PageHeader title="Wealth" subtitle="Investments, committees and people" />
      <Status loading={queries.some((q) => q.isLoading)} error={queries.find((q) => q.error)?.error} onRetry={reload} />

      <Card padded={false} style={{ paddingHorizontal: space.l, paddingVertical: space.s }}>
        <SectionHeader title="Investments" detail="Current value and unrealized changes" />
        {investments.data?.map((i) => (
          <Row
            key={i.id}
            leading={<IconBadge name="trending-up-outline" tone="info" size={34} />}
            label={i.name}
            detail={i.category || 'Investment'}
            right={<Money value={i.value} />}
            onPress={() => router.push({ pathname: '/investment/[id]', params: { id: i.id } })}
          />
        ))}
        {investments.data?.length === 0 && <EmptyState icon="trending-up-outline" title="No investments yet" message="Track certificates, funds, gold and more at what they are worth." />}
        <Button
          title="New investment"
          kind="secondary"
          compact
          icon="add-outline"
          onPress={() => router.push({ pathname: '/create', params: { what: 'investment' } })}
          style={{ marginTop: space.s }}
        />
      </Card>

      <Card padded={false} style={{ paddingHorizontal: space.l, paddingVertical: space.s }}>
        <SectionHeader title="Committees" detail="Installments paid and upcoming" />
        {committees.data?.map((c) => (
          <View key={c.id}>
            <Row
              leading={<IconBadge name="people-outline" tone="accent" size={34} />}
              label={c.name}
              detail={`${c.paidInstallments}/${c.totalInstallments} paid${c.next ? ` · next ${dayLabel(c.next.dueOn)}` : ''}`}
              right={<Money value={c.installmentAmount} />}
              onPress={() => router.push({ pathname: '/committee/[id]', params: { id: c.id } })}
            />
            <ProgressBar value={(c.paidInstallments / Math.max(1, c.totalInstallments)) * 100} height={5} />
          </View>
        ))}
        {committees.data?.length === 0 && <EmptyState icon="people-outline" title="No committees yet" message="Keep the schedule, paid installments and payout in one place." />}
        <Button
          title="New committee"
          kind="secondary"
          compact
          icon="add-outline"
          onPress={() => router.push({ pathname: '/create', params: { what: 'committee' } })}
          style={{ marginTop: space.s }}
        />
      </Card>

      <Card padded={false} style={{ paddingHorizontal: space.l, paddingVertical: space.s }}>
        <SectionHeader title="People" detail="Who owes you and who you owe" />
        {people.data?.map((p) => (
          <Row
            key={p.id}
            leading={<IconBadge name="person-outline" tone={p.youOwe !== '0.00' ? 'danger' : 'accent'} size={34} />}
            label={p.name}
            detail={p.youOwe !== '0.00' ? 'You owe' : 'Owes you'}
            right={<Money value={p.youOwe !== '0.00' ? p.youOwe : p.owesYou} tone={p.youOwe !== '0.00' ? 'bad' : 'good'} />}
            onPress={() => router.push({ pathname: '/person/[id]', params: { id: p.id } })}
          />
        ))}
        {people.data?.length === 0 && <EmptyState icon="person-outline" title="Nobody added yet" message="Track lending and borrowing with people you know." />}
        <Button
          title="New person"
          kind="secondary"
          compact
          icon="add-outline"
          onPress={() => router.push({ pathname: '/create', params: { what: 'person' } })}
          style={{ marginTop: space.s }}
        />
      </Card>
      {queries.every((q) => q.data?.length === 0) && <Body muted>Your wealth records will appear here as you add them.</Body>}
    </Screen>
  );
}
