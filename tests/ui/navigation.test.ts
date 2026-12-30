import { expect, it, vi } from 'vitest';
import {
  allFilters,
  comparePeriodsKey,
  defaultSection,
  destinationHasMixedFilterScopes,
  hasAnyFilter,
  locationSearch,
  navigation,
  parseLocation,
  readUrlCompare,
  readUrlParam,
  viewFilterScope,
  writeUrlCompare,
  writeUrlParam,
} from '../../src/navigation';

it('registers loading, filtering and report requirements for every view', () => {
  const sections = navigation.flatMap((n) => n.sections);
  const byId = (id: string) => sections.find((s) => s.id === id)!.view;
  for (const dest of navigation) {
    const expected = dest.defaultSection ?? dest.sections[0]?.id ?? '';
    expect(defaultSection[dest.id]).toBe(expected);
    if (expected) {
      expect(dest.sections.some((s) => s.id === expected)).toBe(true);
    }
  }
  expect(defaultSection.explore).toBe('compare');
  expect(
    sections.filter((s) => s.view.report === 'dashboard').map((s) => s.id),
  ).toEqual([]);
  expect(
    sections.filter((s) => !hasAnyFilter(s.view.filters)).map((s) => s.id),
  ).toEqual(['video', 'import', 'library', 'connections', 'access']);
  expect(
    sections
      .filter((s) => s.view.report !== 'none' && s.view.allowEmpty)
      .map((s) => s.id),
  ).toEqual([]);
  // The archive coverage banner stays exactly where the report once put it.
  expect(
    sections.filter((s) => s.view.coverageBanner).map((s) => s.id),
  ).toEqual([
    'top',
    'on-repeat',
    'video',
    'weekly',
    'spoken',
    'chapters',
    'compare',
    'habits',
    'sessions',
    'context',
    'rediscovery',
    'journeys',
    'coverage',
  ]);
  for (const id of [
    'top',
    'on-repeat',
    'video',
    'weekly',
    'spoken',
    'compare',
    'rediscovery',
    'journeys',
    'coverage',
  ]) {
    expect(byId(id)).toMatchObject({ report: 'none', allowEmpty: true });
  }
  expect(byId('top')).toMatchObject({
    report: 'none',
    allowEmpty: true,
    coverageBanner: true,
    emptyArchiveOnboarding: true,
    filters: allFilters,
    layout: 'table',
  });
  expect(byId('on-repeat')).toMatchObject({
    report: 'none',
    allowEmpty: true,
    coverageBanner: true,
    emptyArchiveOnboarding: true,
    filters: allFilters,
  });
  expect(byId('weekly')).toMatchObject({
    report: 'none',
    allowEmpty: true,
    coverageBanner: true,
    emptyArchiveOnboarding: true,
    filters: allFilters,
  });
  expect(byId('spoken').filters).toEqual({
    period: true,
    content: false,
    count: true,
    timezone: true,
  });
  expect(byId('compare').filters).toEqual({
    period: false,
    content: true,
    count: true,
    timezone: true,
  });
  expect(byId('journeys').filters).toEqual({
    period: false,
    content: true,
    count: false,
    timezone: true,
  });
  expect(byId('rediscovery').filters).toEqual({
    period: false,
    content: false,
    count: false,
    timezone: true,
  });
  expect(byId('coverage').filters).toEqual({
    period: false,
    content: false,
    count: false,
    timezone: true,
  });
  expect(byId('stories')).toMatchObject({
    report: 'none',
    layout: 'story',
    prefetch: 'stories',
  });
  // Every Explore tool reads its own endpoint, not the report,
  // and still opens on the import onboarding while the archive is empty.
  const exploreSections = navigation.find((n) => n.id === 'explore')!.sections;
  expect(
    exploreSections.filter((s) => s.view.report !== 'none').map((s) => s.id),
  ).toEqual([]);
  expect(
    sections.filter((s) => s.view.emptyArchiveOnboarding).map((s) => s.id),
  ).toEqual([
    'top',
    'on-repeat',
    'video',
    'weekly',
    'spoken',
    'chapters',
    'compare',
    'habits',
    'sessions',
    'context',
    'rediscovery',
    'journeys',
    'coverage',
  ]);
  for (const id of ['video', 'spoken', 'coverage'])
    expect(byId(id).emptyArchiveOnboarding).toBe(true);
  for (const id of ['import', 'library', 'connections', 'access'])
    expect(byId(id).emptyArchiveOnboarding).toBeFalsy();
  for (const id of ['habits', 'chapters', 'context', 'sessions'])
    expect(byId(id)).toMatchObject({
      report: 'none',
      filters: allFilters,
      allowEmpty: true,
      coverageBanner: true,
    });
});
it.each([
  ['', 'home', ''],
  ['?tab=missing', 'home', ''],
  ['?tab=overview', 'home', ''],
  ['?tab=rankings&kind=albums', 'favorites', 'top'],
  ['?tab=on-repeat', 'favorites', 'on-repeat'],
  ['?tab=insights', 'explore', 'habits'],
  ['?tab=explore', 'explore', 'compare'],
  ['?tab=stories', 'explore', 'stories'],
  ['?tab=activity', 'data', 'activity'],
  ['?tab=data', 'data', 'import'],
  ['?tab=explore&section=journeys', 'explore', 'journeys'],
  ['?tab=explore&section=sessions', 'explore', 'sessions'],
  ['?tab=explore&section=bogus', 'explore', 'compare'],
  ['?tab=favorites&section=spoken', 'favorites', 'spoken'],
  ['?tab=favorites&section=video', 'favorites', 'video'],
  ['?tab=favorites', 'favorites', 'top'],
  ['?tab=moments', 'moments', 'on-this-day'],
  ['?tab=moments&section=milestones', 'moments', 'milestones'],
])('%s resolves to %s/%s', (search, tab, section) => {
  expect(parseLocation(search)).toMatchObject({ tab, section });
});

it('keeps the ranking kind and story month', () => {
  expect(parseLocation('?tab=rankings&kind=albums').rankingKind).toBe('albums');
  expect(
    parseLocation('?tab=explore&section=stories&month=2024-03').month,
  ).toBe('2024-03');
  expect(parseLocation('?tab=explore&section=stories&month=24-3').month).toBe(
    '',
  );
});

it('writes canonical URLs', () => {
  expect(locationSearch({ tab: 'home' })).toBe('?tab=home');
  expect(
    locationSearch({
      tab: 'favorites',
      section: 'top',
      rankingKind: 'artists',
    }),
  ).toBe('?tab=favorites&section=top&kind=artists');
  expect(
    locationSearch({ tab: 'explore', section: 'stories', month: '2024-03' }),
  ).toBe('?tab=explore&section=stories&month=2024-03');
});

it('lists Podcasts & audiobooks after Weekly favorites with a canonical link', () => {
  const favorites = navigation.find((item) => item.id === 'favorites')!;
  expect(favorites.sections.map((item) => item.id)).toEqual([
    'top',
    'on-repeat',
    'video',
    'weekly',
    'spoken',
  ]);
  expect(locationSearch({ tab: 'favorites', section: 'spoken' })).toBe(
    '?tab=favorites&section=spoken',
  );
});

it('writes the Moments section into the URL', () => {
  expect(locationSearch({ tab: 'moments', section: 'milestones' })).toBe(
    '?tab=moments&section=milestones',
  );
});

it('has five destinations in order', () => {
  expect(navigation.map((n) => n.id)).toEqual([
    'home',
    'moments',
    'favorites',
    'explore',
    'data',
  ]);
  expect(navigation.map((n) => n.label)).toEqual([
    'Home',
    'Moments',
    'Favorites',
    'Explore',
    'Your data',
  ]);
});

it('groups Explore sections by intent with filter scope labels matching FilterCapabilities', () => {
  const explore = navigation.find((n) => n.id === 'explore')!;
  expect(explore.sections.map((item) => [item.group, item.id])).toEqual([
    ['Timeline & eras', 'chapters'],
    ['Timeline & eras', 'stories'],
    ['Timeline & eras', 'compare'],
    ['Habits & sessions', 'habits'],
    ['Habits & sessions', 'sessions'],
    ['Habits & sessions', 'context'],
    ['Rediscovery & artists', 'rediscovery'],
    ['Rediscovery & artists', 'journeys'],
  ]);
  // Bare or invalid Explore links open Compare eras explicitly, independent of rail group order.
  expect(defaultSection.explore).toBe('compare');
  expect(parseLocation('?tab=explore').section).toBe('compare');
  expect(parseLocation('?tab=explore&section=bogus').section).toBe('compare');

  const scopeById = Object.fromEntries(
    explore.sections.map((item) => [item.id, viewFilterScope(item.view)]),
  );
  expect(scopeById.compare).toEqual({
    kind: 'own-dates',
    label: 'Own dates',
    railLabel: 'Own dates',
  });
  expect(scopeById.rediscovery).toEqual({
    kind: 'full-archive',
    label: 'Full archive',
    railLabel: 'Full archive',
  });
  expect(scopeById.journeys).toEqual({
    kind: 'full-archive',
    label: 'Full archive',
    railLabel: 'Full archive',
  });
  for (const id of ['chapters', 'stories', 'habits', 'sessions', 'context']) {
    expect(scopeById[id]).toEqual({
      kind: 'period',
      label: 'Follows header period',
      railLabel: null,
    });
  }
});

it('groups Your data sections into Manage & settings and Inspect archive with explicit defaultSection', () => {
  const data = navigation.find((n) => n.id === 'data')!;
  expect(data.defaultSection).toBe('import');
  expect(data.sections.map((item) => [item.group, item.id])).toEqual([
    ['Manage & settings', 'import'],
    ['Manage & settings', 'library'],
    ['Manage & settings', 'connections'],
    ['Manage & settings', 'access'],
    ['Inspect archive', 'activity'],
    ['Inspect archive', 'coverage'],
  ]);
  expect(defaultSection.data).toBe('import');
  expect(parseLocation('?tab=data').section).toBe('import');
  expect(parseLocation('?tab=data&section=bogus').section).toBe('import');
});

it('classifies filter scopes and mixed-scope destinations across Favorites, Your data, and uniform tabs', () => {
  const byDest = Object.fromEntries(navigation.map((n) => [n.id, n]));

  // Mixed-scope destinations enable scope cues; uniform or sectionless destinations do not.
  expect(destinationHasMixedFilterScopes(byDest.home)).toBe(false);
  expect(destinationHasMixedFilterScopes(byDest.moments)).toBe(false);
  expect(destinationHasMixedFilterScopes(byDest.favorites)).toBe(true);
  expect(destinationHasMixedFilterScopes(byDest.explore)).toBe(true);
  expect(destinationHasMixedFilterScopes(byDest.data)).toBe(true);

  const favoritesScopes = Object.fromEntries(
    byDest.favorites.sections.map((item) => [
      item.id,
      viewFilterScope(item.view),
    ]),
  );
  expect(favoritesScopes.video).toEqual({
    kind: 'own-dates',
    label: 'Own dates',
    railLabel: 'Own dates',
  });
  expect(favoritesScopes.spoken).toEqual({
    kind: 'period',
    label: 'Follows header period · Spoken only',
    railLabel: 'Spoken only',
  });
  for (const id of ['top', 'on-repeat', 'weekly']) {
    expect(favoritesScopes[id]).toEqual({
      kind: 'period',
      label: 'Follows header period',
      railLabel: null,
    });
  }

  const dataScopes = Object.fromEntries(
    byDest.data.sections.map((item) => [item.id, viewFilterScope(item.view)]),
  );
  expect(dataScopes.coverage).toEqual({
    kind: 'full-archive',
    label: 'Full archive',
    railLabel: 'Full archive',
  });
  expect(dataScopes.activity).toEqual({
    kind: 'period',
    label: 'Follows header period',
    railLabel: null,
  });
  for (const id of ['import', 'library', 'connections', 'access']) {
    expect(dataScopes[id]).toBeNull();
  }
});

it('parses and validates global filters and Activity search with safe fallbacks', () => {
  expect(
    parseLocation(
      '?tab=favorites&section=top&range=custom&from=2024-01-01&to=2024-06-30&anchor=today&content=podcast&minimum_ms=30000',
    ),
  ).toMatchObject({
    tab: 'favorites',
    section: 'top',
    search: '',
    filters: {
      range: 'custom',
      from: '2024-01-01',
      to: '2024-06-30',
      // Only a rolling window has an end to anchor, so a stray anchor drops.
      anchor: 'latest',
      content: 'podcast',
      minimum_ms: 30000,
    },
  });

  // A rolling window keeps its anchor.
  expect(parseLocation('?tab=home&range=28d&anchor=today').filters).toEqual({
    range: '28d',
    from: '',
    to: '',
    anchor: 'today',
    content: 'music',
    minimum_ms: 0,
  });

  // A partial or reversed custom span opens All history instead of a failed
  // request.
  for (const query of [
    'range=custom&to=2024-06-30',
    'range=custom&from=2024-01-01',
    'range=custom&from=2024-06-30&to=2024-01-01',
    'range=custom&from=2024-01-01&to=2024-02-30',
  ])
    expect(parseLocation('?tab=home&' + query).filters).toMatchObject({
      range: 'all',
      from: '',
      to: '',
    });

  // Invalid or out-of-range values fall back to defaults.
  expect(
    parseLocation(
      '?tab=home&range=bogus&from=2025-02-29&to=not-a-date&anchor=yesterday&content=video&minimum_ms=12345&search=ignored',
    ),
  ).toMatchObject({
    tab: 'home',
    section: '',
    search: '',
    filters: {
      range: 'all',
      from: '',
      to: '',
      anchor: 'latest',
      content: 'music',
      minimum_ms: 0,
    },
  });

  // Custom dates are ignored when range is not custom.
  expect(
    parseLocation('?tab=home&range=12m&from=2024-01-01&to=2024-12-31').filters,
  ).toEqual({
    range: '12m',
    from: '',
    to: '',
    anchor: 'latest',
    content: 'music',
    minimum_ms: 0,
  });

  // Activity search is preserved for both canonical and legacy activity links.
  expect(
    parseLocation('?tab=data&section=activity&search=radiohead').search,
  ).toBe('radiohead');
  expect(parseLocation('?tab=activity&search=%20radiohead%20')).toMatchObject({
    tab: 'data',
    section: 'activity',
    search: 'radiohead',
  });
});

it('serializes non-default filters and Activity search while omitting default filter values', () => {
  // Default filters are omitted to keep canonical URLs clean.
  expect(
    locationSearch({
      tab: 'home',
      filters: {
        range: 'all',
        from: '',
        to: '',
        anchor: 'latest',
        content: 'music',
        minimum_ms: 0,
      },
    }),
  ).toBe('?tab=home');

  // Non-default filter values are emitted.
  expect(
    locationSearch({
      tab: 'favorites',
      section: 'top',
      rankingKind: 'artists',
      filters: {
        range: 'custom',
        from: '2024-01-01',
        to: '2024-06-30',
        anchor: 'today',
        content: 'podcast',
        minimum_ms: 30000,
      },
    }),
  ).toBe(
    '?tab=favorites&section=top&kind=artists&range=custom&from=2024-01-01&to=2024-06-30&content=podcast&minimum_ms=30000',
  );
  // The anchor is written only for a rolling window.
  expect(
    locationSearch({
      tab: 'home',
      filters: { range: '28d', anchor: 'today' },
    }),
  ).toBe('?tab=home&range=28d&anchor=today');

  // Activity search is serialized only on Activity routes.
  expect(
    locationSearch({
      tab: 'data',
      section: 'activity',
      search: 'radiohead',
      filters: { range: '12m', minimum_ms: 30000 },
    }),
  ).toBe(
    '?tab=data&section=activity&search=radiohead&range=12m&minimum_ms=30000',
  );
  expect(
    locationSearch({
      tab: 'home',
      search: 'radiohead',
    }),
  ).toBe('?tab=home');
});

it('parses and serializes Top lists search, artist journeys, and validated Compare eras periods', () => {
  // Top lists search is parsed on canonical and legacy links and serialized on favorites/top.
  expect(
    parseLocation('?tab=favorites&section=top&kind=artists&search=%20bjork%20'),
  ).toMatchObject({
    tab: 'favorites',
    section: 'top',
    rankingKind: 'artists',
    search: 'bjork',
  });
  expect(
    parseLocation('?tab=rankings&kind=genres&search=shoegaze'),
  ).toMatchObject({
    tab: 'favorites',
    section: 'top',
    rankingKind: 'genres',
    search: 'shoegaze',
  });
  expect(
    locationSearch({
      tab: 'favorites',
      section: 'top',
      rankingKind: 'genres',
      search: ' shoegaze ',
      filters: { range: '12m' },
    }),
  ).toBe('?tab=favorites&section=top&kind=genres&search=shoegaze&range=12m');
  expect(
    locationSearch({
      tab: 'favorites',
      section: 'on-repeat',
      search: 'shoegaze',
    }),
  ).toBe('?tab=favorites&section=on-repeat');

  // Artist journey key is parsed and serialized only on explore/journeys.
  expect(
    parseLocation('?tab=explore&section=journeys&artist=%20artist-key%20'),
  ).toMatchObject({
    tab: 'explore',
    section: 'journeys',
    artist: 'artist-key',
  });
  expect(
    parseLocation('?tab=explore&section=compare&artist=ignored').artist,
  ).toBe('');
  expect(
    locationSearch({
      tab: 'explore',
      section: 'journeys',
      artist: 'artist-key',
      filters: { content: 'all' },
    }),
  ).toBe('?tab=explore&section=journeys&artist=artist-key&content=all');
  expect(
    locationSearch({
      tab: 'explore',
      section: 'habits',
      artist: 'artist-key',
    }),
  ).toBe('?tab=explore&section=habits');

  // Compare eras periods require all four valid ISO dates with earlier/later in order.
  const validCompare = {
    earlier_from: '2022-01-01',
    earlier_to: '2022-12-31',
    later_from: '2024-01-01',
    later_to: '2024-06-30',
  };
  expect(
    parseLocation(
      '?tab=explore&section=compare&earlier_from=2022-01-01&earlier_to=2022-12-31&later_from=2024-01-01&later_to=2024-06-30',
    ).compare,
  ).toEqual(validCompare);
  expect(
    locationSearch({
      tab: 'explore',
      section: 'compare',
      compare: validCompare,
      filters: { minimum_ms: 30000 },
    }),
  ).toBe(
    '?tab=explore&section=compare&earlier_from=2022-01-01&earlier_to=2022-12-31&later_from=2024-01-01&later_to=2024-06-30&minimum_ms=30000',
  );

  // Incomplete, malformed, or inverted compare dates fall back to null and are omitted.
  for (const invalid of [
    'earlier_from=2022-01-01&earlier_to=2022-12-31&later_from=2024-01-01',
    'earlier_from=2022-12-31&earlier_to=2022-01-01&later_from=2024-01-01&later_to=2024-06-30',
    'earlier_from=2022-01-01&earlier_to=2022-12-31&later_from=2024-06-30&later_to=2024-01-01',
    'earlier_from=2022-02-30&earlier_to=2022-12-31&later_from=2024-01-01&later_to=2024-06-30',
    'earlier_from=bad&earlier_to=2022-12-31&later_from=2024-01-01&later_to=2024-06-30',
  ]) {
    expect(
      parseLocation(`?tab=explore&section=compare&${invalid}`).compare,
    ).toBeNull();
  }
  expect(
    locationSearch({
      tab: 'explore',
      section: 'compare',
      compare: { ...validCompare, earlier_from: '2023-01-01' },
    }),
  ).toBe('?tab=explore&section=compare');
  expect(
    locationSearch({
      tab: 'explore',
      section: 'habits',
      compare: validCompare,
    }),
  ).toBe('?tab=explore&section=habits');
});

it('preserves two custom Compare eras periods across bare and repeated Explore navigation', () => {
  const customCompare = {
    earlier_from: '2023-02-01',
    earlier_to: '2023-08-31',
    later_from: '2025-03-01',
    later_to: '2025-11-30',
  };

  // Bare ?tab=explore links with Compare eras dates resolve to Compare eras without dropping either period.
  const bareExplore = parseLocation(
    '?tab=explore&earlier_from=2023-02-01&earlier_to=2023-08-31&later_from=2025-03-01&later_to=2025-11-30',
  );
  expect(bareExplore).toMatchObject({
    tab: 'explore',
    section: 'compare',
    compare: customCompare,
  });

  // Navigating to Explore via defaultSection.explore repeatedly preserves both custom periods.
  const firstSearch = locationSearch({
    tab: 'explore',
    section: defaultSection.explore,
    compare: bareExplore.compare,
  });
  expect(firstSearch).toBe(
    '?tab=explore&section=compare&earlier_from=2023-02-01&earlier_to=2023-08-31&later_from=2025-03-01&later_to=2025-11-30',
  );

  const reparsed = parseLocation(firstSearch);
  expect(reparsed).toMatchObject({
    tab: 'explore',
    section: 'compare',
    compare: customCompare,
  });

  const repeatedSearch = locationSearch({
    tab: 'explore',
    section: defaultSection.explore,
    compare: reparsed.compare,
  });
  expect(repeatedSearch).toBe(firstSearch);
  expect(parseLocation(repeatedSearch).compare).toEqual(customCompare);
});

it('reads and writes single URL parameters with replace/push modes and SSR guards', () => {
  window.history.replaceState(null, '', '/?tab=data&search=%20radiohead%20');
  expect(readUrlParam('search')).toBe(' radiohead ');
  expect(readUrlParam('search', { trim: true })).toBe('radiohead');
  expect(readUrlParam('missing')).toBe('');

  const replaceSpy = vi.spyOn(window.history, 'replaceState');
  const pushSpy = vi.spyOn(window.history, 'pushState');
  try {
    // replace mode no-ops when trimmed values already match.
    writeUrlParam('search', 'radiohead', 'replace');
    expect(replaceSpy).not.toHaveBeenCalled();

    // replace mode updates and preserves sibling params.
    writeUrlParam('search', '  bjork  ', 'replace');
    expect(replaceSpy).toHaveBeenCalledTimes(1);
    expect(window.location.search).toBe('?tab=data&search=bjork');

    // replace mode deletes empty params and falls back to pathname when query is empty.
    window.history.replaceState(null, '', '/archive?search=bjork');
    replaceSpy.mockClear();
    writeUrlParam('search', '   ', 'replace');
    expect(replaceSpy).toHaveBeenCalledWith(null, '', '/archive');
    expect(window.location.search).toBe('');

    // push mode pushes new entries, deletes empty params to pathname, and guards unchanged URLs.
    window.history.replaceState(null, '', '/archive');
    pushSpy.mockClear();
    writeUrlParam('artist', '', 'push');
    expect(pushSpy).not.toHaveBeenCalled();

    writeUrlParam('artist', '  artist-key  ', 'push');
    expect(pushSpy).toHaveBeenCalledTimes(1);
    expect(window.location.search).toBe('?artist=artist-key');

    writeUrlParam('artist', 'artist-key', 'push');
    expect(pushSpy).toHaveBeenCalledTimes(1);

    writeUrlParam('artist', '', 'push');
    expect(pushSpy).toHaveBeenCalledTimes(2);
    expect(pushSpy).toHaveBeenLastCalledWith(null, '', '/archive');
    expect(window.location.search).toBe('');

    // SSR guard: no-ops and returns empty string when window is undefined.
    vi.stubGlobal('window', undefined);
    expect(readUrlParam('search')).toBe('');
    expect(() => writeUrlParam('search', 'bjork', 'replace')).not.toThrow();
    expect(() => writeUrlParam('artist', 'bjork', 'push')).not.toThrow();
  } finally {
    vi.unstubAllGlobals();
    replaceSpy.mockRestore();
    pushSpy.mockRestore();
    window.history.replaceState(null, '', '/');
  }
});

it('builds ComparePeriods keys and reads/writes ComparePeriods URLs with SSR guards', () => {
  const validCompare = {
    earlier_from: '2022-01-01',
    earlier_to: '2022-12-31',
    later_from: '2024-01-01',
    later_to: '2024-06-30',
  };
  expect(comparePeriodsKey(validCompare)).toBe(
    '2022-01-01|2022-12-31|2024-01-01|2024-06-30',
  );
  expect(comparePeriodsKey(null)).toBe('');
  expect(comparePeriodsKey(undefined)).toBe('');

  window.history.replaceState(null, '', '/?tab=explore&section=compare');
  expect(readUrlCompare()).toBeNull();

  const replaceSpy = vi.spyOn(window.history, 'replaceState');
  const pushSpy = vi.spyOn(window.history, 'pushState');
  try {
    // Invalid periods are ignored.
    writeUrlCompare({ ...validCompare, earlier_from: '2023-01-01' }, 'replace');
    expect(replaceSpy).not.toHaveBeenCalled();

    // replace mode writes all four params while preserving existing params.
    writeUrlCompare(validCompare, 'replace');
    expect(replaceSpy).toHaveBeenCalledTimes(1);
    expect(window.location.search).toBe(
      '?tab=explore&section=compare&earlier_from=2022-01-01&earlier_to=2022-12-31&later_from=2024-01-01&later_to=2024-06-30',
    );
    expect(readUrlCompare()).toEqual(validCompare);

    // Unchanged URL is a no-op in both replace and push modes.
    writeUrlCompare(validCompare, 'replace');
    writeUrlCompare(validCompare, 'push');
    expect(replaceSpy).toHaveBeenCalledTimes(1);
    expect(pushSpy).not.toHaveBeenCalled();

    // push mode pushes a history entry when periods change.
    const nextCompare = {
      ...validCompare,
      later_to: '2024-12-31',
    };
    writeUrlCompare(nextCompare, 'push');
    expect(pushSpy).toHaveBeenCalledTimes(1);
    expect(readUrlCompare()).toEqual(nextCompare);

    // SSR guard: returns null and no-ops when window is undefined.
    vi.stubGlobal('window', undefined);
    expect(readUrlCompare()).toBeNull();
    expect(() => writeUrlCompare(validCompare, 'replace')).not.toThrow();
    expect(() => writeUrlCompare(validCompare, 'push')).not.toThrow();
  } finally {
    vi.unstubAllGlobals();
    replaceSpy.mockRestore();
    pushSpy.mockRestore();
    window.history.replaceState(null, '', '/');
  }
});

it('parses, scopes, validates, and canonically serializes Listening context view', () => {
  // Default and valid views on explore/context.
  expect(parseLocation('?tab=explore&section=context').contextView).toBe(
    'details',
  );
  expect(
    parseLocation('?tab=explore&section=context&view=details').contextView,
  ).toBe('details');
  expect(
    parseLocation('?tab=explore&section=context&view=starts').contextView,
  ).toBe('starts');
  expect(
    parseLocation('?tab=explore&section=context&view=places').contextView,
  ).toBe('places');

  // Invalid views fall back to details.
  for (const invalid of ['unknown', 'DETAILS', 'starts ', '']) {
    expect(
      parseLocation(`?tab=explore&section=context&view=${invalid}`).contextView,
    ).toBe(invalid === 'starts ' ? 'starts' : 'details');
  }

  // Scoped strictly to explore/context.
  expect(
    parseLocation('?tab=explore&section=habits&view=starts').contextView,
  ).toBe('details');
  expect(parseLocation('?tab=home&view=places').contextView).toBe('details');

  // Canonical serialization omits default 'details' and out-of-scope views.
  expect(
    locationSearch({
      tab: 'explore',
      section: 'context',
      contextView: 'details',
    }),
  ).toBe('?tab=explore&section=context');
  expect(
    locationSearch({
      tab: 'explore',
      section: 'context',
      contextView: 'starts',
      filters: { range: '12m' },
    }),
  ).toBe('?tab=explore&section=context&view=starts&range=12m');
  expect(
    locationSearch({
      tab: 'explore',
      section: 'context',
      contextView: 'places',
    }),
  ).toBe('?tab=explore&section=context&view=places');
  expect(
    locationSearch({
      tab: 'explore',
      section: 'habits',
      contextView: 'starts',
    }),
  ).toBe('?tab=explore&section=habits');
});

it('parses, scopes, validates, and canonically serializes On this day day including leap day 02-29', () => {
  // Valid MM-DD dates on moments/on-this-day and bare ?tab=moments.
  expect(parseLocation('?tab=moments&section=on-this-day').day).toBe('');
  expect(
    parseLocation('?tab=moments&section=on-this-day&day=07-04'),
  ).toMatchObject({
    tab: 'moments',
    section: 'on-this-day',
    day: '07-04',
  });
  expect(parseLocation('?tab=moments&section=on-this-day&day=02-29').day).toBe(
    '02-29',
  );
  expect(parseLocation('?tab=moments&day=12-31')).toMatchObject({
    tab: 'moments',
    section: 'on-this-day',
    day: '12-31',
  });

  // Malformed or impossible calendar dates fall back to ''.
  for (const invalid of [
    '13-45',
    '00-10',
    '02-30',
    '04-31',
    '06-31',
    '09-31',
    '11-31',
    '7-4',
    '2024-07-04',
    'today',
  ]) {
    expect(
      parseLocation(`?tab=moments&section=on-this-day&day=${invalid}`).day,
    ).toBe('');
  }

  // Scoped strictly to moments/on-this-day.
  expect(parseLocation('?tab=moments&section=milestones&day=07-04').day).toBe(
    '',
  );
  expect(parseLocation('?tab=explore&section=context&day=07-04').day).toBe('');

  // Canonical serialization emits valid MM-DD on moments/on-this-day and omits empty/invalid/out-of-scope values.
  expect(
    locationSearch({
      tab: 'moments',
      section: 'on-this-day',
      day: '',
    }),
  ).toBe('?tab=moments&section=on-this-day');
  expect(
    locationSearch({
      tab: 'moments',
      section: 'on-this-day',
      day: '07-04',
      filters: { range: '12m' },
    }),
  ).toBe('?tab=moments&section=on-this-day&day=07-04&range=12m');
  expect(
    locationSearch({
      tab: 'moments',
      section: 'on-this-day',
      day: '02-29',
    }),
  ).toBe('?tab=moments&section=on-this-day&day=02-29');
  expect(
    locationSearch({
      tab: 'moments',
      section: 'on-this-day',
      day: '13-45',
    }),
  ).toBe('?tab=moments&section=on-this-day');
  expect(
    locationSearch({
      tab: 'moments',
      section: 'milestones',
      day: '07-04',
    }),
  ).toBe('?tab=moments&section=milestones');
});
