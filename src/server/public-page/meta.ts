import {
  shareCardHeadline,
  shareCardHeight,
  shareCardWidth,
  type ShareCardData,
} from '../../shared/share-card';

const escape = (value: string) =>
  value
    .replaceAll('&', '&amp;')
    .replaceAll('"', '&quot;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;');

const names = new Intl.ListFormat('en-GB', { type: 'conjunction' });

export function shareTitle(data: ShareCardData) {
  const { value, unit } = shareCardHeadline(data);
  return `${value} ${unit}${data.since ? ` since ${data.since}` : ''}`;
}

export function shareDescription(data: ShareCardData) {
  const leaders = data.leaders.slice(0, 3).map((leader) => leader.name);
  const pitch =
    "Every month's leading artists, songs and albums on Music Stats.";
  return leaders.length
    ? `Most played: ${names.format(leaders)}. ${pitch}`
    : pitch;
}

export function shareHead(data: ShareCardData, image: string | null) {
  const title = shareTitle(data);
  const description = shareDescription(data);
  const alt = `${title}. ${description}`;
  const tags: [attribute: 'name' | 'property', key: string, value: string][] = [
    ['name', 'description', description],
    ['property', 'og:type', 'website'],
    ['property', 'og:site_name', 'Music Stats'],
    ['property', 'og:title', title],
    ['property', 'og:description', description],
    ['name', 'twitter:card', image ? 'summary_large_image' : 'summary'],
    ['name', 'twitter:title', title],
    ['name', 'twitter:description', description],
  ];
  if (image)
    tags.push(
      ['property', 'og:image', image],
      ['property', 'og:image:type', 'image/jpeg'],
      ['property', 'og:image:width', String(shareCardWidth)],
      ['property', 'og:image:height', String(shareCardHeight)],
      ['property', 'og:image:alt', alt],
      ['name', 'twitter:image', image],
      ['name', 'twitter:image:alt', alt],
    );
  return tags
    .map(
      ([attribute, key, value]) =>
        `<meta ${attribute}="${key}" content="${escape(value)}" />`,
    )
    .join('\n');
}
