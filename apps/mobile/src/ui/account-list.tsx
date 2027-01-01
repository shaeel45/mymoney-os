import { router } from 'expo-router';
import { sum } from '../lib/money';
import type { Account } from '../lib/types';
import { Body, Card, IconBadge, Money, Pill, Row, type IoniconName } from './components';

const KIND_ICON: Record<string, IoniconName> = {
  BANK: 'business-outline',
  WALLET: 'phone-portrait-outline',
  CASH: 'cash-outline',
  CUSTOM: 'layers-outline',
  RECEIVABLE: 'person-add-outline',
  PAYABLE: 'person-remove-outline',
  INVESTMENT: 'trending-up-outline',
};

export function AccountGroup({ title, accounts, empty }: { title: string; accounts: Account[]; empty?: string }) {
  if (!accounts.length && !empty) return null;
  return (
    <Card padded={false} style={{ paddingHorizontal: 16, paddingVertical: 6 }}>
      <Row
        label={title}
        right={accounts.length ? <Money value={sum(accounts.map((a) => a.balance))} size={15} weight="700" /> : undefined}
        style={{ minHeight: 38 }}
      />
      {accounts.map((a) => (
        <Row
          key={a.id}
          leading={<IconBadge name={KIND_ICON[a.kind] ?? 'wallet-outline'} size={34} tone={a.archived ? 'neutral' : 'accent'} />}
          label={a.name}
          detail={a.archived ? 'Archived' : a.isLiquid ? 'Liquid' : undefined}
          right={a.archived ? <Pill label="Archived" /> : <Money value={a.balance} tone={a.balance.startsWith('-') ? 'bad' : undefined} />}
          onPress={() => router.push({ pathname: '/account/[id]', params: { id: a.id } })}
          style={{ opacity: a.archived ? 0.55 : 1 }}
        />
      ))}
      {!accounts.length && <Body muted style={{ paddingBottom: 10 }}>{empty}</Body>}
    </Card>
  );
}
