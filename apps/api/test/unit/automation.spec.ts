import { keywordCategory, mask, parseMessage, parseReceipt } from '../../src/automation/parsing';
import { providerFrom } from '../../src/assistant/providers';
import { unverifiedFigures } from '../../src/assistant/verify';

it('reads money out and money in from bank and wallet messages', () => {
  expect(parseMessage('UBL', 'PKR 2,500.00 debited from your account 0123456789012 at KFC Clifton on 05-01-2027. Avl Bal PKR 90,000.00'))
    .toMatchObject({ moneyIn: false, amount: '2500.00' });
  expect(parseMessage('EasyPaisa', 'You have received Rs. 1500 from Ali Raza. New balance is Rs 3,000'))
    .toMatchObject({ moneyIn: true, amount: '1500.00', description: 'From Ali Raza' });
  expect(parseMessage('Wallet', 'You sent Rs 700 to Sara via app; received successfully')).toMatchObject({ moneyIn: false, description: 'To Sara' });
});

it('drops codes, requests, offers and failures', () => {
  expect(parseMessage('Bank', 'Your OTP for a payment of Rs 500 is 123456')).toEqual({ ignored: 'secret' });
  expect(parseMessage('Bank', 'Do not share your PIN. Rs 500 debited')).toEqual({ ignored: 'secret' });
  for (const text of ['Transaction of Rs 500 declined', 'Rs 900 will be debited on 5th', 'Get up to Rs 1000 cashback offer', 'Your balance is Rs 5,000', 'Meeting at 5']) {
    expect(parseMessage('x', text)).toEqual({ ignored: 'not-a-transaction' });
  }
});

it('never keeps account, card or phone numbers', () => {
  const read = parseMessage('Bank', 'Rs 10 paid to 03001234567 from PK36SCBL0000001123456702, card 4111 1111 1111 1111');
  expect(JSON.stringify(read)).not.toMatch(/\d{6}|1111 1111|SCBL/);
  expect(mask('Ref 12345 ok')).toBe('Ref 12345 ok');
});

it('takes a receipt total only when it is labelled', () => {
  expect(parseReceipt(['SUNNY MART', 'Date: 03/01/2027', 'Milk 250.00', 'Sub Total 1,250.00', 'Total items 3', 'GRAND TOTAL', 'Rs 1,300.00']))
    .toEqual({ amount: '1300.00', date: '2027-01-03', merchant: 'SUNNY MART' });
  expect(parseReceipt(['Shop', 'Item 99.00'])).toMatchObject({ amount: null, date: null });
});

it('guesses categories from words', () => {
  expect(keywordCategory('Careem ride', false)).toBe('Transport');
  expect(keywordCategory('Salary credit', true)).toBe('Salary');
  expect(keywordCategory('Something', false)).toBeNull();
});

it('flags figures that are not in the data', () => {
  const data = ['{"expenses":"12500.00","limit":"20000.00","date":"2027-01-05"}'];
  expect(unverifiedFigures('You spent Rs 12,500 of Rs 20,000 in 2027, on 2027-01-05.', data)).toEqual([]);
  expect(unverifiedFigures('You spent Rs 13,000, about 1.5 lakh in total.', data)).toEqual(['Rs 13,000', '1.5 lakh']);
  expect(unverifiedFigures('There are 3 bills.', data)).toEqual([]);
});

it('keeps the assistant off unless configured, and refuses insecure addresses', () => {
  expect(providerFrom({})).toBeNull();
  expect(() => providerFrom({ AI_PROVIDER: 'anthropic' })).toThrow('AI_API_KEY');
  expect(() => providerFrom({ AI_PROVIDER: 'openai', AI_BASE_URL: 'http://example.com', AI_MODEL: 'm' })).toThrow('https');
  expect(providerFrom({ AI_PROVIDER: 'openai', AI_BASE_URL: 'http://127.0.0.1:1', AI_MODEL: 'm' })?.name).toContain('m');
});
