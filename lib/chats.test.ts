import { expect, it } from 'vitest';
import { chatAfter, siteOf } from './chats';

it('names a site the way people do', () => {
  expect(siteOf('https://www.a.test/x?y')).toBe('a.test');
  expect(siteOf('http://mail.a.test:8080/')).toBe('mail.a.test:8080');
  expect(siteOf('chrome://extensions')).toBe('');
});
it('a chat stays with its site, and goes along only where the site leads', () => {
  const from = { was: 'a.test', to: 'b.test', talk: true };
  expect(chatAfter({ ...from, type: 'link' })).toBe('a.test');
  expect(chatAfter({ ...from, type: 'form_submit', qualifiers: ['server_redirect'] })).toBe('a.test');
  expect(chatAfter({ ...from, type: 'link', qualifiers: ['client_redirect'] })).toBe('a.test');
  expect(chatAfter({ ...from, type: 'typed' })).toBe('b.test');
  expect(chatAfter({ ...from, type: 'auto_bookmark' })).toBe('b.test');
  expect(chatAfter({ ...from, type: 'link', qualifiers: ['from_address_bar'] })).toBe('b.test');
  // Reloading changes nothing, and an empty chat is not worth taking along.
  expect(chatAfter({ ...from, type: 'reload' })).toBe('a.test');
  expect(chatAfter({ ...from, type: 'link', talk: false })).toBe('b.test');
  expect(chatAfter({ to: 'b.test', talk: false })).toBe('b.test');
});
