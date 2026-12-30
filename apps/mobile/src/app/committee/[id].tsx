import { useLocalSearchParams } from 'expo-router';
import { moneyAccounts } from '../../features/options';
import { api } from '../../lib/client';
import { dayLabel, today } from '../../lib/dates';
import { useGet, useRefs } from '../../lib/queries';
import type { Committee } from '../../lib/types';
import { ActionForm } from '../../ui/action-form';
import { Body, Card, Money, Row, Screen, Status, Title } from '../../ui/components';

export default function CommitteeDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const item = useGet<Committee>(`/committees/${id}`);
  const refs = useRefs();
  const c = item.data;

  return (
    <Screen onRefresh={() => void item.refetch()} refreshing={item.isRefetching}>
      <Status loading={item.isLoading} error={item.error} onRetry={() => void item.refetch()} />
      {c && (
        <>
          <Card>
            <Title>{c.name}</Title>
            <Body muted>{`${c.paidInstallments} of ${c.totalInstallments} paid · ${c.remainingInstallments} left`}</Body>
            <Row label="Installment" right={<Money value={c.installmentAmount} />} />
            <Row label="Paid so far" right={<Money value={c.contributed} />} />
            <Row label="Committee owes you" right={<Money value={c.owedToYou} />} />
            <Row label="You still owe" right={<Money value={c.youOwe} />} />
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
          <Card>
            <Title>Schedule</Title>
            {c.schedule.map((s) => (
              <Row key={s.number} label={`${s.number}. ${dayLabel(s.dueOn)}`} detail={s.paid ? (s.paidOn ? `Paid ${dayLabel(s.paidOn)}` : 'Paid before tracking') : 'Not paid'} />
            ))}
          </Card>
        </>
      )}
    </Screen>
  );
}
