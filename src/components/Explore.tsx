import { useEffect, useState } from 'react';
import { AnalyticsSkeleton } from './QueryFeedback';
import {
  isValidComparePeriods,
  locationSearch,
  navigation,
  parseComparePeriods,
  viewQuery,
  type ComparePeriods,
  type Destination,
} from '../navigation';
import { SectionShell } from './SectionShell';
import { SectionTabs } from './SectionTabs';
import type { FilteredViewProps } from './ui';
import { lazyWithRetry } from '../lib/lazy-recovery';
import { EntityDetailsProvider } from './entity-details-context';
const CompareEras = lazyWithRetry(
  () =>
    import('./explore/CompareEras').then((module) => ({
      default: module.CompareEras,
    })),
  { key: 'explore-compare' },
);
const LifeChapters = lazyWithRetry(
  () =>
    import('./explore/LifeChapters').then((module) => ({
      default: module.LifeChapters,
    })),
  { key: 'explore-chapters' },
);
const RediscoveryQueue = lazyWithRetry(
  () =>
    import('./explore/RediscoveryQueue').then((module) => ({
      default: module.RediscoveryQueue,
    })),
  { key: 'explore-rediscovery' },
);
const DiscoveryJourneys = lazyWithRetry(
  () =>
    import('./explore/DiscoveryJourneys').then((module) => ({
      default: module.DiscoveryJourneys,
    })),
  { key: 'explore-journeys' },
);
const Habits = lazyWithRetry(
  () =>
    import('./explore/Habits').then((module) => ({
      default: module.Habits,
    })),
  { key: 'explore-habits' },
);
const ListeningStories = lazyWithRetry(
  () =>
    import('./ListeningStories').then((module) => ({
      default: module.ListeningStories,
    })),
  { key: 'explore-stories' },
);
const ListeningContext = lazyWithRetry(
  () =>
    import('./explore/ListeningContext').then((module) => ({
      default: module.ListeningContext,
    })),
  { key: 'explore-context' },
);
const Sessions = lazyWithRetry(
  () =>
    import('./explore/Sessions').then((module) => ({
      default: module.Sessions,
    })),
  { key: 'explore-sessions' },
);
import './explore.css';

const sections = navigation.find((n) => n.id === 'explore')!.sections;

const readUrlArtist = () =>
  typeof window === 'undefined'
    ? ''
    : (new URLSearchParams(window.location.search).get('artist') ?? '').trim();

const readUrlCompare = () =>
  typeof window === 'undefined'
    ? null
    : parseComparePeriods(new URLSearchParams(window.location.search));

const compareKey = (periods: ComparePeriods | null | undefined) =>
  periods
    ? `${periods.earlier_from}|${periods.earlier_to}|${periods.later_from}|${periods.later_to}`
    : '';

export function Explore({
  archive,
  archiveSettled = false,
  query,
  filters,
  timezone,
  section,
  month,
  artist,
  compare,
  onArtistChange,
  onCompareChange,
  archiveEmpty,
  journeyLaunch,
  onReturnFromJourney,
  recovery,
  onSection,
}: FilteredViewProps & {
  archiveSettled?: boolean;
  timezone?: string;
  section: string;
  month: string;
  artist?: string;
  compare?: ComparePeriods | null;
  onArtistChange?: (artist: string) => void;
  onCompareChange?: (periods: ComparePeriods) => void;
  archiveEmpty?: boolean;
  journeyLaunch?: {
    key: string;
    from: { tab: Destination; section: string; label: string };
    nonce: number;
  } | null;
  onReturnFromJourney?: (from: { tab: Destination; section: string }) => void;
  onSection: (
    id: string,
    params?: { artist?: string; compare?: ComparePeriods | null },
  ) => void;
}) {
  // Tools stay mounted once visited so their drafts survive tab switches.
  const [visited, setVisited] = useState<Set<string>>(() => new Set([section]));
  // Adjusting state during render avoids an empty frame before the tool mounts.
  if (!visited.has(section)) setVisited(new Set([...visited, section]));
  // A new month from Home re-seeds Stories; switching tabs keeps playback.
  const [storyMonth, setStoryMonth] = useState(month);
  if (month && month !== storyMonth) setStoryMonth(month);
  const [prevSection, setPrevSection] = useState(section);
  const [journeyKey, setJourneyKey] = useState(() =>
    artist !== undefined ? artist : readUrlArtist(),
  );
  const [lastUrlArtist, setLastUrlArtist] = useState(artist ?? '');
  const [lastCompare, setLastCompare] = useState<ComparePeriods | null>(() => {
    const initial = compare !== undefined ? compare : readUrlCompare();
    return isValidComparePeriods(initial) ? initial : null;
  });
  const urlCompareKey = compareKey(compare);
  const [lastUrlCompareKey, setLastUrlCompareKey] = useState(urlCompareKey);
  if (
    section !== prevSection ||
    (artist !== undefined && artist !== lastUrlArtist) ||
    (compare !== undefined && urlCompareKey !== lastUrlCompareKey)
  ) {
    if (section !== prevSection) setPrevSection(section);
    if (artist !== undefined && artist !== lastUrlArtist)
      setLastUrlArtist(artist);
    if (compare !== undefined && urlCompareKey !== lastUrlCompareKey)
      setLastUrlCompareKey(urlCompareKey);
    if (artist !== undefined && section === 'journeys') {
      setJourneyKey(artist);
    }
    if (compare !== undefined && section === 'compare') {
      setLastCompare(isValidComparePeriods(compare) ? compare : null);
    }
  }
  const [journeyRequest, setJourneyRequest] = useState(0);
  const [journeyContent, setJourneyContent] = useState<'music' | undefined>();
  const [journeyReturn, setJourneyReturn] = useState<{
    tab?: Destination;
    section: string;
    label: string;
  } | null>(null);
  const [handledLaunchNonce, setHandledLaunchNonce] = useState(0);
  if (journeyLaunch && journeyLaunch.nonce !== handledLaunchNonce) {
    setHandledLaunchNonce(journeyLaunch.nonce);
    setJourneyContent(undefined);
    setJourneyKey(artist !== undefined ? artist : journeyLaunch.key);
    setJourneyRequest((value) => value + 1);
    setJourneyReturn(
      journeyLaunch.from.tab === 'explore' &&
        journeyLaunch.from.section === 'journeys'
        ? null
        : journeyLaunch.from,
    );
  }
  if (section !== 'journeys' && journeyContent) setJourneyContent(undefined);
  // Each tool sends only the filters its header shows, so a hidden one (say,
  // an unfinished custom period) never narrows or breaks it.
  const queryOf = (id: string) =>
    viewQuery(query, sections.find((item) => item.id === id)!.view.filters);
  const journeyQuery = new URLSearchParams(queryOf('journeys'));
  if (journeyContent) journeyQuery.set('content', journeyContent);
  // A record's "Open in Compare eras" seeds both periods (used when standalone).
  const [compareSeed, setCompareSeed] = useState<ComparePeriods | null>(() =>
    compare !== undefined ? compare : readUrlCompare(),
  );
  useEffect(() => {
    if (
      typeof window === 'undefined' ||
      (artist !== undefined && compare !== undefined)
    )
      return;
    const syncFromUrl = () => {
      if (artist === undefined) setJourneyKey(readUrlArtist());
      if (compare === undefined) {
        const fromUrl = readUrlCompare();
        setCompareSeed(fromUrl);
        if (section === 'compare') setLastCompare(fromUrl);
      }
    };
    window.addEventListener('popstate', syncFromUrl);
    return () => window.removeEventListener('popstate', syncFromUrl);
  }, [artist, compare, section]);
  const activeCompare = compare !== undefined ? compare : compareSeed;
  const handleSelectJourneyKey = (key: string) => {
    const normalized = key.trim();
    setJourneyKey(normalized);
    if (onArtistChange) {
      onArtistChange(normalized);
      return;
    }
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const current = (params.get('artist') ?? '').trim();
    if (normalized === current) return;
    if (normalized) params.set('artist', normalized);
    else params.delete('artist');
    const nextSearch = params.toString();
    const nextUrl = nextSearch ? '?' + nextSearch : window.location.pathname;
    window.history.replaceState(null, '', nextUrl);
  };
  const handleCompareChange = (periods: ComparePeriods) => {
    if (!isValidComparePeriods(periods)) return;
    setLastCompare(periods);
    if (onCompareChange) {
      onCompareChange(periods);
      return;
    }
    setCompareSeed(periods);
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    params.set('earlier_from', periods.earlier_from);
    params.set('earlier_to', periods.earlier_to);
    params.set('later_from', periods.later_from);
    params.set('later_to', periods.later_to);
    const nextUrl = '?' + params.toString();
    if (nextUrl !== window.location.search)
      window.history.replaceState(null, '', nextUrl);
  };
  function openCompare(periods: ComparePeriods) {
    if (isValidComparePeriods(periods)) setLastCompare(periods);
    setCompareSeed(periods);
    onSection('compare', { compare: periods });
    if (
      typeof window !== 'undefined' &&
      compare === undefined &&
      isValidComparePeriods(periods)
    ) {
      const params = new URLSearchParams(window.location.search);
      params.set('earlier_from', periods.earlier_from);
      params.set('earlier_to', periods.earlier_to);
      params.set('later_from', periods.later_from);
      params.set('later_to', periods.later_to);
      const nextUrl = '?' + params.toString();
      if (nextUrl !== window.location.search)
        window.history.pushState(null, '', nextUrl);
    }
  }
  function openJourney(
    key: string,
    content?: 'music',
    from?: { section: string; label: string },
  ) {
    const normalized = key.trim();
    setJourneyContent(content);
    setJourneyKey(normalized);
    setJourneyRequest((value) => value + 1);
    setJourneyReturn(from ?? null);
    onSection('journeys', { artist: normalized });
    if (typeof window !== 'undefined' && artist === undefined) {
      const params = new URLSearchParams(window.location.search);
      if (normalized) params.set('artist', normalized);
      else params.delete('artist');
      const nextSearch = params.toString();
      const nextUrl = nextSearch ? '?' + nextSearch : window.location.pathname;
      if (nextUrl !== (window.location.search || window.location.pathname))
        window.history.pushState(null, '', nextUrl);
    }
  }

  function selectSection(id: string) {
    if (id === 'compare' && lastCompare) {
      onSection('compare', { compare: lastCompare });
      return;
    }
    if (id === 'journeys' && journeyKey) {
      onSection('journeys', { artist: journeyKey });
      return;
    }
    onSection(id);
  }

  const activeTimezone = timezone ?? 'UTC';
  const currentSectionLabel =
    sections.find((item) => item.id === section)?.label ?? 'Explore';

  return (
    <EntityDetailsProvider
      query={query}
      timezone={activeTimezone}
      onOpenJourney={(key) =>
        openJourney(
          key,
          undefined,
          section !== 'journeys'
            ? { section, label: currentSectionLabel }
            : undefined,
        )
      }
    >
      <div className="ui-panel-stack">
        <SectionTabs
          label="Explore sections"
          sections={sections}
          current={section}
          onSelect={(id) => {
            if (id === 'journeys') {
              setJourneyContent(undefined);
              setJourneyReturn(null);
            }
            selectSection(id);
          }}
        />

        {visited.has('habits') && (
          <SectionShell
            name="Habits"
            subject="this tool"
            active={section === 'habits'}
            resetKey={queryOf('habits')}
            loadingLabel="Loading habits…"
          >
            <Habits
              active={section === 'habits'}
              query={queryOf('habits')}
              filters={filters}
              archive={archive}
              recovery={recovery}
              onOpenSection={selectSection}
              hrefForSection={(id) =>
                locationSearch({
                  tab: 'explore',
                  section: id,
                  filters,
                })
              }
            />
          </SectionShell>
        )}
        {section === 'compare' &&
          archive === undefined &&
          !activeCompare &&
          !archiveSettled && (
            <AnalyticsSkeleton label="Loading compare eras…" />
          )}
        {visited.has('compare') &&
          (archive !== undefined || !!activeCompare || archiveSettled) && (
            <SectionShell
              name="Compare eras"
              subject="this tool"
              active={section === 'compare'}
              resetKey={`${queryOf('compare')}:${compareKey(activeCompare)}`}
              loadingLabel="Loading compare eras…"
            >
              <CompareEras
                seed={activeCompare ?? undefined}
                onPeriodsChange={handleCompareChange}
                active={section === 'compare'}
                archive={archive}
                query={queryOf('compare')}
                onArtistJourney={(key) =>
                  openJourney(key, undefined, {
                    section: 'compare',
                    label: 'Compare eras',
                  })
                }
              />
            </SectionShell>
          )}
        {visited.has('chapters') && (
          <SectionShell
            name="Life chapters"
            subject="this tool"
            active={section === 'chapters'}
            resetKey={queryOf('chapters')}
            loadingLabel="Loading life chapters…"
          >
            <LifeChapters
              active={section === 'chapters'}
              query={queryOf('chapters')}
              filters={filters}
              archive={archive}
              recovery={recovery}
              onCompare={openCompare}
            />
          </SectionShell>
        )}
        {visited.has('rediscovery') && (
          <SectionShell
            name="Rediscovery"
            subject="this tool"
            active={section === 'rediscovery'}
            resetKey={queryOf('rediscovery')}
            loadingLabel="Loading rediscovery…"
          >
            <RediscoveryQueue
              active={section === 'rediscovery'}
              query={queryOf('rediscovery')}
              onArtistJourney={(key) =>
                openJourney(key, 'music', {
                  section: 'rediscovery',
                  label: 'Rediscovery',
                })
              }
            />
          </SectionShell>
        )}
        {visited.has('journeys') && (
          <SectionShell
            name="Discovery journeys"
            subject="this tool"
            active={section === 'journeys'}
            resetKey={`${journeyQuery.toString()}:${journeyRequest}`}
            loadingLabel="Loading discovery journeys…"
          >
            <DiscoveryJourneys
              active={section === 'journeys'}
              query={journeyQuery.toString()}
              filters={
                journeyContent && filters
                  ? { ...filters, content: journeyContent }
                  : filters
              }
              archive={archive}
              recovery={recovery}
              key={journeyRequest}
              selectedKey={journeyKey}
              onSelectKey={handleSelectJourneyKey}
              returnLabel={journeyReturn?.label}
              onReturn={
                journeyReturn
                  ? () => {
                      const target = journeyReturn;
                      setJourneyReturn(null);
                      if (target.tab && target.tab !== 'explore') {
                        onReturnFromJourney?.({
                          tab: target.tab,
                          section: target.section,
                        });
                      } else {
                        selectSection(target.section);
                      }
                    }
                  : undefined
              }
            />
          </SectionShell>
        )}
        {visited.has('context') && (
          <SectionShell
            name="Listening context"
            subject="this tool"
            active={section === 'context'}
            resetKey={queryOf('context')}
            loadingLabel="Loading listening context…"
          >
            <ListeningContext
              active={section === 'context'}
              query={queryOf('context')}
              filters={filters}
              archive={archive}
              recovery={recovery}
            />
          </SectionShell>
        )}
        {visited.has('sessions') && (
          <SectionShell
            name="Sessions"
            subject="this tool"
            active={section === 'sessions'}
            resetKey={queryOf('sessions')}
            loadingLabel="Loading sessions…"
          >
            <Sessions
              active={section === 'sessions'}
              query={queryOf('sessions')}
              filters={filters}
              archive={archive}
              recovery={recovery}
            />
          </SectionShell>
        )}
        {visited.has('stories') && (
          <SectionShell
            name="Stories"
            subject="this tool"
            active={section === 'stories'}
            resetKey={`${queryOf('stories')}:${storyMonth}`}
            loadingLabel="Loading stories…"
          >
            <ListeningStories
              key={storyMonth}
              active={section === 'stories'}
              query={queryOf('stories')}
              filters={filters}
              archive={archive}
              initialMonth={storyMonth}
              archiveEmpty={archiveEmpty}
              recovery={recovery}
            />
          </SectionShell>
        )}
      </div>
    </EntityDetailsProvider>
  );
}
