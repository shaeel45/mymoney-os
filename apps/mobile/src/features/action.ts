import { cleanAmount } from '../lib/money';

export interface FieldSpec {
  name: string;
  label: string;
  kind: 'money' | 'text' | 'date' | 'number' | 'choice' | 'switch';
  options?: { value: string; label: string }[];
  optional?: boolean;
}
export type Values = Record<string, string>;

/** Turns typed values into a request body. Returns a message instead if something required is empty. */
export function buildBody(fields: FieldSpec[], values: Values): { body: Record<string, unknown> } | { missing: string } {
  const body: Record<string, unknown> = {};
  for (const f of fields) {
    if (f.kind === 'switch') {
      body[f.name] = values[f.name] === 'yes';
      continue;
    }
    const raw = (values[f.name] ?? '').trim();
    const value = f.kind === 'money' ? cleanAmount(raw) : raw;
    if (value) body[f.name] = value;
    else if (!f.optional) return { missing: `${f.label} is required` };
  }
  return { body };
}

/** The same request keeps its key, so pressing Save again after a lost reply cannot post twice. */
export function keyFor(previous: { signature: string; key: string } | null, body: unknown, make: () => string) {
  const signature = JSON.stringify(body);
  return previous?.signature === signature ? previous : { signature, key: make() };
}
