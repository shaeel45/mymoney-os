/** Pure text rules for bank and wallet messages, receipts and category guesses. */
import { parseAmount, parseDate } from '../imports/statement';

const SECRET = /\b(otp|one[- ]?time|verification code|passcode|password|m?pin|cvv|do not share)\b/i;
const NOT_DONE = /\b(declined|failed|unsuccessful|will be|due (on|date|by)|request(ed|s)?|offer|win|discount|get up to)\b/i;
const MONEY_IN = /\b(credited|received|deposit(ed)?|refund(ed)?|cashback|reversed)\b/i;
const MONEY_OUT = /\b(debited|sent|paid|purchased?|withdrawn?|withdrawal|spent|charged|transferred|deducted)\b/i;
const PAYMENT = /\bpayment\b/i;
const BALANCE = /\b(avl\.?|available|current|remaining|new)?\s*bal(ance)?\.?\s*(is|:|-)?\s*(PKR|Rs\.?)\s*[\d,]+(\.\d+)?/gi;
const AMOUNT = /(?:\bPKR|\bRs\.?)\s*(-?[\d,]+(?:\.\d+)?)|(-?[\d,]+(?:\.\d+)?)\s*(?:PKR|rupees)\b/i;
const FOREIGN_AMOUNT = /(?:\b(?:USD|EUR|GBP|AED|SAR|CAD|AUD|INR|JPY|CNY|QAR|KWD|BHD|OMR)\b|[$€£¥])\s*[\d,]+(?:\.\d{1,2})?|[\d,]+(?:\.\d{1,2})?\s*(?:USD|EUR|GBP|AED|SAR|CAD|AUD|INR|JPY|CNY|QAR|KWD|BHD|OMR)\b/i;
const REF = /\b(?:ref(?:erence)?(?:\s*(?:no\.?|number|#))?|txn(?:\s*id)?|trx(?:\s*id)?|transaction\s*id)\s*[:#-]?\s*([A-Za-z0-9][A-Za-z0-9_-]{3,39})\b/i;
const SELF_TRANSFER = /\b(?:self[- ]?(?:transfer|account)|internal transfer|own[- ]?(?:account|wallet|transfer)|between (?:your|my|own) accounts?|(?:my|your|own)\s+own\s+(?:[A-Za-z]{2,}\s+)?(?:account|wallet|iban)|(?:to|from|into)\s+(?:my|own)\s+(?:own\s+)?(?:[A-Za-z]{2,}\s+)?(?:account|wallet|iban)|(?:my|own)\s+iban)\b/i;
const PARTY = /\b(?:to|from|at)\s+((?!(?:your|my|the|a|an|account|wallet|card|bank|iban|a\/c)\b)[A-Z][\w&' -]{1,40}?)(?=[.,;:()]|\s+(?:on|via|using|from|to|is|has|at|through|for|with|by|and|new|avl|available|bal|ref|txn|trx|account|wallet)\b|$)/;
const PARTY_LABEL = /\b(?:sender|recipient|beneficiary|payee|merchant|counterparty)\s*[:\-]\s*([A-Za-z][\w&' .-]{1,40}?)(?=[.,;:()]|\s+(?:on|via|ref|txn|transaction|amount|rs|pkr|account|from|to)\b|$)/i;

/** Account, phone and card numbers are never kept. */
export const mask = (text: string) =>
  text.replace(/\bPK\d{2}[A-Z]{4}[\dA-Z]{8,}/gi, '••••').replace(/\d[\d -]{4,}\d/g, (m) => (m.replace(/\D/g, '').length >= 6 ? '••••' : m));

export type Direction = 'debit' | 'credit';

export type Message =
  | { ignored: 'secret' | 'not-a-transaction' }
  | { moneyIn: boolean; amount: string; description: string; detail: string };

export interface ParsedNotification {
  moneyIn: boolean;
  direction: Direction;
  amount: string;
  currency: 'PKR';
  description: string;
  detail: string;
  counterparty?: string;
  refId?: string;
  selfTransferHint: boolean;
}

export type ReviewReason = 'invalid-amount' | 'missing-amount' | 'missing-direction' | 'unsupported-currency';

export interface ReviewNotification {
  review: ReviewReason;
  amount?: string;
  moneyIn?: boolean;
  description: string;
  detail: string;
  counterparty?: string;
  refId?: string;
}

export type NotificationAnalysis =
  | { ignored: 'secret' | 'not-a-transaction' }
  | ParsedNotification
  | ReviewNotification;

function partyOf(body: string): string | undefined {
  const raw = (PARTY_LABEL.exec(body)?.[1] ?? PARTY.exec(body)?.[1])?.trim();
  const party = raw
    ?.replace(/\s+(?:ref|txn|trx|reference|on|via|using|from|to|is|has|at|through|for|with|by|and|new|avl|available|bal|account|wallet|a\/c)\b.*$/i, '')
    .trim();
  return party ? mask(party).slice(0, 100) : undefined;
}

function refOf(body: string): string | undefined {
  return REF.exec(body)?.[1];
}

/**
 * Strict reading of a bank or wallet alert. Secrets and non-transaction notices are dropped;
 * anything that mentions money but cannot be read with certainty is marked for review.
 */
export function analyzeNotification(title: string, text: string): NotificationAnalysis {
  const whole = `${title}. ${text}`.replace(/\s+/g, ' ').trim();
  const detail = mask(whole).slice(0, 300);
  if (SECRET.test(whole)) return { ignored: 'secret' };
  const body = whole.replace(BALANCE, ' ');
  if (NOT_DONE.test(body)) return { ignored: 'not-a-transaction' };

  const found = AMOUNT.exec(body);
  const parsed = found && parseAmount(found[1] ?? found[2]);
  const incoming = MONEY_IN.exec(body);
  const outgoing = MONEY_OUT.exec(body);
  const payment = PAYMENT.exec(body);
  const moneyIn = Boolean(incoming && (!outgoing || incoming.index < outgoing.index));
  const hasDirection = Boolean(incoming || outgoing || payment);
  const counterparty = partyOf(body);
  const refId = refOf(body);
  const description = mask(counterparty ? `${moneyIn ? 'From' : 'To'} ${counterparty}` : title || 'Bank message').slice(0, 200);
  const base = {
    description,
    detail,
    ...(counterparty && { counterparty }),
    ...(refId && { refId }),
  };

  if (!parsed) {
    if (FOREIGN_AMOUNT.test(body)) return { review: 'unsupported-currency', moneyIn, ...base };
    if (hasDirection) return { review: 'missing-amount', moneyIn, ...base };
    return { ignored: 'not-a-transaction' };
  }
  if (parsed === '0.00' || parsed.startsWith('-')) {
    return { review: 'invalid-amount', moneyIn, ...base };
  }
  if (!hasDirection) {
    return { review: 'missing-direction', amount: parsed, ...base };
  }
  return {
    moneyIn,
    direction: moneyIn ? 'credit' : 'debit',
    amount: parsed,
    currency: 'PKR',
    description,
    detail,
    ...(counterparty && { counterparty }),
    ...(refId && { refId }),
    selfTransferHint: SELF_TRANSFER.test(body),
  };
}

/** Older shape kept for receipts/tests: anything not clearly a transaction is ignored. */
export function parseMessage(title: string, text: string): Message {
  const read = analyzeNotification(title, text);
  if ('ignored' in read) return read;
  if ('review' in read) return { ignored: 'not-a-transaction' };
  const { moneyIn, amount, description, detail } = read;
  return { moneyIn, amount, description, detail };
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
