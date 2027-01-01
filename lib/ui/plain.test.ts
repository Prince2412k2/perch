import { expect, test } from 'vitest';
import { plain } from './plain';

test('marks are taken out and the words stay', () => {
  expect(plain('## Done\n**3** emails moved to `Trash`.')).toBe('Done\n3 emails moved to Trash.');
  expect(plain('See [the order](https://a.test/o/1).')).toBe('See the order https://a.test/o/1.');
  expect(plain('* Rent\n- Power')).toBe('- Rent\n- Power');
  expect(plain('| a | b |\n|---|---|\n| 1 | 2 |')).toBe('| a | b |\n| 1 | 2 |');
  expect(plain('5 * 3 * 2 and snake_case')).toBe('5 * 3 * 2 and snake_case');
  expect(plain('```js\nconst a = `**x**`;\n```')).toBe('const a = `**x**`;');
});
