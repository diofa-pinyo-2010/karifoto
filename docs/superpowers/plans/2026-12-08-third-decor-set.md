# Third Decor Set (Manófalva) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add Manófalva as a third catalog decor set: selectable on Mini, included (with the other two) in Classic/Family/Party, shown on the homepage with its photos.

**Architecture:** One new `DecorSet` enum value plus a catalog entry; every picker, label map and URL slug already derives from `DECOR_SETS` / `Record<DecorSet, …>`, so typecheck points at each map that needs an entry. `decorSet = null` keeps meaning "every set". Copy that hard-codes the count is edited by hand; decor tips gain paragraph support.

**Tech Stack:** Next.js 16, Prisma 7 (Postgres enum), Vitest (pure functions only), oxlint/oxfmt.

**Spec:** `docs/superpowers/specs/2026-12-08-third-decor-set-design.md`

## Global Constraints

- Branch: `claude/vigilant-franklin-4em6kg` (sits on top of the photos commit from PR #228). Never commit to `main`.
- Enum key `MANOFALVA`, slug `manofalva`, label `Manófalva` (accent in the label, none in the slug).
- Colors exactly: `{ name: 'Piros', hex: '#C0141C' }`, `{ name: 'Zöld', hex: '#2E6B34' }`, `{ name: 'Arany', hex: '#D4A017' }`.
- Tagline, description and tips copy verbatim from the spec; tips' two paragraphs separated by `\n\n`.
- `decorSetsIncluded: 3` for CLASSIC, FAMILY, PARTY; MINI stays 1.
- No relative imports (`@/` only); Prisma enums from `@/generated/prisma/enums`.
- Fényjáték copy unchanged; `Hero.tsx` commented-out line unchanged.
- Before each commit: `pnpm fmt`, then `pnpm lint && pnpm typecheck && pnpm test:run` all green.

## Environment setup (once)

`src/generated/prisma` is gitignored and there is no `.env`. Run
`DIRECT_URL=postgresql://x@localhost/x DATABASE_URL=postgresql://x@localhost/x pnpm install`
(postinstall runs `prisma generate`; no DB connection needed). If `src/env.ts`
validation blocks `typecheck`/tests, supply dummy values the same way rather than
editing `env.ts`. After changing the schema, rerun `pnpm db:generate` with the
same vars.

## Review Focus

1. Old links `?decor=hofeher` / `?decor=retro` must still preselect their set — covered by a slug test in Task 1.
2. A hand-typed `?decor=manófalva` (accented) must not crash; it resolves to no selection — test in Task 1.
3. A Classic/Family/Party booking must still store `decorSet = null` and not demand a choice — `requiresDecorChoice` test in Task 1.
4. A tips string with no blank line (Hófehér, Retro) must render exactly one paragraph, unchanged — test in Task 2.
5. Admin "Díszlet" combobox and staff remote-booking radio list must offer Manófalva — derived from `ALL_DECOR_SETS`; checked in Task 4 manual QA.

---

### Task 1: Enum, migration, catalog entry, images

**Files:**

- Modify: `prisma/schema.prisma` (`enum DecorSet`)
- Create: `prisma/migrations/20261208120000_add_manofalva_decor_set/migration.sql`
- Modify: `src/lib/catalog.ts` (`DECOR_SETS`, `PACKAGES`)
- Modify: `src/lib/fetch-photos.ts` (`decorSetGalleries`)
- Modify: `src/lib/data.ts` (`DECOR_SET_IMAGES`)
- Modify: `src/app/client/[clientProfileId]/page.tsx` (`DECOR_SET_IMAGE`)
- Test: `src/lib/catalog.test.ts` (new)

**Interfaces:**

- Produces: `DecorSet.MANOFALVA`; `DECOR_SETS.MANOFALVA.tips` is a string containing exactly one `\n\n` (consumed by Task 2).

- [ ] **Step 1: Write the failing tests** in `src/lib/catalog.test.ts`:

```ts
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
    expect(ALL_DECOR_SETS.map((s) => s.key)).toEqual([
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
    for (const pkg of ['CLASSIC', 'FAMILY', 'PARTY'] as const)
      expect(requiresDecorChoice(pkg)).toBe(false);
  });
  it('says három díszlet in the package copy', () => {
    expect(buildSub(PACKAGES.CLASSIC)).toBe('40 perc · három díszlet');
    expect(buildFeatures(PACKAGES.FAMILY).features).toContainEqual({
      text: 'Fotózás három díszlettel',
      included: true,
    });
  });
});
```

- [ ] **Step 2: Run** `pnpm test:run src/lib/catalog.test.ts` — Expected: FAIL (no `MANOFALVA`, `két díszlet`).

- [ ] **Step 3: Schema + migration.** Add `MANOFALVA` after `RETRO` in `enum DecorSet`. Migration file content (what Prisma generates for an enum append; no DB is available locally, so it is hand-written):

```sql
-- AlterEnum
ALTER TYPE "DecorSet" ADD VALUE 'MANOFALVA';
```

Then `pnpm db:generate` (dummy env vars as above).

- [ ] **Step 4: Catalog.** Add `MANOFALVA` to `DECOR_SETS` after `RETRO` with the spec's slug/label/tagline/description/colors/tips (tips = paragraph 1 + `'\n\n'` + paragraph 2). Set `decorSetsIncluded: 3` on CLASSIC, FAMILY, PARTY.

- [ ] **Step 5: Images.** `fetch-photos.ts`: import `manofalva-1.jpg` … `manofalva-6.jpg` from `@/photos/2026/decor-sets/`, `MANOFALVA` gallery with alts `'Manófalva díszlet minta'`, `'Manófalva díszlet minta 2'` … `6`. `data.ts`: import `manofalva-diszlet.jpg`, `mainImage` alt `'Manófalva díszlet'`. Client portal `DECOR_SET_IMAGE.MANOFALVA` = the same `manofalva-diszlet.jpg` import.

- [ ] **Step 6: Run** `pnpm test:run src/lib/catalog.test.ts && pnpm typecheck` — Expected: PASS, no type errors (every `Record<DecorSet, …>` filled).

- [ ] **Step 7: Commit** — `pnpm fmt`, then `git add prisma src/lib src/app/client && git commit -m "Add Manófalva decor set to the catalog"`.

### Task 2: Paragraph breaks in decor tips

**Files:**

- Modify: `src/lib/utils.ts` (add `splitParagraphs`)
- Modify: `src/components/Sets.tsx:265-268` (tips rendering)
- Test: `src/lib/utils.test.ts`

**Interfaces:**

- Produces: `splitParagraphs(text: string): string[]` — splits on one or more blank lines, trims each part, drops empty parts.

- [ ] **Step 1: Write the failing tests** in `src/lib/utils.test.ts`:

```ts
describe('splitParagraphs', () => {
  it('keeps a single paragraph whole', () => {
    expect(splitParagraphs('Egy bekezdés.')).toEqual(['Egy bekezdés.']);
  });
  it('splits on a blank line', () => {
    expect(splitParagraphs('Első.\n\nMásodik.')).toEqual(['Első.', 'Második.']);
  });
  it('ignores extra blank lines and surrounding whitespace', () => {
    expect(splitParagraphs('  Első. \n\n\n Második.\n')).toEqual([
      'Első.',
      'Második.',
    ]);
  });
});
```

- [ ] **Step 2: Run** `pnpm test:run src/lib/utils.test.ts` — Expected: FAIL (`splitParagraphs` not exported).

- [ ] **Step 3: Implement** `splitParagraphs` in `src/lib/utils.ts` (split on `/\n\s*\n/`). In `Sets.tsx`, replace the single tips `<p>` with one `<p>` per `splitParagraphs(tips)` item, same classes, keyed by index, wrapped in a `div` with `flex flex-col gap-2`.

- [ ] **Step 4: Run** `pnpm test:run src/lib/utils.test.ts && pnpm typecheck` — Expected: PASS.

- [ ] **Step 5: Commit** — `pnpm fmt`, `git commit -am "Render decor tips with paragraph breaks"`.

### Task 3: Copy that names the number of sets

**Files:**

- Modify: `src/components/BookingFormNew.tsx:391`
- Modify: `src/components/Location.tsx:30`
- Modify: `src/components/LegalPage.tsx:130`

No unit test (JSX copy; Vitest has no React rendering here). Verified by grep.

- [ ] **Step 1:** `mindkét díszletben fotózunk` → `mindhárom díszletben fotózunk`.
- [ ] **Step 2:** `Belvárosi stúdiónkban két karácsonyi díszlettel várunk benneteket.` → `Belvárosi stúdiónkban három karácsonyi díszlettel várunk benneteket.`
- [ ] **Step 3:** `A stúdióban két díszlet található: Hófehér és Retro.` → `A stúdióban három díszlet található: Hófehér, Retro és Manófalva.`
- [ ] **Step 4: Verify** `grep -rnE 'mindkét díszlet|két (karácsonyi )?díszlet' src --include=*.tsx --include=*.ts | grep -v generated` — Expected: only the commented-out `Hero.tsx` line (if it matches) and nothing else.
- [ ] **Step 5: Commit** — `pnpm fmt`, `git commit -am "Update copy for three decor sets"`.

### Task 4: Full verification and manual QA

- [ ] **Step 1:** `pnpm lint && pnpm fmt:check && pnpm typecheck && pnpm test:run` — Expected: all pass.
- [ ] **Step 2:** Push the branch (`git push -u origin claude/vigilant-franklin-4em6kg`). No PR unless the user asks.
- [ ] **Step 3: Manual QA list** for the user (needs a running app with DB, out of scope here): homepage shows Manófalva third with gallery, colors and two-paragraph tips; selecting it and booking Mini carries `?decor=manofalva` into the form and the Mini picker shows three options; Classic form says "mindhárom díszletben"; staff remote-booking Mini radio and admin shooting "Díszlet" combobox list Manófalva; client portal of a Mini Manófalva booking shows the Manófalva cover; migration applies on deploy (`prisma migrate deploy`).
