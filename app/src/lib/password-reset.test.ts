import { describe, expect, it } from 'vitest';

import {
  classifyPasswordResetError,
  firstSearchParam,
  isResetEmailFormat,
} from './password-reset';

describe('firstSearchParam', () => {
  it('trims a string param', () => {
    expect(firstSearchParam('  ana@loja.com  ')).toBe('ana@loja.com');
  });

  it('uses the first array value', () => {
    expect(firstSearchParam(['  ana@loja.com  ', 'other'])).toBe('ana@loja.com');
  });

  it('returns empty for missing or empty array', () => {
    expect(firstSearchParam(undefined)).toBe('');
    expect(firstSearchParam([])).toBe('');
  });
});

describe('isResetEmailFormat', () => {
  it('accepts a simple email', () => {
    expect(isResetEmailFormat('ana@loja.com')).toBe(true);
  });

  it('rejects empty, missing at, extra at, and domain without a dot', () => {
    expect(isResetEmailFormat('')).toBe(false);
    expect(isResetEmailFormat('ana')).toBe(false);
    expect(isResetEmailFormat('ana@@loja.com')).toBe(false);
    expect(isResetEmailFormat('ana@loja')).toBe(false);
    expect(isResetEmailFormat('@loja.com')).toBe(false);
    expect(isResetEmailFormat('ana@.com')).toBe(false);
    expect(isResetEmailFormat('ana@loja.')).toBe(false);
  });
});

describe('classifyPasswordResetError', () => {
  it('maps too-many-requests and user-not-found', () => {
    expect(classifyPasswordResetError('Firebase: Error (auth/too-many-requests).')).toBe(
      'too-many-requests'
    );
    expect(classifyPasswordResetError('Firebase: Error (auth/user-not-found).')).toBe(
      'user-not-found'
    );
  });

  it('maps other messages to failed', () => {
    expect(classifyPasswordResetError('network request failed')).toBe('failed');
  });
});