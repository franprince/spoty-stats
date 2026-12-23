import { memo, type CSSProperties } from 'react';
import type { StoryMedia } from '../../../shared/listening-stories';
import { Frame } from '../../home/Frame';
import { coverYears } from './copy';
import type { PressedRecord } from './eras';

/**
 * A record's cover in the Discography's house style: its leader's picture in
 * one tone over the record's colour, a strip of bars (one a month, as tall as
 * its listens, the leader's part solid), and a band with the title, years and
 * catalogue number. The open record is a white-label test pressing with the
 * picture in its centre hole and a stamp. Decorative: the page names the
 * record in words.
 */
export const EraCover = memo(function EraCover({
  record,
  color,
  media,
  most,
  pressing,
}: {
  record: PressedRecord;
  color: string;
  media: Record<string, StoryMedia>;
  /** The most listens in any month on the shelf, for the bars' scale. */
  most: number;
  pressing: boolean;
}) {
  const leader = record.leader;
  const picture = leader ? (
    <Frame
      media={media[`artist:${leader.key}`]}
      name={leader.name}
      identity={leader.key}
      width="240px"
    />
  ) : (
    <Frame name={record.title} identity={record.id} image={null} />
  );
  // CJK titles read larger; long Latin titles step down.
  const cjk = /[぀-ヿ㐀-鿿가-힯]/.test(record.title);
  const size = cjk
    ? 14
    : record.title.length > 22
      ? 7.5
      : record.title.length > 14
        ? 9.5
        : 12.5;
  return (
    <span
      className="disco-cover"
      data-pressing={pressing ? '' : undefined}
      style={{ '--c': color } as CSSProperties}
      aria-hidden="true"
    >
      <span className="disco-cover-stage">
        {pressing ? (
          <>
            <span className="disco-cover-hole">{picture}</span>
            <span className="disco-cover-stamp">Now pressing</span>
          </>
        ) : (
          <>
            <span className="disco-cover-art">{picture}</span>
            <span className="disco-cover-eq">
              {record.months.map((month) => (
                <span
                  key={month.month}
                  style={
                    {
                      '--h': most ? month.events / most : 0,
                      '--s': month.leader?.share ?? 0,
                    } as CSSProperties
                  }
                />
              ))}
            </span>
          </>
        )}
      </span>
      <span className="disco-cover-band">
        <span
          className="disco-cover-name"
          style={{ '--fs': `${size}cqi` } as CSSProperties}
        >
          {record.title}
        </span>
        <span className="disco-cover-meta">
          <span>{coverYears(record.first, record.last)}</span>
          <span>MS {record.cat}</span>
        </span>
      </span>
    </span>
  );
});
