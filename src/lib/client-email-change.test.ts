import { describe, expect, it } from 'vitest';

import {
  planClientEmailChange,
  toCreateContactProperties,
} from '@/lib/client-email-change';

describe('planClientEmailChange', () => {
  const base = {
    currentEmail: 'regi@pelda.hu',
    emailTakenByOtherUser: false,
    isStaff: false,
  };

  it('accepts and normalizes a new email', () => {
    expect(
      planClientEmailChange({ ...base, newEmail: '  Uj@Pelda.HU ' }),
    ).toEqual({ ok: true, email: 'uj@pelda.hu' });
  });

  it('rejects an invalid email', () => {
    expect(planClientEmailChange({ ...base, newEmail: 'nem-email' })).toEqual({
      ok: false,
      error: 'Adj meg egy érvényes e-mail címet.',
    });
  });

  it('rejects same email after normalization', () => {
    expect(
      planClientEmailChange({ ...base, newEmail: 'REGI@pelda.hu' }),
    ).toEqual({
      ok: false,
      error: 'Az új e-mail cím megegyezik a jelenlegivel.',
    });
  });

  it('rejects an email used by another user', () => {
    expect(
      planClientEmailChange({
        ...base,
        newEmail: 'uj@pelda.hu',
        emailTakenByOtherUser: true,
      }),
    ).toEqual({
      ok: false,
      error: 'Ez az e-mail cím már egy másik felhasználóhoz tartozik.',
    });
  });

  it('rejects staff users', () => {
    expect(
      planClientEmailChange({
        ...base,
        newEmail: 'uj@pelda.hu',
        isStaff: true,
      }),
    ).toEqual({
      ok: false,
      error: 'Ez az ügyfél munkatárs is, az e-mail címe itt nem módosítható.',
    });
  });
});

describe('toCreateContactProperties', () => {
  it('flattens typed values', () => {
    expect(
      toCreateContactProperties({
        first_shooting_booked_at: { type: 'string', value: 'Mon Dec 01 2026' },
        n: { type: 'number', value: 2 },
      }),
    ).toEqual({ first_shooting_booked_at: 'Mon Dec 01 2026', n: 2 });
  });
});
