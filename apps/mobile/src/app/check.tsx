import { useValidation } from '../lib/queries';
import { Body, Card, Row, Screen, Status, Title } from '../ui/components';

export default function CheckBooks() {
  const result = useValidation();
  return (
    <Screen onRefresh={() => void result.refetch()} refreshing={result.isRefetching}>
      <Status loading={result.isLoading} error={result.error} onRetry={() => void result.refetch()} />
      {result.data && (
        <>
          <Card>
            <Title>{result.data.ok ? 'Your books add up' : 'Something is wrong'}</Title>
            {result.data.checks.map((c) => (
              <Row key={c.id} label={c.label} detail={`${c.ok ? 'Passed' : 'Failed'} · ${c.detail}`} />
            ))}
            {!result.data.ok && <Body>Do not rely on the totals. Keep your latest backup and report this.</Body>}
          </Card>
          <Card>
            <Title>Needs your attention</Title>
            {result.data.warnings.map((w) => <Body key={w}>{w}</Body>)}
            {!result.data.warnings.length && <Body muted>Nothing to look at.</Body>}
          </Card>
        </>
      )}
    </Screen>
  );
}
