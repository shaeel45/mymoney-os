import { router } from 'expo-router';
import { useAccounts } from '../../lib/queries';
import { AccountGroup } from '../../ui/account-list';
import { Body, Button, Screen, Status } from '../../ui/components';

export default function Wealth() {
  const accounts = useAccounts();
  const of = (kind: string) => accounts.data?.filter((a) => a.kind === kind) ?? [];
  return (
    <Screen onRefresh={() => void accounts.refetch()} refreshing={accounts.isRefetching}>
      <Status loading={accounts.isLoading} error={accounts.error} onRetry={() => void accounts.refetch()} />
      {accounts.data && (
        <>
          <AccountGroup title="Investments (amount put in)" accounts={of('INVESTMENT')} empty="No investments yet." />
          <AccountGroup title="Money lent" accounts={of('RECEIVABLE')} empty="Nobody owes you anything." />
          <AccountGroup title="Money borrowed" accounts={of('PAYABLE')} empty="You owe nothing." />
        </>
      )}
      <Body muted>Lend, repay or invest by adding a transfer to or from these accounts. Valuations and committees come in a later milestone.</Body>
      <Button title="New investment or person" kind="secondary" onPress={() => router.push({ pathname: '/new-account', params: { kind: 'RECEIVABLE' } })} />
      <Button title="Record a transfer" onPress={() => router.push({ pathname: '/add', params: { type: 'TRANSFER' } })} />
    </Screen>
  );
}
