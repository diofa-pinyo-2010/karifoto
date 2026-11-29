'use client';

import { Area, AreaChart, CartesianGrid, XAxis, YAxis } from 'recharts';

import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import {
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from '@/components/ui/chart';
import { countFormatter, shortDateFormatter } from '@/lib/formatters';
import { fromBudapestDayAndTime } from '@/lib/utils';

const chartConfig = {
  count: { label: 'Foglalás', color: 'var(--chart-1)' },
} satisfies ChartConfig;

// A `yyyy-MM-dd` kulcsot budapesti délként alakítjuk dátummá, így a böngésző
// időzónájától függetlenül sem csúszik el a nap.
const formatDay = (day: string) =>
  shortDateFormatter.format(fromBudapestDayAndTime(day, '12:00'));

export function BookingsChart({
  data,
}: {
  data: { day: string; count: number }[];
}) {
  const total = data.reduce((sum, { count }) => sum + count, 0);

  return (
    <Card>
      <CardHeader>
        <CardTitle>Foglalások</CardTitle>
        <CardDescription>
          Napi foglalások száma, lemondottakkal együtt
        </CardDescription>
      </CardHeader>
      {data.length === 0 ? (
        <CardContent className="text-sm text-muted-foreground">
          Még nincs foglalás.
        </CardContent>
      ) : (
        <>
          <CardContent>
            <ChartContainer
              config={chartConfig}
              className="aspect-auto h-64 w-full"
            >
              <AreaChart
                accessibilityLayer
                data={data}
                margin={{ left: 12, right: 12 }}
              >
                <CartesianGrid vertical={false} />
                <XAxis
                  dataKey="day"
                  tickLine={false}
                  axisLine={false}
                  tickMargin={8}
                  minTickGap={24}
                  tickFormatter={formatDay}
                />
                <YAxis
                  allowDecimals={false}
                  width={24}
                  tickLine={false}
                  axisLine={false}
                />
                <ChartTooltip
                  cursor={false}
                  content={
                    <ChartTooltipContent
                      indicator="line"
                      labelFormatter={(value) => formatDay(String(value))}
                    />
                  }
                />
                <Area
                  dataKey="count"
                  type="monotone"
                  fill="var(--color-count)"
                  fillOpacity={0.4}
                  stroke="var(--color-count)"
                />
              </AreaChart>
            </ChartContainer>
          </CardContent>
          <CardFooter className="flex flex-col items-start gap-2 text-sm">
            <div className="leading-none font-medium">
              Összesen {countFormatter.format(total)} foglalás
            </div>
            <div className="leading-none text-muted-foreground">
              {formatDay(data[0].day)} – {formatDay(data[data.length - 1].day)}
            </div>
          </CardFooter>
        </>
      )}
    </Card>
  );
}
