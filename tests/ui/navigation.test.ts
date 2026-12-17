import { expect, it } from 'vitest';
import {
  allFilters,
  defaultSection,
  hasAnyFilter,
  locationSearch,
  navigation,
  parseLocation,
} from '../../src/navigation';

it('registers loading, filtering and report requirements for every view', () => {
  const sections = navigation.flatMap((n) => n.sections);
  const byId = (id: string) => sections.find((s) => s.id === id)!.view;
  for (const dest of navigation)
    expect(defaultSection[dest.id]).toBe(dest.sections[0]?.id ?? '');
  expect(
    sections.filter((s) => s.view.report === 'dashboard').map((s) => s.id),
  ).toEqual(['top', 'on-repeat', 'weekly']);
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
    'compare',
    'habits',
    'chapters',
    'rediscovery',
    'journeys',
    'context',
    'sessions',
    'coverage',
  ]);
  for (const id of [
    'video',
    'spoken',
    'compare',
    'rediscovery',
    'journeys',
    'coverage',
  ]) {
    expect(byId(id)).toMatchObject({ report: 'none', allowEmpty: true });
  }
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
    'compare',
    'habits',
    'chapters',
    'rediscovery',
    'journeys',
    'context',
    'sessions',
  ]);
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

it('lists Compare eras first in Explore, where Explore opens', () => {
  const explore = navigation.find((n) => n.id === 'explore')!;
  expect(explore.sections.map((item) => item.id)).toEqual([
    'compare',
    'habits',
    'chapters',
    'rediscovery',
    'journeys',
    'context',
    'sessions',
    'stories',
  ]);
  // The first tab is the one a bare Explore link opens.
  expect(parseLocation('?tab=explore').section).toBe(explore.sections[0].id);
});
