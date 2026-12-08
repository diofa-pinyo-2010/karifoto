import type { DecorSet, Package } from '@/generated/prisma/enums';

export type AddOn = 'LIGHT_PLAY';

type AddOnDefinition = {
  label: string;
  feeInCents: number;
  photographerFeeInCents: number;
  tagline: string;
  description: string;
  tips: string;
};

export const ADD_ONS = {
  LIGHT_PLAY: {
    label: 'Fényjáték',
    feeInCents: 10000_00,
    photographerFeeInCents: 1000_00,
    tagline: 'Extra ajánlat, bármelyik díszlet mellé',
    description:
      'Sötét tónusú, különleges képeink varázslatosan idézik fel a karácsony otthonos, meghitt hangulatát.',
    tips: 'A stílust 4 éve a "HÓFEHÉR" díszlet ihlette, és idén is a díszlet megújult változatában készítjük a Fényjátékos fotókat.',
  },
} as const satisfies Record<AddOn, AddOnDefinition>;

type Feature = { text: string; included: boolean; note?: string };

type PackageDefinition = {
  slug: string;
  label: string;
  basePriceInCents: number;
  studioPriceInCents: number;
  photographerFeeInCents: number;
  editedImagesAllowance: number;
  downloadableImages: number;
  durationMinutes: number;
  decorSetsIncluded: number;
  outfitChange: boolean;
  includedAddOns: readonly AddOn[];
  visibility: 'pricingTable' | 'hidden';
  highlighted: boolean;
  maxGuests: number;
  personsIncluded: number;
};

export const PACKAGES = {
  MINI: {
    slug: 'mini',
    label: 'Mini',
    basePriceInCents: 39000_00,
    studioPriceInCents: 6000_00,
    photographerFeeInCents: 3000_00,
    editedImagesAllowance: 10,
    downloadableImages: 100,
    durationMinutes: 30,
    decorSetsIncluded: 1,
    outfitChange: false,
    includedAddOns: [],
    visibility: 'pricingTable',
    highlighted: false,
    maxGuests: 8,
    personsIncluded: 8,
  },
  CLASSIC: {
    slug: 'classic',
    label: 'Classic',
    basePriceInCents: 49000_00,
    studioPriceInCents: 9000_00,
    photographerFeeInCents: 4000_00,
    editedImagesAllowance: 15,
    downloadableImages: 150,
    durationMinutes: 40,
    decorSetsIncluded: 3,
    outfitChange: true,
    includedAddOns: [],
    visibility: 'pricingTable',
    highlighted: true,
    maxGuests: 8,
    personsIncluded: 8,
  },
  FAMILY: {
    slug: 'family',
    label: 'Family',
    basePriceInCents: 59000_00,
    studioPriceInCents: 12000_00,
    photographerFeeInCents: 5000_00,
    editedImagesAllowance: 20,
    downloadableImages: 200,
    durationMinutes: 50,
    decorSetsIncluded: 3,
    outfitChange: true,
    includedAddOns: ['LIGHT_PLAY'],
    visibility: 'pricingTable',
    highlighted: false,
    maxGuests: 8,
    personsIncluded: 8,
  },
  PARTY: {
    slug: 'party',
    label: 'Party',
    basePriceInCents: 98000_00,
    studioPriceInCents: 18000_00,
    photographerFeeInCents: 9000_00,
    editedImagesAllowance: 50,
    downloadableImages: 500,
    durationMinutes: 90,
    decorSetsIncluded: 3,
    outfitChange: true,
    includedAddOns: ['LIGHT_PLAY'],
    visibility: 'hidden',
    highlighted: false,
    maxGuests: 12,
    personsIncluded: 12,
  },
} as const satisfies Record<Package, PackageDefinition>;

const NUMBER_WORDS: Record<number, string> = { 1: 'egy', 2: 'két', 3: 'három' };

const numberWord = (n: number) => NUMBER_WORDS[n] ?? String(n);

/** Pl. `50 perc · három díszlet, fényjáték` — a csomag adataiból, nem kézzel írva. */
export function buildSub({
  durationMinutes,
  decorSetsIncluded,
  includedAddOns,
}: PackageDefinition) {
  const includes = [
    decorSetsIncluded === 1
      ? 'egy választható díszlet'
      : `${numberWord(decorSetsIncluded)} díszlet`,
    ...includedAddOns.map((addOn) => ADD_ONS[addOn].label.toLowerCase()),
  ];

  return `${durationMinutes} perc · ${includes.join(', ')}`;
}

const COMMON_FEATURE =
  'Meghitt karácsonyi fotós díszlet, kreatív kellékek, professzionális világítás';

const EDITED_IMAGES_FOOTNOTE =
  '* további szerkesztett képeket lehet kérni fotózás után';
const LIGHT_PLAY_FOOTNOTE = '** otthonos, sötétebb stílusú képek';

export function buildFeatures({
  durationMinutes,
  downloadableImages,
  editedImagesAllowance,
  decorSetsIncluded,
  outfitChange,
  includedAddOns,
}: PackageDefinition) {
  const hasLightPlay = includedAddOns.includes('LIGHT_PLAY');

  const features: Feature[] = [
    { text: `${durationMinutes} perces fotózás`, included: true },
    { text: COMMON_FEATURE, included: true },
    {
      text: `Legalább ${downloadableImages} db felhőből letölthető fotó`,
      included: true,
      note: 'a nyers képeket is átadjuk',
    },
    { text: `${editedImagesAllowance} db szerkesztett kép*`, included: true },
    {
      text:
        decorSetsIncluded === 1
          ? 'Választható díszlet'
          : `Fotózás ${numberWord(decorSetsIncluded)} díszlettel`,
      included: true,
    },
    { text: 'Átöltözés', included: outfitChange },
    {
      text: hasLightPlay ? 'Fényjátékos képek**' : 'Fényjátékos képek',
      included: hasLightPlay,
    },
  ];

  const footnotes = [
    EDITED_IMAGES_FOOTNOTE,
    ...(hasLightPlay ? [LIGHT_PLAY_FOOTNOTE] : []),
  ];

  return { features, footnotes };
}

export function packageIncludesAddOn(pkg: Package, addOn: AddOn) {
  const addOns: readonly AddOn[] = PACKAGES[pkg].includedAddOns;
  return addOns.includes(addOn);
}

function withKeys<K extends string, V extends object>(
  definitions: Record<K, V>,
) {
  return (Object.keys(definitions) as K[]).map((key) => ({
    key,
    ...definitions[key],
  }));
}

export const ALL_PACKAGES = withKeys(PACKAGES);
export const PRICING_TABLE_PACKAGES = ALL_PACKAGES.filter(
  (pkg) => pkg.visibility === 'pricingTable',
);

export const packageSlug = (pkg: Package) => {
  return PACKAGES[pkg].slug;
};
export const packageFromSlug = (slug: string | undefined): Package | null => {
  return ALL_PACKAGES.find((pkg) => pkg.slug === slug)?.key ?? null;
};
export const requiresDecorChoice = (pkg: Package) => {
  return PACKAGES[pkg].decorSetsIncluded === 1;
};

type DecorSetDefinition = {
  slug: string;
  label: string;
  tagline: string;
  description: string;
  colors: { name: string; hex: string }[];
  tips: string;
};

export const DECOR_SETS = {
  HOFEHER: {
    slug: 'hofeher',
    label: 'Hófehér',
    tagline: 'Világos, havas hangulat',
    description:
      'A már ikonikus díszletünk idén új köntösben és még varázslatosabban vár Benneteket!',
    colors: [
      { name: 'Tört fehér', hex: '#F4F1EC' },
      { name: 'Türkiz', hex: '#8FC7C9' },
      { name: 'Bézs', hex: '#E3D3BC' },
    ],
    tips: 'A világos árnyalatokból összeállított „Hófehér” díszletünkhöz legjobban a világos ruhák illenek: fehér, bézs és pasztell színekből összeállított kombinációk kiválóan mutatnak a képeken. Szintén nagyszerű hatást érhettek el, ha összehangoltan öltöztök, akár otthonos, akár elegáns ruhákban. A világos, mintás pizsamák különösen jól mutatnak a sötétebb, fényjátékos beállításoknál (lásd lentebb). Ne féljetek kreatívnak lenni, így lesz tökéletes az élmény!',
  },
  RETRO: {
    slug: 'retro',
    label: 'Retro',
    tagline: 'Családias, nosztalgikus hangulat',
    description:
      'Piros masnik a fán, kisvonat az ajándékok között, fa hintaló. A Retro díszlet a gyerekkori karácsonyok hangulatát idézi. Gyertek, kuckózzatok össze a fa mellett, és legyetek ti is egy kicsit újra gyerekek!',
    colors: [
      { name: 'Piros', hex: '#B3262E' },
      { name: 'Sötétzöld', hex: '#1F3D2E' },
      { name: 'Krém', hex: '#EBDDC4' },
    ],
    tips: 'A piros, zöld és krém árnyalataiból összeállított „Retro” díszletünkhöz a kockás, kötött és vintage hatású ruhák illenek a legjobban: bordó és zöld pulóverek, kockás ingek és szoknyák, mintás pizsamák, kötött sapkák és sálak. A krémszínű, természetes anyagok is nagyon szépen mutatnak a meleg fények között. Ha összehangolt színekben öltöztök, a kép még harmonikusabb lesz; nagy feliratokat és feltűnő logókat érdemes kerülni, így a képek időtlenek maradnak.',
  },
  MANOFALVA: {
    slug: 'manofalva',
    label: 'Manófalva',
    tagline: 'Játékos, mesebeli hangulat',
    description:
      'Piros-fehér csíkos fal, aranyszalagos karácsonyfa, a kandalló mellett pedig ott a Mikulás postaládája. Manófalván már minden készen áll a karácsonyra, csak ti hiányoztok! Gyertek, nézzetek körül együtt: vajon hány manót találtok?',
    colors: [
      { name: 'Piros', hex: '#C0141C' },
      { name: 'Zöld', hex: '#2E6B34' },
      { name: 'Arany', hex: '#D4A017' },
    ],
    tips: 'Manófalvához a piros, a fehér, a bézs és az arany illik a legjobban. Egy fehér vagy bézs kötött pulcsi szépen kiemelkedik a színes háttérből, egy piros ruha pedig igazi karácsonyi hangulatot ad a képnek. Az aranyat elég egy apró részletben megjeleníteni, például egy hajcsatban vagy ékszerben.\n\nNem kell egyformába öltöznötök: jól mutat együtt, ha valaki pirosat visel, a többiek pedig fehéret vagy bézst választanak.',
  },
} as const satisfies Record<DecorSet, DecorSetDefinition>;

export const ALL_DECOR_SETS = withKeys(DECOR_SETS);

export const decorSetSlug = (set: DecorSet) => {
  return DECOR_SETS[set].slug;
};

export const decorSetFromSlug = (slug: string | undefined): DecorSet | null => {
  return ALL_DECOR_SETS.find((set) => set.slug === slug)?.key ?? null;
};
