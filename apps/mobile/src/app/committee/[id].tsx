import { useLocalSearchParams } from 'expo-router';
import { View } from 'react-native';
import { moneyAccounts } from '../../features/options';
import { api } from '../../lib/client';
import { dayLabel, today } from '../../lib/dates';
import { useGet, useRefs } from '../../lib/queries';
import type { Committee } from '../../lib/types';
import { ActionForm } from '../../ui/action-form';
import { Body, Card, IconBadge, Money, Pill, ProgressBar, Row, Screen, SectionHeader, Status } from '../../ui/components';
import { space } from '../../ui/theme';

export default function CommitteeDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const item = useGet<Committee>(`/committees/${id}`);
  const refs = useRefs();
  const c = item.data;
  const progress = c ? (c.paidInstallments / Math.max(1, c.totalInstallments)) * 100 : 0;

  return (
    <Screen onRefresh={() => void item.refetch()} refreshing={item.isRefetching}>
      <Status loading={item.isLoading} error={item.error} onRetry={() => void item.refetch()} />
      {c && (
        <>
          <Card tone="accent">
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.m }}>
              <IconBadge name="people-outline" tone="accent" size={42} />
              <View style={{ flex: 1 }}>
                <SectionHeader title={c.name} detail={`${c.paidInstallments} of ${c.totalInstallments} paid · ${c.remainingInstallments} left`} />
              </View>
              <Pill label={c.payoutReceived ? 'Payout received' : 'Paying in'} tone={c.payoutReceived ? 'positive' : 'info'} />
            </View>
            <ProgressBar value={progress} height={9} />
            <Row label="Installment" right={<Money value={c.installmentAmount} />} />
            <Row label="Paid so far" right={<Money value={c.contributed} />} />
            <Row label="Committee owes you" right={<Money value={c.owedToYou} tone={c.owedToYou !== '0.00' ? 'good' : undefined} />} />
            <Row label="You still owe" right={<Money value={c.youOwe} tone={c.youOwe !== '0.00' ? 'bad' : undefined} />} />
            <Row
              label={c.payoutReceived ? 'Payout received' : 'Expected payout'}
              detail={c.actualPayoutOn ? dayLabel(c.actualPayoutOn) : c.expectedPayoutOn ? dayLabel(c.expectedPayoutOn) : undefined}
              right={<Money value={c.actualPayout ?? c.expectedPayout} />}
            />
          </Card>

          {c.next && (
            <ActionForm
              key={c.next.number}
              title={`Installment ${c.next.number}, due ${dayLabel(c.next.dueOn)}`}
              button="Mark paid"
              initial={{ occurredOn: today() }}
              fields={[
                { name: 'accountId', label: 'Paid from', kind: 'choice', options: moneyAccounts(refs) },
                { name: 'occurredOn', label: 'Date', kind: 'date' },
              ]}
              submit={(body, key) => api('POST', `/committees/${id}/installments`, { body: { ...body, number: c.next!.number }, key })}
            />
          )}

          {!c.payoutReceived && (
            <ActionForm
              title="I received the payout"
              button="Record payout"
              initial={{ occurredOn: today() }}
              fields={[
                { name: 'amount', label: 'Amount received (Rs)', kind: 'money' },
                { name: 'accountId', label: 'Received into', kind: 'choice', options: moneyAccounts(refs) },
                { name: 'occurredOn', label: 'Date', kind: 'date' },
              ]}
              submit={(body, key) => api('POST', `/committees/${id}/payout`, { body, key })}
            />
          )}

          <Card padded={false} style={{ paddingHorizontal: space.l, paddingVertical: space.s }}>
            <SectionHeader title="Schedule" detail="Each installment as it falls due" />
            {c.schedule.map((s) => (
              <Row
                key={s.number}
                leading={<IconBadge name={s.paid ? 'checkmark-circle-outline' : 'ellipse-outline'} tone={s.paid ? 'accent' : 'neutral'} size={30} />}
                label={`${s.number}. ${dayLabel(s.dueOn)}`}
                detail={s.paid ? (s.paidOn ? `Paid ${dayLabel(s.paidOn)}` : 'Paid before tracking') : 'Not paid'}
                right={s.paid ? <Pill label="Paid" tone="positive" /> : undefined}
                style={{ minHeight: 42 }}
              />
            ))}
          </Card>
        </>
      )}
    </Screen>
  );
}
