import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import type { FieldSpec } from '../../features/action';
import { moneyAccounts } from '../../features/options';
import { api } from '../../lib/client';
import { dayLabel, today } from '../../lib/dates';
import { useGet, useRefs } from '../../lib/queries';
import type { Investment } from '../../lib/types';
import { ActionForm } from '../../ui/action-form';
import { Banner, Body, Caption, Card, Chips, IconBadge, Money, Pill, Row, Screen, SectionHeader, Status } from '../../ui/components';
import { space } from '../../ui/theme';

type Action = 'contribute' | 'redeem' | 'income' | 'value';

export default function InvestmentDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const item = useGet<Investment>(`/investments/${id}`);
  const refs = useRefs();
  const [action, setAction] = useState<Action>('value');
  const v = item.data;

  const account: FieldSpec = { name: 'accountId', label: action === 'contribute' ? 'Paid from' : 'Received into', kind: 'choice', options: moneyAccounts(refs) };
  const date: FieldSpec = { name: 'occurredOn', label: 'Date', kind: 'date' };
  const forms: Record<Action, FieldSpec[]> = {
    contribute: [{ name: 'amount', label: 'Amount (Rs)', kind: 'money' }, account, date],
    redeem: [
      { name: 'proceeds', label: 'Money received (Rs)', kind: 'money' },
      { name: 'cost', label: 'Of your principal, how much is this (Rs)', kind: 'money' },
      account,
      date,
    ],
    income: [
      { name: 'amount', label: 'Amount (Rs)', kind: 'money' },
      { name: 'kind', label: 'It is', kind: 'choice', options: [{ value: 'PROFIT', label: 'Profit or dividend' }, { value: 'INTEREST', label: 'Interest' }] },
      account,
      date,
    ],
    value: [{ name: 'asOf', label: 'Value on date', kind: 'date' }, { name: 'value', label: 'What it is worth (Rs)', kind: 'money' }],
  };

  return (
    <Screen onRefresh={() => void item.refetch()} refreshing={item.isRefetching}>
      <Status loading={item.isLoading} error={item.error} onRetry={() => void item.refetch()} />
      {v && (
        <Card tone="accent">
          <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: space.m }}>
            <IconBadge name="trending-up-outline" tone="info" size={42} />
            <View style={{ flex: 1, gap: 2 }}>
              <SectionHeader title={v.name} detail={`${v.category || 'Investment'}${v.maturityOn ? ` · matures ${dayLabel(v.maturityOn)}` : ''}`} />
            </View>
            {v.compliance !== 'UNSPECIFIED' && (
              <Pill label={v.compliance === 'SHARIAH' ? 'Shariah' : 'Conventional'} tone={v.compliance === 'SHARIAH' ? 'positive' : 'neutral'} />
            )}
          </View>
          <View style={{ gap: 2 }}>
            <Caption>CURRENT VALUE</Caption>
            <Money value={v.value} size={32} weight="700" />
          </View>
          <Row label="Principal still invested" right={<Money value={v.bookValue} />} />
          <Row
            label="Unrealized gain or loss"
            detail={v.valuedOn ? `Valued ${dayLabel(v.valuedOn)}` : 'No value entered yet'}
            right={<Money value={v.unrealized} tone={v.unrealized.startsWith('-') ? 'bad' : v.unrealized === '0.00' ? undefined : 'good'} />}
          />
          <Row label="Realized gain or loss" right={<Money value={v.realized} />} />
          <Row label="Profit received" right={<Money value={v.profitReceived} />} />
          <Row label="Interest received" right={<Money value={v.interestReceived} />} />
          <Row label="Total put in" right={<Money value={v.invested} />} />
          <Row label="Total taken out" right={<Money value={v.withdrawn} />} />
          {v.valuationStale && <Banner icon="alert-circle-outline" tone="warning">Money has moved since the last valuation. Enter a new value.</Banner>}
          <Body muted>Unrealized gain or loss is shown for information only and is never posted to your ledger.</Body>
        </Card>
      )}
      <Card>
        <SectionHeader title="Make a change" detail="Pick what happened" />
        <Chips options={[{ value: 'value', label: 'Update value' }, { value: 'contribute', label: 'Add money' }, { value: 'redeem', label: 'Withdraw' }, { value: 'income', label: 'Profit received' }]} value={action} onChange={setAction} />
      </Card>
      <ActionForm
        key={action}
        button="Save"
        initial={action === 'value' ? { asOf: today() } : { occurredOn: today() }}
        fields={forms[action]}
        submit={(body, key) =>
          action === 'value' ? api('PUT', `/investments/${id}/valuations`, { body }) : api('POST', `/investments/${id}/${action}`, { body, key })
        }
      />
    </Screen>
  );
}
