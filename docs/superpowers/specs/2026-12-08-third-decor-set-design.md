# Third decor set: Manófalva

## Intent

The studio has a third Christmas decor set this season, **Manófalva**, next to
Hófehér and Retro. Clients should see it on the homepage, be able to pick it on
the Mini package, and every package/legal text that says "two sets" should say
three.

## Goals / non-goals

- Goal: Manófalva is a full catalog decor set — homepage section with main image
  and gallery, selectable on Mini (public form and staff remote-booking form),
  stored on `BookingIntent` / `PhotoShooting`, labelled everywhere sets are shown.
- Goal: Classic, Family and Party include **all three** sets (the shoot length is
  unchanged — confirmed OK).
- Non-goal: letting multi-set packages choose a subset ("2 of 3"). Deliberately
  postponed; it would turn `decorSet` into a list.
- Non-goal: Fényjáték changes — it is still shot in the Hófehér set, its copy
  stays.
- Anti-goal: changing what `decorSet = null` means for past shootings in a way
  that breaks how they render.

## Approaches considered

1. **Pick 2 of 3** — `decorSet` becomes `DecorSet[]`, checkbox picker capped at
   `decorSetsIncluded`, backfill old rows. Most work. Not chosen for now.
2. **Multi-set packages get all 3** — one new enum value, `null` keeps meaning
   "every set". **Chosen** (cheapest; time per shoot is fine).
3. **Pick on the day** — nothing stored for multi-set packages. Not chosen: the
   studio could not plan.

## Design

**Schema.** Add `MANOFALVA` to `enum DecorSet` in `prisma/schema.prisma` via a
normal generated migration (`ALTER TYPE "DecorSet" ADD VALUE 'MANOFALVA'`). No
other column changes. `decorSet = null` on a multi-set booking now reads as
"all sets"; historic rows were "both sets", which renders the same (no label).

**Catalog** (`src/lib/catalog.ts`, `DECOR_SETS`, after `RETRO`):

- key `MANOFALVA`, slug `manofalva`, label `Manófalva`
- tagline: `Játékos, mesebeli hangulat`
- description: `Piros-fehér csíkos fal, aranyszalagos karácsonyfa, a kandalló
  mellett pedig ott a Mikulás postaládája. Manófalván már minden készen áll a
  karácsonyra, csak ti hiányoztok! Gyertek, nézzetek körül együtt: vajon hány
  manót találtok?`
- colors (hex picked from `manofalva-diszlet.jpg`; my call):
  Piros `#C0141C`, Zöld `#2E6B34`, Arany `#D4A017`
- tips (two paragraphs, as given):
  `Manófalvához a piros, a fehér, a bézs és az arany illik a legjobban. Egy
  fehér vagy bézs kötött pulcsi szépen kiemelkedik a színes háttérből, egy piros
  ruha pedig igazi karácsonyi hangulatot ad a képnek. Az aranyat elég egy apró
  részletben megjeleníteni, például egy hajcsatban vagy ékszerben.` /
  `Nem kell egyformába öltöznötök: jól mutat együtt, ha valaki pirosat visel, a
  többiek pedig fehéret vagy bézst választanak.` — the paragraph break is shown: the `tips` renderer in `Sets.tsx`
  (currently a single `<p>`) splits on a blank line (`\n\n`) into separate
  paragraphs (approved).

**Packages.** `decorSetsIncluded: 3` for CLASSIC, FAMILY and PARTY, so the
generated copy reads `három díszlet` / `Fotózás három díszlettel`
(`NUMBER_WORDS[3]` already exists). `requiresDecorChoice` (`=== 1`) is unaffected.

**Images.** `src/lib/fetch-photos.ts`: `decorSetGalleries.MANOFALVA` from
`manofalva-1` … `-6.jpg`. `src/lib/data.ts`: main image
`manofalva-diszlet.jpg`. Client portal cover (`DECOR_SET_IMAGE` in
`src/app/client/[clientProfileId]/page.tsx`): the same main image.

**Copy that names the count:**

- `BookingFormNew.tsx`: `mindkét díszletben` → `mindhárom díszletben`.
- `Location.tsx`: `két karácsonyi díszlettel` → `három karácsonyi díszlettel`.
- `LegalPage.tsx`: `A stúdióban három díszlet található: Hófehér, Retro és
  Manófalva.` (approved).
- `Hero.tsx` has a commented-out "2 mesés díszlet" line — left alone.

**Everything else follows the enum** (`DECOR_SET_LABEL`, admin zod enum,
booking-intent validation, URL slug parsing, homepage sections, Mini picker),
and the `Record<DecorSet, …>` maps make typecheck fail until each has an entry.

## Left to the builder

- Whether the Mini decor picker (`BookingFormNew`, `RemoteBookingForm`) and the
  homepage set navigation in `Sets.tsx` lay out well with three items; adjust
  spacing only if they don't.
- Alt texts for the new gallery images, in the style of the existing ones.
- Dependency: the photos land via PR #228 (`add-third-decor-set`); this work is
  built on top of that branch.
