import { describe, expect, it } from 'vitest';

import { isWaiterMemberBlocked } from './member-access';

describe('isWaiterMemberBlocked', () => {
  it('lets admin and gestor enter when the member doc is missing', () => {
    expect(isWaiterMemberBlocked('admin', null)).toBe(false);
    expect(isWaiterMemberBlocked('gestor', null)).toBe(false);
  });

  it('blocks operador when the member doc is missing', () => {
    expect(isWaiterMemberBlocked('operador', null)).toBe(true);
  });

  it('blocks any role when the member is inactive', () => {
    expect(isWaiterMemberBlocked('admin', { active: false })).toBe(true);
    expect(isWaiterMemberBlocked('operador', { active: false })).toBe(true);
  });

  it('does not block an active member', () => {
    expect(isWaiterMemberBlocked('admin', { active: true })).toBe(false);
    expect(isWaiterMemberBlocked('operador', {})).toBe(false);
  });
});
