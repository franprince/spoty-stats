import { useEffect, useEffectEvent, useId, useRef } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { FileMusic } from 'lucide-react';
import { api, number } from '../../api';
import type { Milestones } from '../../shared/milestones';
import { Medal } from '../motion/Medal';
import { MomentReplay } from '../motion/MomentReplay';
import { Plaque } from '../motion/Plaque';
import { TapeDeck } from '../motion/TapeDeck';
import { TierPill } from '../motion/TierPill';
import { useMoment } from '../motion/useMoment';
import type { ArchiveData } from './types';
import {
  allHistoryQuery,
  importedOn,
  planImportUnlocks,
  rangeLines,
  shortCount,
} from './import-summary';
import { snapshot, type StoredSummary } from './import-tape';
import './import-summary.css';

const MILESTONES_PATH = '/?tab=moments&section=milestones';

/** Change what is kept of the summary, never undoing what is already set. */
export type SummaryUpdate = (summary: StoredSummary) => StoredSummary;

/**
 * A finished import, certified as 07 certifies a milestone: the recorded tape
 * with its medal on a framed plaque, what came in, the archive's new range
 * and the milestones it unlocked. It reads the archive and the milestones
 * after the import once, keeps them, and then plays once per import (on this
 * device); Replay plays it again. Done puts it away.
 */
export default function ImportSummary({
  summary,
  query,
  onChange,
  onDone,
}: {
  summary: StoredSummary;
  /** The app's filters: their content and minimum pick the milestones. */
  query: string;
  onChange: (update: SummaryUpdate) => void;
  onDone: () => void;
}) {
  const client = useQueryClient();
  const params = new URLSearchParams(query);
  const content = params.get('content') ?? 'music';
  const timezone = params.get('timezone') || undefined;
  const update = useEffectEvent(onChange);
  const key = summary.key;
  const needsAfter = summary.after === undefined;
  const needsUnlocks = summary.unlocked === undefined;

  // The archive as the import left it, read now, after it settled.
  useEffect(() => {
    if (!needsAfter) return;
    let alive = true;
    client
      .fetchQuery({
        queryKey: ['archive'],
        queryFn: () => api<ArchiveData>('/api/archive'),
        staleTime: 0,
      })
      .then(
        (data) =>
          data?.coverage && typeof data.coverage.effective === 'number'
            ? snapshot(data.coverage)
            : null,
        () => null,
      )
      .then((after) => {
        if (alive)
          update((s) =>
            s.key === key && s.after === undefined ? { ...s, after } : s,
          );
      });
    return () => {
      alive = false;
    };
  }, [client, needsAfter, key]);

  // What the import unlocked, from Milestones' own queue and seen set.
  useEffect(() => {
    if (!needsUnlocks) return;
    let alive = true;
    const history = allHistoryQuery(query);
    client
      .fetchQuery({
        queryKey: ['milestones', history],
        queryFn: () => api<Milestones>('/api/milestones?' + history),
        staleTime: 0,
      })
      .then(
        (data) => {
          if (!alive) return;
          const plan = Array.isArray(data?.reached)
            ? planImportUnlocks(data.reached, content)
            : { unlocked: [], quiet: 0 };
          update((s) =>
            s.key === key && s.unlocked === undefined ? { ...s, ...plan } : s,
          );
        },
        () => {
          // Unread: nothing is marked seen, so Milestones celebrates later.
          if (alive)
            update((s) =>
              s.key === key && s.unlocked === undefined
                ? { ...s, unlocked: [], quiet: 0 }
                : s,
            );
        },
      );
    return () => {
      alive = false;
    };
  }, [client, content, needsUnlocks, query, key]);

  const ready = !needsAfter && !needsUnlocks;
  const root = useRef<HTMLElement>(null);
  const moment = useMoment(`import-summary:${summary.key}`, root, {
    scope: 'local',
    ready,
  });
  const headingId = useId();

  if (!ready)
    return (
      <p className="import-summary-wait" role="status">
        Certifying the import…
      </p>
    );

  const { before, after = null } = summary;
  const listens =
    before && after ? after.effective - before.effective : undefined;
  const counted = listens !== undefined && listens > 0;
  const figure = counted ? listens : summary.inserted;
  const unlocked = summary.unlocked ?? [];
  const details = [
    `${number(summary.records)} records read`,
    summary.rejected > 0 &&
      `${number(summary.rejected)} rejected records retained`,
    summary.catalog > 0 && `${number(summary.catalog)} catalog records added`,
  ]
    .filter(Boolean)
    .join(' · ');
  const years =
    after?.first && after.last
      ? `${after.first.slice(0, 4)}–${after.last.slice(0, 4)}`
      : 'Your archive';

  return (
    <section
      ref={root}
      className="import-summary"
      aria-labelledby={headingId}
      data-moment={moment.state}
    >
      <div className="import-summary-top">
        <p className="import-summary-kicker">Import certified</p>
        <MomentReplay moment={moment} className="import-summary-replay" />
      </div>
      <Plaque
        className="import-summary-plaque"
        tier="archive"
        headingId={headingId}
        headingLevel={3}
        spoken="Import certified:"
        figure={number(figure)}
        unit={counted ? 'listens added' : 'records added'}
        name={
          summary.files > 1
            ? `from ${summary.files} files`
            : `from ${summary.name}`
        }
        foot={`Imported ${importedOn(summary.at, timezone)}`}
        art={
          <span className="import-summary-art">
            <TapeDeck
              title={years}
              subtitle="Your archive tape"
              picture={
                <span className="import-summary-file">
                  <FileMusic aria-hidden="true" />
                </span>
              }
              color="var(--tier-archive)"
              progress={1}
            />
            <span className="import-summary-medal">
              <Medal
                tier="archive"
                text={shortCount(figure)}
                label="Archive"
                burst
                size="100%"
              />
            </span>
          </span>
        }
      >
        {after &&
          rangeLines(before, after).map((line) => <p key={line}>{line}</p>)}
        {!counted && before && after && (
          <p>They refine listens already on the tape.</p>
        )}
        <p className="import-summary-more">{details}.</p>
        {unlocked.length > 0 && (
          <div className="import-summary-unlocks">
            <h4>Milestones unlocked</h4>
            <ul>
              {unlocked.map((item) => (
                <li key={item.id}>
                  <TierPill
                    tier={item.tier}
                    text={item.pill}
                    spoken={item.spoken}
                  />{' '}
                  <span>{item.line}</span>
                </li>
              ))}
            </ul>
            {!!summary.quiet && (
              <p className="import-summary-more">
                {number(summary.quiet)} more recorded quietly in Milestones.
              </p>
            )}
          </div>
        )}
      </Plaque>
      <div className="import-summary-actions">
        {unlocked.length > 0 && (
          <a
            className="ui-button"
            href={MILESTONES_PATH}
            onClick={(event) => {
              if (
                event.button !== 0 ||
                event.metaKey ||
                event.ctrlKey ||
                event.shiftKey ||
                event.altKey
              )
                return;
              event.preventDefault();
              history.pushState(null, '', MILESTONES_PATH);
              dispatchEvent(new PopStateEvent('popstate'));
              document.scrollingElement?.scrollTo?.({ top: 0 });
            }}
          >
            See them in Milestones
          </a>
        )}
        <button type="button" className="ui-button is-primary" onClick={onDone}>
          Done
        </button>
      </div>
    </section>
  );
}
