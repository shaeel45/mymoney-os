import { useState } from 'react';
import { ActivityIndicator, FlatList, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAccounts, useEntries } from '../../lib/queries';
import { Card, Chips, EmptyState, PageHeader, Status } from '../../ui/components';
import { EntryRow } from '../../ui/entry-row';
import { colors, space } from '../../ui/theme';

export default function Activity() {
  const insets = useSafeAreaInsets();
  const [account, setAccount] = useState('all');
  const accounts = useAccounts();
  const entries = useEntries(account === 'all' ? undefined : account);
  const items = entries.data?.pages.flatMap((p) => p.items) ?? [];
  const options = [{ value: 'all', label: 'All' }, ...(accounts.data ?? []).filter((a) => !a.archived).map((a) => ({ value: a.id, label: a.name }))];

  return (
    <FlatList
      style={{ flex: 1, backgroundColor: colors.bg }}
      contentContainerStyle={{ paddingTop: insets.top + space.l, paddingHorizontal: space.l, paddingBottom: 110, gap: space.s }}
      data={items}
      keyExtractor={(e) => e.id}
      renderItem={({ item }) => (
        <Card padded={false} style={{ paddingHorizontal: space.l, paddingVertical: 2 }}>
          <EntryRow entry={item} />
        </Card>
      )}
      ListHeaderComponent={
        <View style={{ gap: space.m, marginBottom: space.xs }}>
          <PageHeader title="Activity" subtitle="Every entry, newest first" />
          <Chips options={options} value={account} onChange={setAccount} horizontal />
          <Status loading={entries.isLoading} error={entries.error} onRetry={() => void entries.refetch()} />
        </View>
      }
      ListEmptyComponent={entries.data && !entries.isLoading ? <EmptyState icon="receipt-outline" title="No transactions here yet" message="Entries you add appear here with their accounts and amounts." /> : undefined}
      ListFooterComponent={entries.isFetchingNextPage ? <ActivityIndicator color={colors.accent} style={{ marginTop: space.l }} /> : undefined}
      onEndReached={() => entries.hasNextPage && !entries.isFetchingNextPage && void entries.fetchNextPage()}
      refreshing={entries.isRefetching && !entries.isFetchingNextPage}
      onRefresh={() => void entries.refetch()}
    />
  );
}
