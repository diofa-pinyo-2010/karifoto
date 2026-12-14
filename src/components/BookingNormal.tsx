import { GiftIcon } from 'lucide-react';

import { BookingTable } from '@/components/BookingTable';
import { fetchTimeSlotsPublic } from '@/lib/queries';
import { groupByDay } from '@/lib/utils';

export async function BookingNormal() {
  const normalTimeSlots = await fetchTimeSlotsPublic();

  const groupedSlots = groupByDay(normalTimeSlots, (slot) => slot.startTime);
  const nextSixDays = new Map([...groupedSlots].slice(0, 6));

  return (
    <section
      id="foglalas-vip"
      className="brand-section bg-[#ede8de] bg-[radial-gradient(ellipse_at_0%_30%,#d5e1d947,transparent_50%)]"
    >
      <div className="brand-shell flex flex-col gap-9 sm:px-10 lg:flex-row-reverse lg:justify-center lg:gap-20 lg:px-12">
        <div className="flex-1">
          <p className="brand-eyebrow">VIP időpontok</p>
          <h2 className="brand-heading">
            A legjobb időpontok
            <br />
            <em>Karácsony közelében</em>
          </h2>
          <div className="mt-7 flex max-w-xl items-start gap-3.5 rounded-[10px] border border-l-[3px] border-[#e3d6c1] border-l-brand-champagne bg-brand-paper px-[18px] py-4 shadow-[0_8px_30px_#2a49340d] sm:gap-4 sm:px-[22px] sm:py-5">
            <span className="grid size-10 shrink-0 place-items-center rounded-full bg-[#f3e7d4] text-[#a47a45]">
              <GiftIcon className="size-5" strokeWidth={1.7} aria-hidden />
            </span>
            <p className="text-[15px] leading-[1.6] font-medium sm:text-[17px]">
              A{' '}
              <strong className="font-bold text-brand-accent">
                december 24. előtti
              </strong>{' '}
              időpontoknál átadjuk az összes fotót még karácsony előtt!
            </p>
          </div>
        </div>
        <BookingTable
          label="A legjobb időpontok"
          groupedTimeSlots={nextSixDays}
          className="w-full flex-1"
        />
      </div>
    </section>
  );
}
