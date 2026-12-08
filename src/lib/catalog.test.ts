import { describe, expect, it } from 'vitest';

import {
  ALL_DECOR_SETS,
  buildFeatures,
  buildSub,
  DECOR_SETS,
  decorSetFromSlug,
  decorSetSlug,
  PACKAGES,
  requiresDecorChoice,
} from '@/lib/catalog';

describe('decor sets', () => {
  it('resolves the Manófalva slug', () => {
    expect(decorSetFromSlug('manofalva')).toBe('MANOFALVA');
    expect(decorSetSlug('MANOFALVA')).toBe('manofalva');
  });

  it('keeps the old slugs working', () => {
    expect(decorSetFromSlug('hofeher')).toBe('HOFEHER');
    expect(decorSetFromSlug('retro')).toBe('RETRO');
  });

  it('treats the accented slug as unknown', () => {
    expect(decorSetFromSlug('manófalva')).toBeNull();
  });

  it('lists Manófalva third', () => {
    expect(ALL_DECOR_SETS.map((set) => set.key)).toEqual([
      'HOFEHER',
      'RETRO',
      'MANOFALVA',
    ]);
    expect(DECOR_SETS.MANOFALVA.label).toBe('Manófalva');
  });
});

describe('packages with three decor sets', () => {
  it('only Mini asks for a choice', () => {
    expect(requiresDecorChoice('MINI')).toBe(true);
    for (const pkg of ['CLASSIC', 'FAMILY', 'PARTY'] as const) {
      expect(requiresDecorChoice(pkg)).toBe(false);
    }
  });

  it('says három díszlet in the package copy', () => {
    expect(buildSub(PACKAGES.CLASSIC)).toBe('40 perc · három díszlet');
    expect(buildFeatures(PACKAGES.FAMILY).features).toContainEqual({
      text: 'Fotózás három díszlettel',
      included: true,
    });
  });
});
