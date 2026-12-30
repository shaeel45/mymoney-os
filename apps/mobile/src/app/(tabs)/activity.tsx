import { useState } from 'react';
import { FlatList, View } from 'react-native';
import { useAccounts, useEntries } from '../../lib/queries';
import { Body, Chips, Status } from '../../ui/components';
import { EntryRow } from '../../ui/entry-row';
import { colors, space } from '../../ui/theme';

export default function Activity() {
  const [account, setAccount] = useState('all');
  const accounts = useAccounts();
  const entries = useEntries(account === 'all' ? undefined : account);
  const items = entries.data?.pages.flatMap((p) => p.items) ?? [];
  const options = [{ value: 'all', label: 'All' }, ...(accounts.data ?? []).filter((a) => !a.archived).map((a) => ({ value: a.id, label: a.name }))];

  return (
    <FlatList
      style={{ flex: 1, backgroundColor: colors.bg }}
      contentContainerStyle={{ padding: space.l, gap: space.s, paddingBottom: 96 }}
      data={items}
      keyExtractor={(e) => e.id}
      renderItem={({ item }) => <EntryRow entry={item} />}
      ListHeaderComponent={
        <View style={{ gap: space.m }}>
          <Chips options={options} value={account} onChange={setAccount} />
          <Status loading={entries.isLoading} error={entries.error} onRetry={() => void entries.refetch()} />
        </View>
      }
      ListEmptyComponent={entries.data ? <Body muted>No transactions here yet.</Body> : undefined}
      onEndReached={() => entries.hasNextPage && !entries.isFetchingNextPage && void entries.fetchNextPage()}
      refreshing={entries.isRefetching && !entries.isFetchingNextPage}
      onRefresh={() => void entries.refetch()}
    />
  );
}
