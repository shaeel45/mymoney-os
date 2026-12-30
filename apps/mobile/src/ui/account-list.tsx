import { router } from 'expo-router';
import { sum } from '../lib/money';
import type { Account } from '../lib/types';
import { Body, Card, Money, Row } from './components';

export function AccountGroup({ title, accounts, empty }: { title: string; accounts: Account[]; empty?: string }) {
  if (!accounts.length && !empty) return null;
  return (
    <Card>
      <Row label={title} right={<Money value={sum(accounts.map((a) => a.balance))} />} />
      {accounts.map((a) => (
        <Row
          key={a.id}
          label={a.name}
          detail={a.archived ? 'Archived' : undefined}
          right={<Money value={a.balance} />}
          onPress={() => router.push({ pathname: '/account/[id]', params: { id: a.id } })}
        />
      ))}
      {!accounts.length && <Body muted>{empty}</Body>}
    </Card>
  );
}
