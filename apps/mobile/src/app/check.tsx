import { View } from 'react-native';
import { Banner, Body, Button, Card, IconBadge, Row, Screen, SectionHeader, Status } from '../ui/components';
import { useValidation } from '../lib/queries';
import { space } from '../ui/theme';

export default function CheckBooks() {
  const result = useValidation();
  return (
    <Screen onRefresh={() => void result.refetch()} refreshing={result.isRefetching}>
      <Status loading={result.isLoading} error={result.error} onRetry={() => void result.refetch()} />
      {result.data && (
        <>
          <Card tone={result.data.ok ? 'accent' : 'danger'}>
            <Row
              leading={<IconBadge name={result.data.ok ? 'shield-checkmark-outline' : 'warning-outline'} tone={result.data.ok ? 'accent' : 'danger'} size={44} />}
              label={result.data.ok ? 'Your books add up' : 'Something is wrong'}
              detail={result.data.ok ? 'Every balance check passed.' : 'Do not rely on the totals until this is resolved.'}
              style={{ minHeight: 52 }}
            />
            {!result.data.ok && (
              <Banner icon="alert-circle-outline" tone="warning">
                Keep your latest backup and report this.
              </Banner>
            )}
            <SectionHeader title="Checks" detail={`${result.data.checks.filter((c) => c.ok).length} of ${result.data.checks.length} passed`} />
            {result.data.checks.map((c) => (
              <Row
                key={c.id}
                leading={<IconBadge name={c.ok ? 'checkmark-circle-outline' : 'close-circle-outline'} tone={c.ok ? 'accent' : 'danger'} size={30} />}
                label={c.label}
                detail={`${c.ok ? 'Passed' : 'Failed'} · ${c.detail}`}
                style={{ minHeight: 40 }}
              />
            ))}
          </Card>
          <Card>
            <SectionHeader title="Needs your attention" detail="Warnings about missing or unusual data" />
            {result.data.warnings.map((w) => (
              <View key={w} style={{ flexDirection: 'row', alignItems: 'flex-start', gap: space.m }}>
                <IconBadge name="alert-circle-outline" tone="warn" size={30} />
                <Body style={{ flex: 1 }}>{w}</Body>
              </View>
            ))}
            {!result.data.warnings.length && <Body muted>Nothing to look at.</Body>}
          </Card>
          <Button title="Check again" kind="secondary" icon="refresh-outline" busy={result.isRefetching} onPress={() => void result.refetch()} />
        </>
      )}
    </Screen>
  );
}
