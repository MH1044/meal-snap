import { useEffect, useState } from 'preact/hooks';
import { useApp, useFormat } from '../state';
import { addDays, isoDate, lastSevenDays, shortDay, friendlyDate } from '../../lib/dates';
import { entriesBetween } from '../../lib/db';
import { sumNutrients, displayRange } from '../../lib/range';
import type { Entry, Range } from '../../lib/types';
import { Icon } from '../components/Icon';

interface Day {
  date: string;
  count: number;
  meals: number;
  kcal: Range | null;
}

export function summariseWeek(days: string[], entries: Entry[]): Day[] {
  return days.map((date) => {
    const list = entries.filter((e) => e.date === date);
    return {
      date,
      count: list.length,
      meals: new Set(list.map((e) => e.meal)).size,
      kcal: sumNutrients(list.map((e) => e.nutrients)).kcal,
    };
  });
}

export function Week() {
  const { version } = useApp();
  const fmt = useFormat();
  const today = isoDate();
  const [end, setEnd] = useState(today);
  const [days, setDays] = useState<Day[] | null>(null);
  const range = lastSevenDays(end);

  useEffect(() => {
    let live = true;
    entriesBetween(range[0]!, range[6]!).then((list) => live && setDays(summariseWeek(range, list)));
    return () => {
      live = false;
    };
  }, [end, version]);

  const max = Math.max(1, ...(days ?? []).map((d) => (fmt.hidden ? d.count : (d.kcal?.high ?? 0))));
  const logged = (days ?? []).filter((d) => d.count > 0).length;

  return (
    <section class="view week">
      <h1>Week</h1>
      <div class="daybar">
        <button type="button" class="icon-btn" onClick={() => setEnd(addDays(end, -7))} aria-label="Previous 7 days">
          <Icon name="chevronLeft" />
        </button>
        <p class="daybar__range">
          {shortDay(range[0]!)} to {friendlyDate(range[6]!, today)}
        </p>
        <button type="button" class="icon-btn" onClick={() => setEnd(addDays(end, 7))} disabled={end >= today} aria-label="Next 7 days">
          <Icon name="chevronRight" />
        </button>
      </div>
      {!days ? (
        <p class="loading">Loading…</p>
      ) : (
        <>
          <p class="hint">
            {fmt.hidden
              ? 'Foods logged each day. There are no goals or streaks here; gaps are fine.'
              : 'Estimated energy each day, shown as a range from low to high estimate. There are no goals or streaks here; gaps are fine.'}
          </p>
          <ol class="bars card" aria-label="Last seven days">
            {days.map((d) => {
              const lo = fmt.hidden ? 0 : ((d.kcal?.low ?? 0) / max) * 100;
              const hi = fmt.hidden ? (d.count / max) * 100 : ((d.kcal?.high ?? 0) / max) * 100;
              const label = fmt.hidden
                ? `${d.count} ${d.count === 1 ? 'food' : 'foods'}`
                : d.kcal
                  ? fmt.nutrient(d.kcal, 'kcal')
                  : d.count
                    ? 'energy unknown'
                    : 'nothing logged';
              return (
                <li key={d.date} class="bar">
                  <a href={d.date === today ? '#/' : `#/?d=${d.date}`} class="bar__link">
                    <span class="bar__day">{shortDay(d.date)}</span>
                    <span class="bar__track" aria-hidden="true">
                      {hi > 0 && <span class="bar__range" style={{ left: `${lo}%`, width: `${Math.max(2, hi - lo)}%` }} />}
                    </span>
                    <span class="bar__value">{label}</span>
                  </a>
                </li>
              );
            })}
          </ol>
          {!fmt.hidden && logged > 0 && <WeekAverage days={days.filter((d) => d.kcal)} />}
        </>
      )}
    </section>
  );
}

function WeekAverage({ days }: { days: Day[] }) {
  const fmt = useFormat();
  if (!days.length) return null;
  const lo = days.reduce((s, d) => s + (d.kcal?.low ?? 0), 0) / days.length;
  const hi = days.reduce((s, d) => s + (d.kcal?.high ?? 0), 0) / days.length;
  const [a, b] = displayRange({ low: lo, high: hi }, 'kcal', fmt.units);
  return (
    <p class="week__avg">
      On the {days.length} {days.length === 1 ? 'day' : 'days'} with entries, the estimate averaged {a.toLocaleString('en-GB')}–{b.toLocaleString('en-GB')} {fmt.units.energy} a day.
    </p>
  );
}
