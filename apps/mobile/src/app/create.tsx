import { router, useLocalSearchParams } from 'expo-router';
import { api } from '../lib/client';
import { today } from '../lib/dates';
import { ActionForm } from '../ui/action-form';
import { Banner, Screen } from '../ui/components';

const FREQUENCIES = [{ value: 'MONTHLY', label: 'Monthly' }, { value: 'WEEKLY', label: 'Weekly' }];

export default function Create() {
  const { what } = useLocalSearchParams<{ what?: string }>();
  const done = () => router.back();

  if (what === 'committee') {
    return (
      <Screen>
        <ActionForm
          title="New committee"
          button="Create committee"
          onDone={done}
          initial={{ frequency: 'MONTHLY', startOn: today(), paidBefore: '0' }}
          fields={[
            { name: 'name', label: 'Name', kind: 'text' },
            { name: 'installmentAmount', label: 'Each installment (Rs)', kind: 'money' },
            { name: 'totalInstallments', label: 'Number of installments', kind: 'number' },
            { name: 'frequency', label: 'Frequency', kind: 'choice', options: FREQUENCIES },
            { name: 'startOn', label: 'First installment date', kind: 'date' },
            { name: 'expectedPayout', label: 'Expected payout (Rs)', kind: 'money' },
            { name: 'expectedPayoutOn', label: 'Expected payout date', kind: 'date', optional: true },
            { name: 'paidBefore', label: 'Installments already paid before today', kind: 'number' },
            { name: 'payoutBefore', label: 'I already received the payout', kind: 'switch' },
          ]}
          submit={(body) => api('POST', '/committees', { body })}
        />
        <Banner icon="information-circle-outline" tone="info">
          Installments already paid are entered as an opening position. No money moves out of your accounts for them.
        </Banner>
      </Screen>
    );
  }
  if (what === 'investment') {
    return (
      <Screen>
        <ActionForm
          title="New investment"
          button="Create investment"
          onDone={done}
          initial={{ compliance: 'UNSPECIFIED' }}
          fields={[
            { name: 'name', label: 'Name', kind: 'text' },
            { name: 'category', label: 'Kind (mutual fund, certificate, gold…)', kind: 'text', optional: true },
            { name: 'compliance', label: 'Your classification', kind: 'choice', options: [{ value: 'SHARIAH', label: 'Shariah compliant' }, { value: 'CONVENTIONAL', label: 'Conventional' }, { value: 'UNSPECIFIED', label: 'Not set' }] },
            { name: 'maturityOn', label: 'Maturity date', kind: 'date', optional: true },
          ]}
          submit={(body) => api('POST', '/investments', { body })}
        />
        <Banner icon="information-circle-outline" tone="info">
          The classification is your own label. The app makes no religious ruling.
        </Banner>
      </Screen>
    );
  }
  return (
    <Screen>
      <ActionForm title="New person" button="Create person" onDone={done} fields={[{ name: 'name', label: 'Name', kind: 'text' }]} submit={(body) => api('POST', '/people', { body })} />
      <Banner icon="information-circle-outline" tone="info">
        Track money lent, borrowed and repaid with this person.
      </Banner>
    </Screen>
  );
}
