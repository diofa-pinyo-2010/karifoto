'use client';

import Image from 'next/image';
import { useEffect, useState } from 'react';

import { ArrowRightIcon, ShirtIcon } from 'lucide-react';

import { useBookingSelection } from '@/components/BookingSelectionProvider';
import { PhotoGallery } from '@/components/PhotoGallery';
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from '@/components/ui/accordion';
import { Button } from '@/components/ui/button';
import { Card, CardFooter } from '@/components/ui/card';
import { MOBILE_BREAKPOINT } from '@/hooks/use-mobile';
import { ALL_PACKAGES, packageIncludesAddOn } from '@/lib/catalog';
import { decorSetSections, lightPlaySection } from '@/lib/data';
import { cn, splitParagraphs } from '@/lib/utils';

type DecorSetSectionData = (typeof decorSetSections)[number];

/**
 * `sizes` nélkül a `next/image` a statikus import natív szélességéből
 * (több ezer px) ad 1x/2x `srcset`-et, így telefonon is a 3840px-es
 * változat jön le. A kártyák `sm` alatt két oszlopban a viewport felét
 * (a harmadik középre kerül, ugyanakkorában), `sm`-től három oszlopban a
 * harmadát, `lg`-től a `max-w-5xl` sáv harmadát kapják.
 */
const NAV_CARD_IMAGE_SIZES =
  '(min-width: 1024px) 330px, (min-width: 640px) 33vw, 50vw';

/**
 * A díszlet- és fényjáték-szekciók fő képe (main image): `lg` alatt teljes szélesség,
 * fölötte a kétoszlopos rács egyik oszlopa, amit a `brand-shell` 1240px-es
 * maximuma ~540px-nél megfog.
 */
const SECTION_IMAGE_SIZES =
  '(min-width: 1240px) 540px, (min-width: 1024px) 50vw, 100vw';

export function Sets() {
  const { light, toggleLight } = useBookingSelection();

  return (
    <section
      id="diszletek"
      className="scroll-mt-10 bg-brand-cream font-brand-sans text-brand-ink"
    >
      <div className="brand-shell py-4">
        <div className="flex flex-col gap-10 lg:gap-12">
          <div className="text-center">
            <p className="brand-eyebrow">Díszleteink</p>
            <h2 className="brand-heading">
              Három mesés világ, ahol
              <br />
              <em>Ti vagytok a középpontban.</em>
            </h2>
          </div>
          <nav
            aria-label="Díszletek"
            className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:mx-auto lg:max-w-5xl"
          >
            {decorSetSections.map(({ key, anchor, label, mainImage }) => (
              <a
                key={key}
                href={`#${anchor}`}
                className="max-sm:last:col-span-2 max-sm:last:mx-auto max-sm:last:w-[calc(50%-0.375rem)]"
              >
                <Card className="gap-0 shadow">
                  <Image
                    src={mainImage}
                    alt={mainImage.alt}
                    sizes={NAV_CARD_IMAGE_SIZES}
                    className="aspect-4/3 w-full object-cover"
                  />
                  <CardFooter className="p-3 lg:p-(--card-spacing)">
                    <Button
                      size="lg"
                      className="group w-full tracking-wide uppercase lg:text-lg"
                      variant="outline"
                    >
                      {label}
                      <ArrowRightIcon className="hidden transition-transform group-hover:translate-x-1 lg:block" />
                    </Button>
                  </CardFooter>
                </Card>
              </a>
            ))}
          </nav>
          <p className="text-base text-brand-muted lg:mx-auto lg:max-w-2xl lg:text-xl">
            2026-ban három csodálatos díszlettel várunk benneteket. Mesés téli
            varázslat, vagy otthonos meghitt hangulat? Nézzétek meg korábbi
            képeinket, és találjátok meg a hozzátok illőt.
          </p>
          <ChristmasSeparator />
          <div>
            {decorSetSections.map((set) => {
              return <SetSection key={set.key} set={set} />;
            })}
          </div>
          <section
            id={lightPlaySection.anchor}
            className="grid gap-6 rounded-md border border-[#d5c5ab] bg-[#ece5d9] p-5 sm:p-8 lg:grid-cols-2 lg:gap-x-16"
          >
            <div className="flex flex-col gap-2 lg:gap-3 lg:self-end">
              <p className="text-brand-muted uppercase">
                {lightPlaySection.tagline}
              </p>
              <h2 className="font-display text-4xl font-bold lg:text-6xl">
                {lightPlaySection.label}
              </h2>
              <p className="text-brand-muted">{lightPlaySection.description}</p>
            </div>
            <Image
              src={lightPlaySection.mainImage}
              alt={lightPlaySection.mainImage.alt}
              sizes={SECTION_IMAGE_SIZES}
              className="rounded-lg ring-1 ring-black/10 lg:col-start-2 lg:row-span-2 lg:row-start-1"
            />
            <p className="text-brand-muted">
              A{' '}
              <a
                href="#csomagok"
                className="text-brand-night underline underline-offset-2 hover:text-brand-muted"
              >
                {ALL_PACKAGES.filter((p) =>
                  packageIncludesAddOn(p.key, 'LIGHT_PLAY'),
                )
                  // do not show the Party here because it's not available on the site now.
                  .filter((p) => p.label !== 'Party')
                  .map((p) => p.label)
                  .join(', ')}
              </a>{' '}
              csomag alapból tartalmazza, de bármelyik másik csomaghoz is külön
              kérhető az{' '}
              <a
                href="#foglalas"
                className="text-brand-night underline underline-offset-2 hover:text-brand-muted"
              >
                időpontfoglalás
              </a>{' '}
              során.
            </p>
            <a
              href="#foglalas"
              onClick={() => {
                if (!light) toggleLight();
              }}
              // className="rounded-md border border-brand-champagne bg-brand-champagne/20 hover:bg-brand-champagne/40 transition-colors  px-6 py-3 text-center font-bold text-brand-ink/80 uppercase lg:self-start"
              className="my-4 flex h-12 items-center justify-center rounded-lg border border-brand-champagne px-4 py-3 text-sm font-semibold transition-colors duration-200 hover:bg-brand-champagne/40 lg:my-0"
            >
              {light ? 'Kiválasztva ✓' : 'Tedd ezt is a kosárba →'}
            </a>
            <PhotoGallery
              photos={lightPlaySection.gallery}
              targetRowHeight={120}
            />
          </section>
        </div>
      </div>
    </section>
  );
}

function ChristmasSeparator({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 400 24"
      aria-hidden="true"
      // className="mx-auto my-12 w-full max-w-sm text-[#c8a97e]"
      className={cn('mx-auto w-full max-w-sm text-[#c8a97e]', className)}
      fill="currentColor"
    >
      <g stroke="currentColor" strokeWidth="1">
        <line x1="0" y1="12" x2="168" y2="12" />
        <line x1="232" y1="12" x2="400" y2="12" />
      </g>
      <path d="M200 2Q201.5 10.5 210 12Q201.5 13.5 200 22Q198.5 13.5 190 12Q198.5 10.5 200 2Z" />
      <path d="M180 9.5L182.5 12L180 14.5L177.5 12Z" />
      <path d="M220 9.5L222.5 12L220 14.5L217.5 12Z" />
    </svg>
  );
}

function SetSection({ set }: { set: DecorSetSectionData }) {
  const {
    key,
    anchor,
    tagline,
    label,
    description,
    mainImage,
    colors,
    gallery,
    tips,
  } = set;
  const [openTips, setOpenTips] = useState<string[]>([]);
  const { decorKey, selectDecorSet } = useBookingSelection();

  const selected = decorKey === key;

  useEffect(() => {
    if (window.innerWidth >= MOBILE_BREAKPOINT) setOpenTips(['tip']);
  }, []);

  return (
    <section id={anchor} className="flex scroll-mt-8 flex-col gap-12">
      <div className="grid gap-6 lg:grid-cols-2 lg:gap-x-16">
        <div className="flex flex-col gap-2 lg:gap-3 lg:self-end">
          <p className="text-brand-muted uppercase">{tagline}</p>
          <h2 className="font-display text-4xl font-bold lg:text-6xl">
            {label}
          </h2>
          <p className="text-brand-muted">{description}</p>
        </div>

        <Image
          src={mainImage}
          alt={mainImage.alt}
          sizes={SECTION_IMAGE_SIZES}
          className="rounded-lg ring-1 ring-black/10 lg:col-start-2 lg:row-span-2 lg:row-start-1"
        />

        <div className="flex flex-col gap-6 lg:gap-8 lg:self-start">
          {colors != null && (
            <div className="flex flex-col gap-2">
              <p className="text-sm">Uralkodó színek</p>
              <div className="flex flex-wrap items-center gap-2">
                {colors.map((color) => (
                  <span
                    key={color.name}
                    className="flex items-center gap-2 rounded-full border bg-white/70 py-1.5 pr-3 pl-2 text-sm"
                  >
                    <i
                      className="block size-3 rounded-full border border-black/10"
                      style={{ background: color.hex }}
                    />
                    {color.name}
                  </span>
                ))}
              </div>
            </div>
          )}
          <a
            href="#foglalas"
            onClick={() => selectDecorSet(key)}
            className="rounded-md bg-brand-champagne px-6 py-3 text-center font-bold text-brand-ink/80 uppercase lg:self-start"
          >
            {selected ? 'Kiválasztva ✓' : 'Ezt szeretném →'}
          </a>
        </div>
      </div>
      <div className="grid gap-6 lg:grid-cols-[2fr_3fr] lg:items-start lg:gap-x-16">
        <div className="flex min-w-0 flex-col gap-4">
          <h3 className="text-lg font-bold text-brand-muted">
            Képek ebben a díszletben
          </h3>
          <PhotoGallery photos={gallery} />
        </div>
        <Accordion
          value={openTips}
          onValueChange={setOpenTips}
          className="rounded-md border border-brand-taken-edge bg-brand-champagne/10 px-2 lg:order-first lg:mt-11"
        >
          <AccordionItem value="tip">
            <AccordionTrigger className="flex items-center gap-2 text-sm font-medium text-brand-muted">
              <ShirtIcon className="size-4 text-brand-champagne" />
              Öltözködési tippek: {label}
            </AccordionTrigger>
            <AccordionContent>
              <div className="flex flex-col gap-2">
                {splitParagraphs(tips).map((paragraph, index) => (
                  <p
                    key={index}
                    className="text-sm leading-relaxed text-brand-muted"
                  >
                    {paragraph}
                  </p>
                ))}
              </div>
            </AccordionContent>
          </AccordionItem>
        </Accordion>
      </div>
      <ChristmasSeparator className="mb-10 lg:mb-20" />
    </section>
  );
}
