import { expect, test } from 'vitest';
import { carriesData } from './risk';

test('an address that carries data to another site is noticed', () => {
  const from = 'https://mail.example.com/inbox';
  expect(carriesData(from, `https://elsewhere.test/c?d=${'a'.repeat(120)}`)).toBe(true);
  expect(carriesData(from, `https://elsewhere.test/${'a'.repeat(120)}`)).toBe(true);
  expect(carriesData(from, `https://elsewhere.test/#${'a'.repeat(120)}`)).toBe(true);
  expect(carriesData(from, `https://${'a'.repeat(50)}.elsewhere.test/`)).toBe(true);
  expect(carriesData(from, 'https://elsewhere.test/search?q=flights+to+delhi')).toBe(false);
  expect(carriesData(from, `/search?q=${'a'.repeat(120)}`)).toBe(false);
});
