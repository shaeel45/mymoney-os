import * as Crypto from 'expo-crypto';
import { useRef, useState } from 'react';
import { Switch } from 'react-native';
import { buildBody, keyFor, type FieldSpec, type Values } from '../features/action';
import { queryClient } from '../lib/client';
import { Body, Button, Card, Chips, Field, Row, Title } from './components';

/** A small form for one server action. Needs a connection: these actions are not queued offline. */
export function ActionForm({ title, fields, initial = {}, button, submit, onDone }: {
  title?: string;
  fields: FieldSpec[] | ((values: Values) => FieldSpec[]);
  initial?: Values;
  button: string;
  submit: (body: Record<string, unknown>, key: string) => Promise<unknown>;
  onDone?: () => void;
}) {
  const [values, setValues] = useState<Values>(initial);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const attempt = useRef<{ signature: string; key: string } | null>(null);
  const shown = typeof fields === 'function' ? fields(values) : fields;
  const set = (name: string, value: string) => setValues((v) => ({ ...v, [name]: value }));

  async function save() {
    const built = buildBody(shown, values);
    if ('missing' in built) return setError(built.missing);
    attempt.current = keyFor(attempt.current, built.body, Crypto.randomUUID);
    setBusy(true);
    setError('');
    try {
      await submit(built.body, attempt.current.key);
      attempt.current = null;
      setValues(initial);
      await queryClient.invalidateQueries();
      onDone?.();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card>
      {title ? <Title>{title}</Title> : null}
      {shown.map((f) => {
        if (f.kind === 'choice') {
          return <Chips key={f.name} label={f.label} options={f.options ?? []} value={values[f.name] ?? ''} onChange={(v) => set(f.name, v)} />;
        }
        if (f.kind === 'switch') {
          return <Row key={f.name} label={f.label} right={<Switch value={values[f.name] === 'yes'} onValueChange={(v) => set(f.name, v ? 'yes' : '')} />} />;
        }
        return (
          <Field
            key={f.name}
            label={f.kind === 'date' ? `${f.label} (YYYY-MM-DD)` : f.label}
            value={values[f.name] ?? ''}
            onChangeText={(v) => set(f.name, v)}
            keyboardType={f.kind === 'money' ? 'decimal-pad' : f.kind === 'number' ? 'number-pad' : 'default'}
          />
        );
      })}
      {error ? <Body>{error}</Body> : null}
      <Button title={button} busy={busy} onPress={() => void save()} />
    </Card>
  );
}
