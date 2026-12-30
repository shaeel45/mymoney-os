/** Money stays a string. Arithmetic uses integer paisa, never floating point. */
export function toPaisa(value: string): bigint {
  const match = /^(-?)(\d+)(?:\.(\d{1,2}))?$/.exec(value);
  if (!match) throw new Error(`Not a money value: ${value}`);
  const paisa = BigInt(match[2]) * BigInt(100) + BigInt((match[3] ?? '').padEnd(2, '0'));
  return match[1] ? -paisa : paisa;
}

export function fromPaisa(paisa: bigint): string {
  const sign = paisa < BigInt(0) ? '-' : '';
  const digits = (paisa < BigInt(0) ? -paisa : paisa).toString().padStart(3, '0');
  return `${sign}${digits.slice(0, -2)}.${digits.slice(-2)}`;
}

export const sum = (values: string[]) => fromPaisa(values.reduce((t, v) => t + toPaisa(v), BigInt(0)));

/** "1234567.50" -> "Rs 1,234,567.50"; whole rupees drop the decimals. */
export function formatMoney(value: string): string {
  const normal = fromPaisa(toPaisa(value));
  const negative = normal.startsWith('-');
  const [whole, paisa] = (negative ? normal.slice(1) : normal).split('.');
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return `${negative ? '-' : ''}Rs ${grouped}${paisa === '00' ? '' : `.${paisa}`}`;
}

export const cleanAmount = (input: string) => input.replace(/[,\s]/g, '');
