# Foglalások chart Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Full-width „Foglalások” card on `/admin/stats` with a shadcn Area chart of PhotoShootings created per Budapest day.

**Architecture:** `buildAdminStats()` (pure, already receives every shooting) gains a `dailyBookings` series computed by a private helper; the cached `getAdminStats` carries it to the server page, which passes it to a new `'use client'` chart card.

**Tech Stack:** Next.js 16, shadcn/ui `chart` (recharts), date-fns / date-fns-tz, Vitest.

**Spec:** `docs/superpowers/specs/2026-11-29-bookings-chart-design.md`

## Global Constraints

- Cancelled shootings count; every `PhotoShooting` row counts (gifts too).
- Range: first booking day → last booking day (not today); gap days present with `count: 0`.
- Day bucketing only via `getBudapestDayKey` (`@/lib/utils`); display formatting only via `src/lib/formatters.ts` (Budapest tz).
- No relative imports (`@/` only). Export a symbol only when another file imports it.
- Hungarian UI copy; Hungarian comments in files that already use them.
- Bump `ADMIN_STATS_CACHE_VERSION` `'v4'` → `'v5'` in `src/lib/queries.ts`.
- Curve `type="monotone"`, colour `var(--chart-1)`. No trend % footer.
- Branch `feat/bookings-chart`; never commit/push to `main`.

## Review Focus

- Shooting created 23:30 UTC on Nov 30 → must land on Budapest Dec 1 (test in Task 1).
- Range spanning DST end (Oct 25 2026, 03:00→02:00) → no duplicated/skipped day (test in Task 1).
- Unsorted input → series still ascending by day (test in Task 1).
- Zero shootings → empty array; card shows empty-state text, no chart (Task 1 test + Task 2 render branch).
- X tick label from `'yyyy-MM-dd'` key must not shift a day in a non-Budapest browser → convert via `fromBudapestDayAndTime(day, '12:00')` before formatting (Task 2).

---

### Task 1: `dailyBookings` in admin stats

**Files:**
- Modify: `src/lib/admin-stats.ts` (type `AdminStats` ~L59, `buildAdminStats` ~L86–156)
- Modify: `src/lib/queries.ts:843`
- Test: `src/lib/admin-stats.test.ts`

**Interfaces:**
- Produces: `AdminStats.dailyBookings: { day: string; count: number }[]` — `day` is `'yyyy-MM-dd'` Budapest key, ascending, contiguous. Available as `stats.dailyBookings` from `getAdminStats()`.

- [ ] **Step 1: Write failing tests** in a new `describe('dailyBookings')` block, using existing `makeShooting({ createdAt })` and `buildAdminStats({ shootings, ledgerSums: [] }).dailyBookings`:
  - `it('is empty without shootings')` → `[]`.
  - `it('counts a single day')`: two shootings `2026-11-10T09:00Z`, `2026-11-10T15:00Z` → `[{ day: '2026-11-10', count: 2 }]`.
  - `it('fills gaps with zero')`: `2026-11-10T09:00Z`, `2026-11-13T09:00Z` → days `10,11,12,13` with counts `1,0,0,1`.
  - `it('buckets by Budapest day')`: `2026-11-30T23:30Z` → `[{ day: '2026-12-01', count: 1 }]`.
  - `it('includes cancelled shootings')`: one with `status: PhotoShootingStatus.CANCELLED` → count 1.
  - `it('sorts unsorted input')`: pass `11-12` before `11-10` → first entry `'2026-11-10'`.
  - `it('steps one day across DST end')`: `2026-10-24T10:00Z`, `2026-10-26T10:00Z` → exactly 3 entries `24,25,26`.

- [ ] **Step 2: Run** `pnpm test:run src/lib/admin-stats.test.ts` — Expected: new cases FAIL (`dailyBookings` undefined).

- [ ] **Step 3: Implement** non-exported `buildDailyBookings(shootings: Pick<PhotoShooting, 'createdAt'>[]): { day: string; count: number }[]` in `admin-stats.ts`; add `dailyBookings` to `AdminStats` and to the `buildAdminStats` return. Count per `getBudapestDayKey(createdAt)`; take min/max key (string compare works); walk days with `format(addDays(parseISO(day), 1), 'yyyy-MM-dd')` (calendar arithmetic, same as `dayBounds` in utils — DST-safe).

- [ ] **Step 4: Bump** `ADMIN_STATS_CACHE_VERSION` to `'v5'` in `src/lib/queries.ts`.

- [ ] **Step 5: Run** `pnpm test:run src/lib/admin-stats.test.ts` — Expected: all PASS.

- [ ] **Step 6: Commit**

```bash
git add src/lib/admin-stats.ts src/lib/admin-stats.test.ts src/lib/queries.ts
git commit -m "feat(stats): daily bookings series"
```

### Task 2: Foglalások chart card

**Files:**
- Create (CLI): `src/components/ui/chart.tsx` via `pnpm dlx shadcn@latest add chart` (adds `recharts` to `package.json`)
- Create: `src/components/BookingsChart.tsx`
- Modify: `src/app/admin/(protected)/stats/page.tsx` (after the „Fotózások” `Card`)

**Interfaces:**
- Consumes: `stats.dailyBookings` from Task 1.
- Produces: `export function BookingsChart({ data }: { data: { day: string; count: number }[] })`.

- [ ] **Step 1: Install** `pnpm dlx shadcn@latest add chart`. Expected: `src/components/ui/chart.tsx` created, `recharts` in dependencies. If the CLI wants to overwrite `card.tsx` or other existing files, decline.

- [ ] **Step 2: Implement `BookingsChart`** (`'use client'`), modelled on the shadcn `ChartAreaDefault` example:
  - `chartConfig = { count: { label: 'Foglalás', color: 'var(--chart-1)' } } satisfies ChartConfig`.
  - `CardHeader`: `CardTitle` „Foglalások”, `CardDescription` „Naponta létrejött fotózások, lemondottakkal együtt”.
  - `data.length === 0` → `CardContent` with muted text „Még nincs foglalás.” and no chart/footer.
  - `AreaChart` with `CartesianGrid vertical={false}`, `XAxis dataKey="day"` (`tickLine={false} axisLine={false} tickMargin={8} minTickGap={24}`), `YAxis allowDecimals={false} width={24} tickLine={false} axisLine={false}`, `Area dataKey="count" type="monotone" fill/stroke="var(--color-count)" fillOpacity={0.4}`.
  - Day label helper (module-private): `shortDateFormatter.format(fromBudapestDayAndTime(day, '12:00'))` → „nov. 12.”; used by `XAxis tickFormatter` and `ChartTooltipContent labelFormatter` (`indicator="line"`).
  - `CardFooter`: „Összesen {sum} foglalás” (sum via `countFormatter`) and muted line „{első nap} – {utolsó nap}” using `dateWithYearFormatter` on the same noon conversion.
  - `ChartContainer className="aspect-auto h-64 w-full"`.

- [ ] **Step 3: Wire up** in `stats/page.tsx`: `<BookingsChart data={stats.dailyBookings} />` as the last child of the page container.

- [ ] **Step 4: Verify** `pnpm typecheck && pnpm lint && pnpm fmt && pnpm test:run` — Expected: all clean. (Browser check is the user's manual QA.)

- [ ] **Step 5: Commit**

```bash
git add package.json pnpm-lock.yaml src/components/ui/chart.tsx src/components/BookingsChart.tsx "src/app/admin/(protected)/stats/page.tsx"
git commit -m "feat(stats): Foglalások area chart"
```
