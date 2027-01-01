import { expect, test } from 'vitest';
import { beats, brief } from './beats';

test('each paragraph is a message', () => {
  expect(beats('Done.\n\nThree were moved.\n\n\nAnything else?')).toEqual(['Done.', 'Three were moved.', 'Anything else?']);
  expect(beats('One\nline break')).toEqual(['One\nline break']);
  expect(beats('')).toEqual([]);
});
test('what belongs together stays together', () => {
  expect(beats('These are open:\n\n- Rent\n\n- Power\n\nPay them?')).toEqual(['These are open:\n\n- Rent\n\n- Power', 'Pay them?']);
  expect(beats('Try this:\n```\na\n\nb\n```\n\nOk?')).toEqual(['Try this:\n```\na\n\nb\n```', 'Ok?']);
  expect(beats('# Title\n\nText')).toEqual(['# Title\n\nText']);
});
test('only short plain sentences are said out loud', () => {
  expect(brief('All 3 are in the trash.')).toBe(true);
  expect(brief('- Rent')).toBe(false);
  expect(brief('See https://a.test')).toBe(false);
  expect(brief('x'.repeat(120))).toBe(false);
});
