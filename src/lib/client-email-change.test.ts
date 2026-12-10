import { describe, expect, it } from 'vitest';

import {
  planClientEmailChange,
  runStepsWithRollback,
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

function step(
  log: string[],
  name: string,
  opts: { fail?: boolean; undo?: 'ok' | 'fail' | 'none' } = {},
) {
  return {
    name,
    run: async () => {
      if (opts.fail) throw new Error(`${name} failed`);
      log.push(name);
      if (opts.undo === 'none') return;
      return async () => {
        if (opts.undo === 'fail') throw new Error(`undo ${name} failed`);
        log.push(`undo ${name}`);
      };
    },
  };
}

describe('runStepsWithRollback', () => {
  it('runs all steps and returns ok', async () => {
    const log: string[] = [];
    const result = await runStepsWithRollback([
      step(log, 'a'),
      step(log, 'b'),
      step(log, 'c'),
    ]);
    expect(result).toEqual({ ok: true });
    expect(log).toEqual(['a', 'b', 'c']);
  });

  it('undoes completed steps in reverse order', async () => {
    const log: string[] = [];
    const result = await runStepsWithRollback([
      step(log, 'a'),
      step(log, 'b'),
      step(log, 'c', { fail: true }),
    ]);
    expect(log).toEqual(['a', 'b', 'undo b', 'undo a']);
    expect(result).toMatchObject({
      ok: false,
      failedStep: 'c',
      undone: ['b', 'a'],
      undoFailed: [],
    });
    expect(result.ok === false && (result.error as Error).message).toBe(
      'c failed',
    );
  });

  it('skips undo for steps that return none', async () => {
    const log: string[] = [];
    const result = await runStepsWithRollback([
      step(log, 'a', { undo: 'none' }),
      step(log, 'b', { fail: true }),
    ]);
    expect(log).toEqual(['a']);
    expect(result).toMatchObject({ ok: false, failedStep: 'b', undone: [] });
  });

  it('runs undos the failing step registered before it threw', async () => {
    const log: string[] = [];
    const result = await runStepsWithRollback([
      step(log, 'a'),
      {
        name: 'b',
        run: async (registerUndo) => {
          log.push('b half');
          registerUndo(async () => {
            log.push('undo b half');
          });
          throw new Error('b failed');
        },
      },
    ]);
    expect(log).toEqual(['a', 'b half', 'undo b half', 'undo a']);
    expect(result).toMatchObject({
      ok: false,
      failedStep: 'b',
      undone: ['b', 'a'],
    });
  });

  it('reports undo failures', async () => {
    const log: string[] = [];
    const result = await runStepsWithRollback([
      step(log, 'a'),
      step(log, 'b', { undo: 'fail' }),
      step(log, 'c', { fail: true }),
    ]);
    expect(log).toEqual(['a', 'b', 'undo a']);
    expect(result).toMatchObject({ ok: false, failedStep: 'c', undone: ['a'] });
    expect(result.ok === false && result.undoFailed.map((f) => f.step)).toEqual(
      ['b'],
    );
  });
});
