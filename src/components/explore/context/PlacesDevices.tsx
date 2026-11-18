import { useId } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api, number } from '../../../api';
import {
  platformFamilies,
  type ContextMix,
  type ContextMonth,
  type ContextPlaces,
  type ContextSeries,
} from '../../../shared/explore-context';
import { QueryFeedback } from '../../QueryFeedback';
import { sentence } from '../format';

const dayFormat = new Intl.DateTimeFormat('en', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  timeZone: 'UTC',
});
const monthFormat = new Intl.DateTimeFormat('en', {
  month: 'short',
  year: 'numeric',
  timeZone: 'UTC',
});
/** Days and months are local calendar labels already, so format them in UTC. */
const day = (value: string) => dayFormat.format(new Date(value + 'T12:00:00Z'));
const monthLabel = (value: string) =>
  monthFormat.format(new Date(value + '-01T12:00:00Z'));

/** Seven identity colours; slot 0 is the neutral for everything else. */
type Slots = Record<string, number>;
const familySlots: Slots = Object.fromEntries(
  platformFamilies.map(({ key }, index) => [
    key,
    key === 'other' ? 0 : index + 1,
  ]),
);
const neutral = new Set(['unknown', 'unrecognized']);
function countrySlots(countries: ContextSeries[]): Slots {
  let next = 0;
  return Object.fromEntries(
    countries.map(({ key }) => [
      key,
      neutral.has(key) || next >= 7 ? 0 : ++next,
    ]),
  );
}

type Named = Record<string, string>;
const describe = (values: ContextMix[], names: Named) =>
  values.map((item) => `${names[item.key]} ${number(item.count)}`).join(' · ');
const sum = (values: ContextMix[]) =>
  values.reduce((total, item) => total + item.count, 0);

function Mix({
  values,
  names,
  slots,
}: {
  values: ContextMix[];
  names: Named;
  slots: Slots;
}) {
  // The text beside every bar names each part, so the bar itself is decorative.
  return (
    <span className="context-mix" aria-hidden="true">
      {values.map((item) => (
        <span
          key={item.key}
          data-slot={slots[item.key] ?? 0}
          style={{ flexGrow: item.count }}
          title={`${names[item.key]}: ${sentence(item.count, 'event')}`}
        />
      ))}
    </span>
  );
}

function SeriesList({
  label,
  series,
  slots,
}: {
  label: string;
  series: ContextSeries[];
  slots: Slots;
}) {
  return (
    <ul className="context-series" aria-label={label}>
      {series.map((item) => (
        <li key={item.key}>
          <span
            className="context-swatch"
            data-slot={slots[item.key] ?? 0}
            aria-hidden="true"
          />
          <div>
            <strong>{item.name}</strong>
            <span>
              {sentence(item.events, 'event')} on{' '}
              {sentence(item.days, 'recorded day')}
            </span>
            <small>
              First recorded {day(item.first_day)} · last recorded{' '}
              {day(item.last_day)}
            </small>
          </div>
        </li>
      ))}
    </ul>
  );
}

function MonthMix({
  label,
  months,
  pick,
  series,
  slots,
  missing,
}: {
  label: string;
  months: ContextMonth[];
  pick: 'devices' | 'places';
  series: ContextSeries[];
  slots: Slots;
  /** What an eligible event without a value is called, when it is left out. */
  missing?: string;
}) {
  const names: Named = Object.fromEntries(
    series.map((item) => [item.key, item.name]),
  );
  const years = new Map<string, ContextMonth[]>();
  for (const month of months) {
    const year = month.month.slice(0, 4);
    years.set(year, [...(years.get(year) ?? []), month]);
  }
  const latest = months.at(-1)?.month.slice(0, 4);
  const note = (eligible: number, counted: number) =>
    !eligible
      ? 'No extended-export events recorded'
      : missing && eligible > counted
        ? `${counted ? ' · ' : ''}${number(eligible - counted)} ${missing}`
        : '';
  return (
    <div className="context-months" role="group" aria-label={label}>
      {[...years].map(([year, rows]) => {
        const totals = new Map<string, number>();
        for (const row of rows)
          for (const item of row[pick])
            totals.set(item.key, (totals.get(item.key) ?? 0) + item.count);
        const values = series.flatMap(({ key }) =>
          totals.has(key) ? [{ key, count: totals.get(key)! }] : [],
        );
        const eligible = rows.reduce((total, row) => total + row.eligible, 0);
        return (
          <details key={year} open={year === latest}>
            <summary>
              <span className="context-month">
                <span className="context-month-head">
                  <strong>{year}</strong>
                  <span>{sentence(eligible, 'event')}</span>
                </span>
                <Mix values={values} names={names} slots={slots} />
                <small>
                  {describe(values, names)}
                  {note(eligible, sum(values))}
                </small>
              </span>
            </summary>
            <ol>
              {rows.map((row) => (
                <li key={row.month} className="context-month">
                  <span className="context-month-head">
                    <strong>{monthLabel(row.month)}</strong>
                    <span>{sentence(row.eligible, 'event')}</span>
                  </span>
                  <Mix values={row[pick]} names={names} slots={slots} />
                  <small>
                    {describe(row[pick], names)}
                    {note(row.eligible, sum(row[pick]))}
                  </small>
                </li>
              ))}
            </ol>
          </details>
        );
      })}
    </div>
  );
}

export function PlacesDevices({ query }: { query: string }) {
  const places = useQuery({
    queryKey: ['explore-context', query, 'places'],
    queryFn: () => {
      const params = new URLSearchParams(query);
      params.set('view', 'places');
      return api<ContextPlaces>('/api/explore/context?' + params);
    },
  });
  const { data } = places;
  const devicesId = useId();
  const placesId = useId();
  const familyNames: Named = Object.fromEntries(
    platformFamilies.map(({ key, name }) => [key, name]),
  );
  const unknown = data ? data.places.placeholder + data.places.missing : 0;
  const slots = data ? countrySlots(data.places.countries) : {};
  return (
    <div className="context-view context-places">
      <QueryFeedback
        query={places}
        label="Reading recorded places and devices…"
        layout="cards"
      />
      {data && (
        <>
          <header className="context-view-heading">
            <span className="explore-card-label">OVER TIME</span>
            <h3>Places and devices over time</h3>
            <p>
              The device and the connection country your extended exports
              recorded with each counted event, by local month. Months without
              an extended-export event are gaps in the record, not proof of
              silence.
            </p>
          </header>
          <div className="explore-reference context-denominator">
            <span>
              <strong>
                {sentence(data.eligible, 'extended-export event')}
              </strong>{' '}
              in this selection.{' '}
              {data.selection > data.eligible &&
                `${sentence(data.selection - data.eligible, 'more counted event')} ${data.selection - data.eligible === 1 ? 'comes' : 'come'} from sources that record neither detail.`}
            </span>
          </div>
          {data.eligible === 0 ? (
            <p className="context-empty">
              No extended-export events in this selection. Only extended
              streaming-history exports record a platform and a connection
              country, so there is nothing to show here yet.
            </p>
          ) : (
            <>
              <section className="context-block" aria-labelledby={devicesId}>
                <h4 id={devicesId}>Devices</h4>
                <p className="context-note">
                  <strong>
                    {number(data.devices.supplied)} of{' '}
                    {sentence(data.eligible, 'extended-export event')}
                  </strong>{' '}
                  supplied a platform. The export’s platform text is grouped
                  into device families; text that is not recognized is counted
                  as Other, never guessed.
                </p>
                {data.devices.supplied === 0 ? (
                  <p className="context-empty">
                    None of these events supplied a platform, so the device
                    stays unknown.
                  </p>
                ) : (
                  <>
                    <SeriesList
                      label="Device families in this selection"
                      series={data.devices.families}
                      slots={familySlots}
                    />
                    <MonthMix
                      label="Events per device family by local month"
                      months={data.months}
                      pick="devices"
                      series={data.devices.families}
                      slots={familySlots}
                      missing="without a platform"
                    />
                    <details className="context-evidence">
                      <summary>
                        How the platform text was grouped (
                        {data.devices.raw_more.values
                          ? `${data.devices.raw.length} most common of ${number(data.devices.raw.length + data.devices.raw_more.values)} values`
                          : sentence(data.devices.raw.length, 'value')}
                        )
                      </summary>
                      <div className="table-scroll">
                        <table>
                          <caption>
                            Raw platform values in this selection and the family
                            each is counted as
                          </caption>
                          <thead>
                            <tr>
                              <th scope="col">Export value</th>
                              <th scope="col">Counted as</th>
                              <th scope="col">Events</th>
                            </tr>
                          </thead>
                          <tbody>
                            {data.devices.raw.map((item) => (
                              <tr key={item.name}>
                                <th scope="row">
                                  <code>{item.name}</code>
                                </th>
                                <td>{familyNames[item.family]}</td>
                                <td>{number(item.count)}</td>
                              </tr>
                            ))}
                            {data.devices.raw_more.values > 0 && (
                              <tr>
                                <th scope="row">
                                  {sentence(
                                    data.devices.raw_more.values,
                                    'less common value',
                                  )}
                                </th>
                                <td>Grouped by the same rules</td>
                                <td>{number(data.devices.raw_more.events)}</td>
                              </tr>
                            )}
                          </tbody>
                        </table>
                      </div>
                    </details>
                  </>
                )}
              </section>
              <section className="context-block" aria-labelledby={placesId}>
                <h4 id={placesId}>Places</h4>
                <p className="context-note">
                  This is the connection country reported by the export. A VPN
                  or roaming can make it differ from where you were.
                </p>
                <p className="context-note">
                  <strong>
                    {number(data.places.known)} of{' '}
                    {sentence(data.eligible, 'extended-export event')}
                  </strong>{' '}
                  report a country. {sentence(unknown, 'event')}{' '}
                  {unknown === 1 ? 'is' : 'are'} Unknown (
                  {number(data.places.placeholder)} with the export’s ZZ
                  placeholder, {number(data.places.missing)} with no value)
                  {data.places.unrecognized > 0 &&
                    ` and ${number(data.places.unrecognized)} carry a value that is not a two-letter country code`}
                  . They stay in every total.
                </p>
                <SeriesList
                  label="Connection countries in this selection"
                  series={data.places.countries}
                  slots={slots}
                />
                <MonthMix
                  label="Events per connection country by local month"
                  months={data.months}
                  pick="places"
                  series={data.places.countries}
                  slots={slots}
                />
              </section>
            </>
          )}
        </>
      )}
    </div>
  );
}
