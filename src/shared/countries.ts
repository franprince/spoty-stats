import { COUNTRY_POINTS } from './world-map';

/** ISO 3166-1 alpha-2 codes; membership is independent of map geometry. */
export const ISO_COUNTRIES = new Set(
  'AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BV BW BY BZ CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO FR GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HM HN HR HT HU ID IE IL IM IN IO IQ IR IS IT JE JM JO JP KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT MU MV MW MX MY MZ NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO RS RU RW SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TF TG TH TJ TK TL TM TN TO TR TT TV TW TZ UA UG UM US UY UZ VA VC VE VG VI VN VU WF WS YE YT ZA ZM ZW'.split(
    ' ',
  ),
);

export interface CountryOption {
  code: string;
  name: string;
}

const regionNames =
  typeof Intl !== 'undefined' && typeof Intl.DisplayNames === 'function'
    ? new Intl.DisplayNames(['en'], { type: 'region' })
    : null;

function resolveCountryName(code: string): string {
  const mapped = COUNTRY_POINTS[code]?.name;
  if (mapped) return mapped;
  try {
    const localized = regionNames?.of(code);
    if (localized) return localized;
  } catch {
    /* Fall back to the raw ISO code if Intl cannot resolve it. */
  }
  return code;
}

const COUNTRY_NAME_BY_CODE = new Map<string, string>(
  [...ISO_COUNTRIES].map((code) => [code, resolveCountryName(code)]),
);

/** All 249 valid ISO 3166-1 alpha-2 countries sorted by English display name. */
export const COUNTRY_OPTIONS: readonly CountryOption[] = [...ISO_COUNTRIES]
  .map((code) => ({
    code,
    name: COUNTRY_NAME_BY_CODE.get(code) ?? code,
  }))
  .sort((a, b) => a.name.localeCompare(b.name, 'en'));

export function countryLabel(code: string): string {
  if (code === 'unknown') return 'Unknown';
  const upper = code.toUpperCase();
  return COUNTRY_NAME_BY_CODE.get(upper) ?? COUNTRY_POINTS[upper]?.name ?? code;
}

export function searchCountries(
  query: string,
  exclude?: Iterable<string>,
): CountryOption[] {
  const excluded = exclude ? new Set(exclude) : null;
  const term = query.trim().toLowerCase();
  const available = excluded
    ? COUNTRY_OPTIONS.filter((option) => !excluded.has(option.code))
    : [...COUNTRY_OPTIONS];
  if (!term) return available;
  const exactCode: CountryOption[] = [];
  const prefixMatch: CountryOption[] = [];
  const substringMatch: CountryOption[] = [];
  for (const option of available) {
    const code = option.code.toLowerCase();
    const name = option.name.toLowerCase();
    if (code === term) {
      exactCode.push(option);
    } else if (name.startsWith(term) || code.startsWith(term)) {
      prefixMatch.push(option);
    } else if (name.includes(term)) {
      substringMatch.push(option);
    }
  }
  return [...exactCode, ...prefixMatch, ...substringMatch];
}
