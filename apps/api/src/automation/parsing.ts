/** Pure text rules for bank and wallet messages, receipts and category guesses. */
import { parseAmount, parseDate } from '../imports/statement';

const SECRET = /\b(otp|one[- ]?time|verification code|passcode|password|m?pin|cvv|do not share)\b/i;
const NOT_DONE = /\b(declined|failed|unsuccessful|will be|due (on|date|by)|request(ed|s)?|offer|win|discount|get up to)\b/i;
const MONEY_IN = /\b(credited|received|deposit(ed)?|refund(ed)?|reversed)\b/i;
const MONEY_OUT = /\b(debited|sent|paid|payment|purchase|withdrawn?|withdrawal|spent|charged|transferred|deducted)\b/i;
const BALANCE = /\b(avl\.?|available|current|remaining|new)?\s*bal(ance)?\.?\s*(is|:|-)?\s*(PKR|Rs\.?)\s*[\d,]+(\.\d+)?/gi;
const AMOUNT = /(?:\bPKR|\bRs\.?)\s*([\d,]+(?:\.\d{1,2})?)|([\d,]+(?:\.\d{1,2})?)\s*(?:PKR|rupees)\b/i;

/** Account, phone and card numbers are never kept. */
export const mask = (text: string) =>
  text.replace(/\bPK\d{2}[A-Z]{4}[\dA-Z]{8,}/gi, '••••').replace(/\d[\d -]{4,}\d/g, (m) => (m.replace(/\D/g, '').length >= 6 ? '••••' : m));

export type Message =
  | { ignored: 'secret' | 'not-a-transaction' }
  | { moneyIn: boolean; amount: string; description: string; detail: string };

export function parseMessage(title: string, text: string): Message {
  const whole = `${title}. ${text}`.replace(/\s+/g, ' ');
  if (SECRET.test(whole)) return { ignored: 'secret' };
  const body = whole.replace(BALANCE, ' ');
  if (NOT_DONE.test(body)) return { ignored: 'not-a-transaction' };
  const found = AMOUNT.exec(body);
  const amount = found && parseAmount(found[1] ?? found[2]);
  const into = MONEY_IN.exec(body);
  const out = MONEY_OUT.exec(body);
  if (!amount || amount === '0.00' || (!into && !out)) return { ignored: 'not-a-transaction' };
  // When both kinds of word appear, the first one describes what happened to you.
  const moneyIn = Boolean(into && (!out || into.index < out.index));
  const party = /\b(?:to|from|at)\s+((?!your\b|a\/c|account)[A-Z][\w&' -]{1,40}?)(?=[.,;]|\s+(?:on|via|using|from|to|is|has|at|through|for)\b|$)/.exec(body);
  const description = mask(party ? `${moneyIn ? 'From' : 'To'} ${party[1].trim()}` : title || 'Bank message').slice(0, 200);
  return { moneyIn, amount, description, detail: mask(whole).slice(0, 300) };
}

const MONEY = /\d{1,3}(?:,\d{3})+(?:\.\d{1,2})?|\d+(?:\.\d{1,2})?/g;

/** Only a clearly labelled total is taken; otherwise the amount is left for the owner to type. */
export function parseReceipt(lines: string[]) {
  const clean = lines.map((l) => l.trim()).filter(Boolean);
  let amount: string | null = null;
  let best = 0;
  clean.forEach((line, i) => {
    const rank = /grand ?total|net (total|amount|payable)|amount (payable|due)|total payable/i.test(line)
      ? 2
      : /\btotal\b/i.test(line) && !/sub[ -]?total|total (items?|qty|quantity|tax|discount)/i.test(line) ? 1 : 0;
    if (!rank || rank < best) return;
    const numbers = line.match(MONEY) ?? clean[i + 1]?.match(MONEY);
    const value = numbers && parseAmount(numbers[numbers.length - 1]);
    if (value && value !== '0.00') [amount, best] = [value, rank];
  });
  let date: string | null = null;
  for (const line of clean) {
    const token = /\d{4}-\d{2}-\d{2}|\d{1,2}[-/.]\d{1,2}[-/.]\d{2,4}|\d{1,2}[- ][A-Za-z]{3}[- ,]*\d{2,4}/.exec(line);
    date = token && parseDate(token[0]);
    if (date) break;
  }
  const merchant = clean.find((l) => /[A-Za-z]{3}/.test(l) && !/receipt|invoice|welcome|tax|date|cash memo/i.test(l));
  return { amount: amount as string | null, date, merchant: mask(merchant ?? 'Receipt').slice(0, 100) };
}

const KEYWORDS: [RegExp, string][] = [
  [/restaurant|cafe|pizza|burger|kfc|mcdonald|foodpanda|bakery|biryani|hotel|sweets/i, 'Food'],
  [/careem|indrive|uber|bykea|fuel|petrol|diesel|\bpso\b|shell|toll/i, 'Transport'],
  [/k-?electric|sngpl|ssgc|ptcl|wapda|lesco|iesco|internet|electric|\bgas\b|water|bill/i, 'Bills'],
  [/charges?|fee|\bfed\b|\bwht\b|tax/i, 'Bank charges'],
];

export function keywordCategory(text: string, moneyIn: boolean): string | null {
  if (moneyIn) return /\bsalary\b/i.test(text) ? 'Salary' : null;
  return KEYWORDS.find(([re]) => re.test(text))?.[1] ?? null;
}
