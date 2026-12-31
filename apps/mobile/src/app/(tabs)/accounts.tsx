import { router } from 'expo-router';
import { useAccounts } from '../../lib/queries';
import { AccountGroup } from '../../ui/account-list';
import { Button, Screen, Status } from '../../ui/components';

const GROUPS = [
  { title: 'Banks', kinds: ['BANK'] },
  { title: 'Wallets', kinds: ['WALLET'] },
  { title: 'Cash', kinds: ['CASH'] },
  { title: 'Other', kinds: ['CUSTOM'] },
];

export default function Accounts() {
  const accounts = useAccounts();
  return (
    <Screen onRefresh={() => void accounts.refetch()} refreshing={accounts.isRefetching}>
      <Status loading={accounts.isLoading} error={accounts.error} onRetry={() => void accounts.refetch()} />
      {accounts.data && GROUPS.map((g) => (
        <AccountGroup key={g.title} title={g.title} accounts={accounts.data.filter((a) => g.kinds.includes(a.kind))} />
      ))}
      <Button title="Import a statement" onPress={() => router.push('/imports')} />
      <Button title="New account" kind="secondary" onPress={() => router.push('/new-account')} />
    </Screen>
  );
}
