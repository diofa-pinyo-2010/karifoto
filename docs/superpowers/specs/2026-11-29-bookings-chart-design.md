# Foglalások chart a statisztika oldalon — design

## Cél

A `/admin/stats` oldalon látszódjon, hogyan érkeztek a foglalások a szezon
során: naponta hány `PhotoShooting` jött létre.

## Mit építünk

- Új, teljes szélességű kártya a „Fotózások” kártya alatt, címe **Foglalások**,
  benne egy shadcn Area chart.
- X tengely: nap (Budapest szerinti naptári nap). Y tengely: aznap létrehozott
  `PhotoShooting`-ok száma (`createdAt` alapján).
- **A lemondott fotózások is benne vannak**, mert a foglalás maga megtörtént.
  Minden `PhotoShooting` sor számít (az ajándék fotózások is).
- Időtartam: **az első foglalás napjától az utolsó foglalás napjáig**. A köztes,
  foglalás nélküli napok 0-val szerepelnek, így a görbe nem torzul.
- Ha nincs egyetlen foglalás sem, a chart helyett egy rövid üres állapot szöveg
  jelenik meg. _(ezt én döntöttem el)_

## Nem cél

- Lemondottak külön sávként, kumulatív görbe, időtartam-választó.
- Trend-százalék a láblécben (a shadcn példával ellentétben).

## Megközelítések

1. **Kiválasztva: számolás a meglévő `getAdminStats` adataiból.** Ez már minden
   shootingot betölt és cache-el. Elég egy tiszta függvény, nincs új
   lekérdezés, a „Frissítés” gomb ezt is frissíti, és Vitesttel tesztelhető.
2. Külön SQL `GROUP BY` lekérdezés. Elvetettük: az adat már be van töltve,
   és az időzóna-logika SQL-be kerülne a `getBudapestDayKey` helyett.
3. Kliensoldali bontás. Elvetettük: ott a böngésző időzónája csúszhat, és nem
   tesztelhető.

## Felépítés

- **`src/lib/admin-stats.ts`**: új tiszta függvény, ami a shootingok
  `createdAt`-jait `getBudapestDayKey`-jel napokra bontja, és a min–max nap
  között minden napra visszaad egy `{ day: 'yyyy-MM-dd', count }` elemet.
  Ennek az eredménye bekerül a `buildAdminStats()` kimenetébe
  (`dailyBookings`).
- **`src/lib/queries.ts`**: az `ADMIN_STATS_CACHE_VERSION` értéke `v4` → `v5`,
  mert változik a cache-elt adat alakja.
- **shadcn `chart` komponens**: `pnpm dlx shadcn add chart`, ami a `recharts`-ot
  is behozza.
- **Új kliens komponens** (`'use client'`), pl. `src/components/BookingsChart.tsx`:
  `Card` + `ChartContainer` + `AreaChart`, `var(--chart-1)` színnel.
  - X tengely tick: rövid magyar dátum (pl. „nov. 12.”), a formatter a
    `src/lib/formatters.ts`-ben él, Budapest időzónában. A `day` kulcs
    `Date`-té alakításánál figyelni kell, hogy ne csússzon el a nap.
  - Tooltip: a dátum és „N foglalás”.
  - Lábléc _(ezt én döntöttem el)_: az összes foglalás száma és az időtartam
    (első nap – utolsó nap).
  - Görbe típusa _(ezt én döntöttem el)_: `monotone`, mert a `natural` 0 alá is
    belenghet ott, ahol a napok ritkásak.
- **`stats/page.tsx`**: a szerver komponens átadja a `stats.dailyBookings`
  tömböt az új komponensnek.

## Tesztek

Vitest az új tiszta függvényre: üres bemenet; egyetlen nap; hézag 0-val
kitöltve; Budapest-éjfél határ (pl. 23:30 UTC = másnap Budapesten); lemondott
fotózás is beleszámít.

## A kivitelezőre bízva

- Tick-sűrűség és `interval` beállítása, a chart magassága.
- A komponens pontos neve és helye.
