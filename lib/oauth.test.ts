import { test, expect } from 'vitest';
import { authorizationCode } from './oauth';

test('OAuth binds the authorization result to this extension and request', () => {
  const redirect = 'https://example.chromiumapp.org/';
  const check = (url: string) => authorizationCode(url, redirect, 'expected');
  expect(check(`${redirect}?state=expected&code=abc`)).toBe('abc');
  expect(() => check(`${redirect}?state=other&code=abc`)).toThrow();
  expect(() => check(`https://other.chromiumapp.org/?state=expected&code=abc`)).toThrow();
  expect(() => check(`${redirect}other?state=expected&code=abc`)).toThrow();
});
