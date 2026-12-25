import type { ListeningInsights } from '../../shared/insights';
import { number } from '../../api';
import type { EntityName } from './types';
import { useLayoutEffect, useState } from 'react';
import type { CSSProperties } from 'react';
import { useHorizontalOverflow } from '../ui';
import { percent } from './format';
import { useRovingGrid } from '../use-roving-grid';

const weekdays = [
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
  'Sunday',
];

const legendSteps = [0, 0.25, 0.5, 0.75, 1];

export function WeeklyPulse({
  heatmap,
  events,
  timezone,
  name,
}: {
  heatmap: ListeningInsights['heatmap'];
  events: number;
  timezone: string;
  name: EntityName;
}) {
  const [selectedCell, setSelectedCell] = useState<number | null>(null);
  const { ref, node, more } = useHorizontalOverflow<HTMLDivElement>(
    heatmap.length,
  );
  const maxCell = Math.max(1, ...heatmap.map((cell) => cell.count));
  const peakIndex = heatmap.reduce(
    (peak, cell, index, cells) =>
      cell.count > cells[peak].count ? index : peak,
    0,
  );
  const { getCellProps, setActiveIndex } = useRovingGrid({
    count: heatmap.length,
    columns: 24,
    initialIndex: selectedCell ?? peakIndex,
  });
  const cell = heatmap[selectedCell ?? peakIndex];

  // Center the initial peak hour inside the heatmap scroller when it overflows
  // horizontally, without scrolling the page or overriding a manual selection.
  useLayoutEffect(() => {
    if (selectedCell !== null) return;
    if (!node || node.scrollWidth <= node.clientWidth + 1) return;
    const peak = node.querySelector<HTMLElement>(
      '.heatmap-cell[aria-pressed="true"]',
    );
    if (!peak) return;
    const frame = node.getBoundingClientRect();
    const box = peak.getBoundingClientRect();
    const corner = node.querySelector<HTMLElement>('.heatmap-corner');
    const stickyWidth = corner?.getBoundingClientRect().width ?? 0;
    const left = box.left - frame.left + node.scrollLeft;
    node.scrollTo?.({
      left: Math.max(0, left - (frame.width + stickyWidth - box.width) / 2),
    });
  }, [node, peakIndex, selectedCell, heatmap.length]);

  return (
    <section className="ui-panel">
      <div className="ui-panel-heading is-section">
        <div>
          <h2>Your weekly pulse</h2>
          <p>
            Choose an hour to reveal its most frequent artists. Local source
            timestamps · {timezone}.
          </p>
        </div>
        <div
          className="heatmap-legend"
          role="img"
          aria-label="Listening intensity from fewer to more events"
        >
          <span>Fewer</span>
          {legendSteps.map((strength) => (
            <span
              key={strength}
              className="heatmap-legend-swatch"
              aria-hidden="true"
              style={{ '--cell-strength': strength } as CSSProperties}
            />
          ))}
          <span>More</span>
        </div>
      </div>
      <div
        className="heatmap-frame"
        data-more-start={more.start ? '' : undefined}
        data-more-end={more.end ? '' : undefined}
      >
        <div ref={ref} className="heatmap-scroll">
          <div
            className="listening-heatmap"
            aria-label="Listening events by weekday and hour"
          >
            <span className="heatmap-corner" />
            {Array.from({ length: 24 }, (_, hour) => (
              <span className="heatmap-hour" key={hour}>
                {hour % 3 === 0 ? `${String(hour).padStart(2, '0')}` : ''}
              </span>
            ))}
            {weekdays.map((day, weekday) => (
              <div className="heatmap-row" key={day}>
                <span className="heatmap-day">{day.slice(0, 3)}</span>
                {heatmap.slice(weekday * 24, weekday * 24 + 24).map((item) => {
                  const index = weekday * 24 + item.hour;
                  const label = `${day} ${String(item.hour).padStart(2, '0')}:00: ${number(item.count)} events`;
                  return (
                    <button
                      key={item.hour}
                      {...getCellProps(index)}
                      className="heatmap-cell"
                      aria-label={label}
                      title={label}
                      aria-pressed={(selectedCell ?? peakIndex) === index}
                      style={
                        {
                          '--cell-strength': item.count
                            ? 0.15 + 0.85 * Math.sqrt(item.count / maxCell)
                            : 0,
                        } as CSSProperties
                      }
                      onClick={() => {
                        setActiveIndex(index);
                        setSelectedCell(index);
                      }}
                    />
                  );
                })}
              </div>
            ))}
          </div>
        </div>
      </div>
      {cell && (
        <div className="pulse-detail" aria-live="polite">
          <div>
            <span className="ui-kicker is-row">
              {selectedCell === null ? 'YOUR PEAK HOUR' : 'SELECTED HOUR'}
            </span>
            <h3>
              {weekdays[cell.weekday]} · {String(cell.hour).padStart(2, '0')}
              :00–{String(cell.hour).padStart(2, '0')}:59
            </h3>
            <p>
              {number(cell.count)} events · {percent(cell.count, events)} of
              this selection
            </p>
          </div>
          <div>
            {cell.artists.length ? (
              cell.artists.map((artist) => (
                <p key={`${artist.entity.content_type}:${artist.entity.key}`}>
                  {name(artist.entity)}{' '}
                  <span className="ui-table-subtext">
                    {number(artist.count)} events
                  </span>
                </p>
              ))
            ) : (
              <p>
                {cell.count
                  ? 'No identified artist credits in this hour.'
                  : 'No recorded events in this hour.'}
              </p>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
