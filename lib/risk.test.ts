import { expect, test } from 'vitest';
import { carriesData, riskyClick, riskyPress } from './risk';

test('an address that carries data to another site is noticed', () => {
  const from = 'https://mail.example.com/inbox';
  expect(carriesData(from, `https://elsewhere.test/c?d=${'a'.repeat(120)}`)).toBe(true);
  expect(carriesData(from, `https://elsewhere.test/${'a'.repeat(120)}`)).toBe(true);
  expect(carriesData(from, `https://elsewhere.test/#${'a'.repeat(120)}`)).toBe(true);
  expect(carriesData(from, `https://${'a'.repeat(50)}.elsewhere.test/`)).toBe(true);
  expect(carriesData(from, 'https://elsewhere.test/search?q=flights+to+delhi')).toBe(false);
  expect(carriesData(from, `/search?q=${'a'.repeat(120)}`)).toBe(false);
});

test('real posts, payments and deletes ask, names of things do not', () => {
  const button = (name: string) => riskyClick({ name, kind: 'button' });
  for (const name of ['Post', 'Post now', 'Post reply', 'Save and post', 'Post this post', 'Create post', 'Submit post', 'Delete post 12', 'Delete: Post 1', 'Post 12 and delete', 'Empty trash', 'Empty cart', 'Pay', 'Pay $12', 'Check out', 'Buy now', 'Delete', 'Remove empty column', 'Send', 'Publish', 'Eliminar', '删除']) expect(button(name), name).toBe(true);
  for (const name of ['Mark as read: Post 1', 'Post 12', 'Post #3', 'Open post', 'Next post', 'Empty column', 'Empty state', 'Search']) expect(button(name), name).toBe(false);
  expect(riskyPress('Enter', { kind: 'textbox', form: 'Cancel Post', editable: true, multiline: false })).toBe(true);
});
