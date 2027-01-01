import { router } from 'expo-router';
import { useAccounts } from '../../lib/queries';
import { AccountGroup } from '../../ui/account-list';
import { Banner, Body, Button, PageHeader, Screen, Status } from '../../ui/components';

const GROUPS = [
  { title: 'Banks', kinds: ['BANK'] },
  { title: 'Wallets', kinds: ['WALLET'] },
  { title: 'Cash', kinds: ['CASH'] },
  { title: 'Other', kinds: ['CUSTOM'] },
];

export default function Accounts() {
  const accounts = useAccounts();
  const data = accounts.data ?? [];
  const hasAny = data.some((a) => GROUPS.some((g) => g.kinds.includes(a.kind)));
  return (
    <Screen topInset onRefresh={() => void accounts.refetch()} refreshing={accounts.isRefetching}>
      <PageHeader title="Accounts" subtitle="Where your money sits, grouped by type" />
      <Status loading={accounts.isLoading} error={accounts.error} onRetry={() => void accounts.refetch()} />
      {accounts.data && GROUPS.map((g) => (
        <AccountGroup key={g.title} title={g.title} accounts={data.filter((a) => g.kinds.includes(a.kind))} />
      ))}
      {accounts.data && !hasAny && (
        <Banner icon="information-circle-outline" tone="info">
          No spending accounts yet. Create one, then add its verified opening balance.
        </Banner>
      )}
      {accounts.data && data.some((a) => a.archived) && (
        <Body muted>Archived accounts stay in your history; open one to restore it.</Body>
      )}
      <Button title="Import a statement" icon="document-text-outline" onPress={() => router.push('/imports')} />
      <Button title="New account" kind="secondary" icon="add-circle-outline" onPress={() => router.push('/new-account')} />
    </Screen>
  );
}
