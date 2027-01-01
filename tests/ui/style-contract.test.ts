// @vitest-environment node
import { list, parse, type Rule } from 'postcss';
import { readdirSync, readFileSync } from 'node:fs';
import ts from 'typescript';
import { expect, it } from 'vitest';

const read = (path: string) => readFileSync(path, 'utf8');
const block = (css: string, start: RegExp) => css.match(start)?.[1] ?? '';
const files = (dir: string, ext: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = `${dir}/${entry.name}`;
    if (entry.isDirectory()) return files(path, ext);
    return path.endsWith(ext) ? [path] : [];
  });

const cssFiles = files('src', '.css');
const motion = cssFiles.filter((path) =>
  path.startsWith('src/components/motion/'),
);
const UI = cssFiles.filter((path) => path.startsWith('src/components/ui/'));
const normalize = (text: string) => text.trim().replace(/\s+/g, ' ');

function parseCss(css: string, from?: string) {
  const root = parse(css, from ? { from } : undefined);
  const rules: Rule[] = [];
  const declarations: {
    selector: string;
    at: string[];
    name: string;
    value: string;
  }[] = [];
  root.walkRules((rule) => {
    rules.push(rule);
  });
  root.walkDecls((decl) => {
    const at: string[] = [];
    let selector = '';
    for (
      let node = decl.parent;
      node && node.type !== 'root';
      node = node.parent
    ) {
      if (node.type === 'rule' && !selector)
        selector = normalize(node.selector);
      if (node.type === 'atrule')
        at.push(normalize(`@${node.name} ${node.params}`));
    }
    declarations.push({
      selector,
      at,
      name: decl.prop,
      value: normalize(decl.value) + (decl.important ? ' !important' : ''),
    });
  });
  return { root, rules, declarations };
}

const parseSheet = (path: string) => parseCss(read(path), path);

const styles = new Map(cssFiles.map((path) => [path, parseSheet(path)]));
const sheet = (path: string) => styles.get(path)!;

it.each(motion)(
  '%s mirrors every reduced-motion guard under :root[data-reduce-motion]',
  (path) => {
    const guards: string[] = [];
    const overrides = new Set<string>();
    for (const rule of sheet(path).rules) {
      const parent = rule.parent;
      if (parent?.type !== 'atrule') continue;
      const reduced =
        parent.name === 'media' &&
        /prefers-reduced-motion:\s*reduce/.test(parent.params);
      const body = rule.nodes
        .filter((n) => n.type === 'decl')
        .map((n) => normalize(n.toString()))
        .join('; ');
      for (const selector of rule.selectors) {
        const key = `${normalize(selector)} { ${body} }`;
        if (reduced) guards.push(`:root[data-reduce-motion] ${key}`);
        if (parent.name === 'layer') overrides.add(key);
      }
    }
    expect(guards.filter((key) => !overrides.has(key))).toEqual([]);
  },
);

it('stops every moment under the in-app motion preference', () => {
  expect(read('src/components/motion/motion.css')).toMatch(
    /:root\[data-reduce-motion\] \[data-moment\] \*,\s*:root\[data-reduce-motion\] \[data-moment\] \*::before,\s*:root\[data-reduce-motion\] \[data-moment\] \*::after \{\s*animation: none !important;/,
  );
});

it('pauses loops off-screen, and only loops under [data-paused]', () => {
  const css = read('src/components/motion/motion.css').replace(
    /\/\*[\s\S]*?\*\//g,
    '',
  );
  // Off-screen (set by useInView on a loop's own node) pauses everything.
  expect(css).toMatch(
    /\[data-offscreen\],\s*\[data-offscreen\] \*,\s*\[data-offscreen\] \*::before,\s*\[data-offscreen\] \*::after \{\s*animation-play-state: paused !important;/,
  );
  // A page's pause reaches the loops alone, through --kit-loop, so an
  // entrance under it (a moment, an enter) still finishes.
  expect(css).toMatch(/\[data-paused\] \{\s*--kit-loop: paused;\s*\}/);
  expect(css).not.toMatch(/\[data-paused\] \*/);
});

it.each(motion)(
  '%s: every loop reads its play state from --kit-loop',
  (path) => {
    sheet(path).root.walkDecls('animation', (animation) => {
      if (!animation.value.includes('infinite')) return;
      const rule = animation.parent;
      if (rule?.type !== 'rule') return;
      // Only the infinite layers pause. Entrances must finish.
      const expected = list
        .comma(animation.value)
        .map((layer) =>
          /\binfinite\b/.test(layer) ? 'var(--kit-loop, running)' : 'running',
        );
      const state = rule.nodes.find(
        (node) => node.type === 'decl' && node.prop === 'animation-play-state',
      );
      expect(
        state?.type === 'decl' && list.comma(state.value),
        rule.selector,
      ).toEqual(expected);
    });
  },
);

/** Every rule body for exactly `selector`, comments dropped, spaces collapsed. */
const rules = (css: string, selector: string) =>
  [...css.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]+)\{([^{}]*)\}/g)]
    .filter((m) => m[1].trim().replace(/\s+/g, ' ') === selector)
    .map((m) => m[2].replace(/\s+/g, ' ').trim());

it('keeps the listening trend tooltip as Recharts drew it', () => {
  const css = read('src/components/explore/habits.css');
  // 14px text, a muted date and the value in the chart's purple.
  expect(rules(css, '.chart-tooltip').join(' ')).toContain(
    'font-size: var(--fs-body);',
  );
  expect(rules(css, '.chart-tooltip-date').join(' ')).toContain(
    'color: var(--muted);',
  );
  expect(rules(css, '.chart-tooltip-value').join(' ')).toContain(
    'color: var(--chart-purple);',
  );
});

it('draws the mirrored wave as proposal 01 does', () => {
  const css = read('src/components/motion/waveform.css');
  // The ripple is the knob's own box, centred on it, and shows only as it
  // spreads: nothing holds it on the knob through its delay.
  expect(
    rules(css, '.kit-wave.is-mirrored .kit-wave-playhead::after').join(' '),
  ).toContain('box-sizing: border-box;');
  expect(
    rules(
      css,
      "[data-moment='play'] .kit-wave.is-mirrored .kit-wave-playhead::after",
    ),
  ).toEqual([
    'animation: kit-wave-ripple 700ms ease-out var(--motion-moment);',
  ]);
  // On a phone the bars stay a comb, dense or not, as 01's slots do.
  expect(css).not.toMatch(/\.is-mirrored\.is-dense/);
  expect(
    rules(css, '.kit-wave.is-mirrored :is(button, span).kit-wave-bar').join(
      ' ',
    ),
  ).toContain('padding: 0 0.5px;');
  // Focus outlines the bar, not its full-height column.
  expect(
    rules(css, '.kit-wave.is-mirrored button.kit-wave-bar:focus-visible'),
  ).toEqual(['outline: none;']);
  expect(
    rules(
      css,
      '.kit-wave.is-mirrored button.kit-wave-bar:focus-visible > .kit-wave-fill',
    ),
  ).toEqual(['outline: 2px solid var(--text); outline-offset: 3px;']);
  // A band's rule is rounded and inset a pixel each side, so a short run
  // reads as a dot.
  const rule = rules(css, '.kit-wave.is-mirrored .kit-wave-band::before').join(
    ' ',
  );
  for (const declaration of [
    'left: 1px;',
    'right: 1px;',
    'height: 4px;',
    'border-radius: 2px;',
    'background: var(--band-color);',
  ])
    expect(rule).toContain(declaration);
});

it("lines a month's picture up with its kicker and fades the blurred copy in", () => {
  const css = read('src/components/home/deck.css');
  expect(rules(css, ".home-deck[data-view='month'] .home-deck-top")).toEqual([
    'align-items: start;',
  ]);
  // A transition from a starting style, not an animation: a paused page
  // still shows the picture.
  expect(rules(css, '.home-deck-amb img').join(' ')).toContain(
    'transition: opacity var(--motion-slow) ease;',
  );
  expect(css).toMatch(
    /@starting-style \{\s*\.home-deck-amb img \{\s*opacity: 0;/,
  );
  expect(rules(css, ':root[data-reduce-motion] .home-deck-amb img')).toEqual([
    'transition: none;',
  ]);
});

it('defines the shape tokens in the token source', () => {
  const css = read('src/styles/tokens.css');
  for (const token of [
    '--radius-mark: 4px;',
    '--radius-control: 10px;',
    '--radius-card: 14px;',
    '--radius-panel: 22px;',
    '--radius-pill: 999px;',
    '--radius-round: 50%;',
    '--radius-art: var(--radius-control);',
  ])
    expect(css).toContain(token);
  // The poster pass's deprecated tokens are gone from every stylesheet.
  expect(css).not.toMatch(/--poster-/);
  for (const path of cssFiles) {
    expect(read(path), path).not.toMatch(/--poster-/);
  }
});

it('defines object colours once and tiers for both themes in the token source', () => {
  const css = read('src/styles/tokens.css');
  const light = block(css, /\n\s*:root \{([^}]*)\}/);
  const dark = block(css, /\n\s*:root\[data-theme='dark'\] \{([^}]*)\}/);
  for (const token of [
    '--object-vinyl: #121014;',
    '--object-groove: #211e24;',
    '--object-flap: #141215;',
    '--object-flap-ink: #f5f3ee;',
    '--object-flap-hinge: rgb(0 0 0 / 60%);',
    '--object-sheen: rgb(255 255 255 / 13%);',
    '--object-sheen-soft: rgb(255 255 255 / 9%);',
    '--object-shell: #26232b;',
    '--object-platter: #19171b;',
    '--object-metal: #c9c3ba;',
    '--object-shadow: rgb(0 0 0 / 55%);',
    '--object-tape: #3d2a1f;',
    '--object-tape-groove: #4c3527;',
    '--object-paper: #f1ece2;',
    '--object-paper-ink: #17151a;',
    '--object-paper-accent: #b4370d;',
    '--object-meter: #f7c178;',
    '--object-meter-ink: #3a2414;',
    '--tier-bronze: #9a5a2a;',
    '--tier-silver: #66707c;',
    '--tier-gold: #8a6a00;',
    '--tier-archive: var(--accent);',
    '--tier-ink: #fffdf9;',
  ])
    expect(light).toContain(token);
  for (const token of [
    '--tier-bronze: #d9925a;',
    '--tier-silver: #b8c0ca;',
    '--tier-gold: #e8c44f;',
    '--tier-ink: #0c0b0d;',
  ])
    expect(dark).toContain(token);
  for (const token of [
    '--object-vinyl:',
    '--object-sheen:',
    '--object-flap-hinge:',
    '--object-shell:',
    '--object-platter:',
    '--object-metal:',
    '--object-shadow:',
    '--object-tape:',
    '--object-tape-groove:',
    '--object-paper:',
    '--object-paper-ink:',
    '--object-paper-accent:',
    '--object-meter:',
    '--object-meter-ink:',
  ])
    expect(css.match(new RegExp(token, 'g'))).toHaveLength(1);
  expect(read('src/components/motion/motion.css')).toMatch(
    /\.tier-gold \{\s*--tier: var\(--tier-gold\);/,
  );
});

it('keeps the motion tokens in the token source and loads the kit rules on every page', () => {
  const css = read('src/styles/tokens.css');
  for (const token of [
    '--motion-quick: 160ms;',
    '--motion-base: 320ms;',
    '--motion-slow: 600ms;',
    '--motion-moment: 1200ms;',
    '--ease-out: cubic-bezier(0.2, 0.8, 0.2, 1);',
    '--ease-spring: cubic-bezier(0.3, 1.4, 0.5, 1);',
    '--ease-roll: cubic-bezier(0.15, 0.8, 0.2, 1);',
  ])
    expect(css).toContain(token);
  const main = read('src/main.tsx');
  expect(main).toContain("import './styles/tokens.css';");
  expect(main).toContain("import './components/motion/motion.css';");
});

it('keeps the kit free of page modules, and Home off Moments', () => {
  // useMoment stands alone; Home's certification comes from the kit.
  expect(read('src/components/motion/useMoment.ts')).not.toMatch(
    /useStoryPlayback/,
  );
  expect(read('src/components/home/LeaderDetail.tsx')).not.toMatch(
    /from '\.\.\/moments\//,
  );
  for (const file of readdirSync('src/components/motion'))
    expect(read(`src/components/motion/${file}`), file).not.toMatch(
      /from '\.\.\/(home|moments)\//,
    );
});

it("draws Home's empty hero frame on the soft surface", () => {
  expect(read('src/components/home/deck.css')).toMatch(
    /\.home-deck-blank \{\s*background: var\(--surface-soft\);\s*\}/,
  );
});

it('keeps the pill look and record internals in the kit', () => {
  const pages =
    read('src/components/moments/moments.css') +
    read('src/components/home/home.css') +
    read('src/components/home/deck.css');
  // Pages place the kit's parts; they never restyle a record's inside.
  expect(pages).not.toMatch(/kit-vinyl|kit-record|--vinyl-|--record-/);
  // One pill look: the kit's. Pages keep only where a pill sits.
  expect(pages).not.toMatch(/\.home-cert \{/);
  const pill = block(pages, /\n\s*\.ms-pill \{([^}]*)\}/);
  expect(pill).not.toMatch(/background|color|border-radius|font-weight/);
  expect(
    read('src/components/home/home.css') + read('src/components/home/deck.css'),
  ).not.toMatch(/\.kit-(wave|replay)/);
});

it("leaves the large pill's size to the kit, and 'plain' to no one", () => {
  const css = read('src/components/moments/moments.css');
  expect(block(css, /\n\s*\.ms-badge-large \.ms-pill \{([^}]*)\}/).trim()).toBe(
    'margin-top: calc(-1 * var(--space-12));',
  );
  expect(read('src/components/moments/Badge.tsx')).not.toMatch(/'plain'/);
  expect(read('src/components/motion/TierPill.tsx')).not.toMatch(/'plain'/);
});

// One CSS file per part: a part's file names only its own kit classes.
// Each new part registers its prefix here.
const PREFIX: Record<string, string> = {
  countdown: 'kit-countdown',
  equalizer: 'kit-eq',
  flaps: 'kit-flap',
  medal: 'kit-medal',
  odometer: 'kit-odo',
  plaque: 'kit-plaque',
  shelf: 'kit-shelf',
  sleeve: 'kit-sleeve',
  'tape-deck': 'kit-deck',
  'tape-spine': 'kit-spine',
  'tier-pill': 'kit-pill',
  turntable: 'kit-tt',
  vinyl: 'kit-vinyl',
  waveform: 'kit-wave',
};
// Public class names that predate the dash rule; pages use them, so they
// stay, and each is named here rather than let a prefix match pass.
const PUBLIC: Record<string, string[]> = { flaps: ['kit-flaps'] };
// A part owns its prefix, or the prefix and a dash: `kit-decks` and
// `kit-flip` are not kit-deck's or kit-flap's.
const owns = (prefix: string, name: string) =>
  name === prefix || name.startsWith(`${prefix}-`);

it('owns a name only at a dash boundary', () => {
  expect(owns('kit-flap', 'kit-flap')).toBe(true);
  expect(owns('kit-flap', 'kit-flap-hinge')).toBe(true);
  expect(owns('kit-flap', 'kit-flaps')).toBe(false);
  expect(owns('kit-deck', 'kit-decks')).toBe(false);
});

it.each(motion.filter((path) => !path.endsWith('/motion.css')))(
  '%s names only its own kit classes and keyframes',
  (path) => {
    const part = path.slice(path.lastIndexOf('/') + 1, -'.css'.length);
    const prefix = PREFIX[part];
    expect(prefix, `register ${part}'s prefix`).toBeDefined();
    const css = read(path);
    const allowed = PUBLIC[part] ?? [];
    const foreign = [...css.matchAll(/\.(kit-[a-z0-9-]+)/g)]
      .map((m) => m[1])
      .filter((name) => !owns(prefix, name) && !allowed.includes(name));
    expect(foreign).toEqual([]);
    // Keyframes share one global namespace, so they get no exceptions.
    const keyframes = [...css.matchAll(/@keyframes\s+(kit-[a-z0-9-]+)/g)]
      .map((m) => m[1])
      .filter((name) => !owns(prefix, name));
    expect(keyframes).toEqual([]);
  },
);

it("leaves room under a milestone badge's name for descenders", () => {
  // The name is clamped to two lines, and the clamp clips at the line box: at
  // 1.25 a "g" or a "j" lost its foot.
  expect(
    rules(read('src/components/moments/moments.css'), '.ms-badge-name'),
  ).toContainEqual(
    expect.stringContaining('line-height: var(--leading-control);'),
  );
});

it("lets a year's measured badge columns shrink with the window", () => {
  // Fixed columns made the list as wide as its old grid, so narrowing the
  // window below 1001px left every year too wide and spilling off the page.
  expect(
    rules(
      read('src/components/moments/moments.css'),
      '.ms-badges[data-columns]',
    ),
  ).toContainEqual(
    expect.stringMatching(
      /grid-template-columns: repeat\( ?var\(--ms-columns\), minmax\(0, var\(--ms-track\)\) ?\);/,
    ),
  );
});

it('leaves no tier, radius or flap definitions in Milestones', () => {
  const css =
    read('src/components/moments/moments.css') +
    read('src/components/moments/milestone-widgets.css');
  expect(css).not.toMatch(/--tier-(bronze|silver|gold|archive|ink):/);
  expect(css).not.toMatch(/--widget-radius|--flap-bg|--flap-ink/);
});

it('keeps literal type sizes and clamp floors at or above 13px', () => {
  const offenders: string[] = [];
  for (const path of cssFiles) {
    for (const { selector, name, value } of sheet(path).declarations) {
      if (name !== 'font-size') continue;
      const floor = value.match(/^(?:clamp\(\s*)?([\d.]+)(px|rem)\b/);
      if (floor && Number(floor[1]) * (floor[2] === 'px' ? 1 : 16) < 13)
        offenders.push(`${path} :: ${selector} :: font-size: ${value}`);
    }
  }
  expect(offenders).toEqual([]);
});

// Cascade layers (specs/2026-11-20-unified-theme-navigation). Unlayered rules
// beat every layer, so one unlayered stylesheet would bury the shared look.
const LAYERS = ['tokens', 'base', 'primitives', 'kit', 'shell', 'sections'];

it('fixes the cascade order before any other stylesheet loads', () => {
  const order = read('src/styles/layers.css').replace(/\/\*[\s\S]*?\*\//g, '');
  expect(order.trim()).toBe(`@layer ${LAYERS.join(', ')};`);
  // The first import of the entry: the order statement is then the first
  // thing in the built stylesheet, ahead of the CSS that App imports.
  const firstImport = read('src/main.tsx').match(/^import [^\n]+/m)?.[0];
  expect(firstImport).toBe("import './styles/layers.css';");
});

// A lazy sheet arrives with its section. An animation it names must be
// defined there, or in a sheet every page has, or it silently does not run
// on a page opened before the sheet that defines it.
it('defines every animation where it is used, or up front', () => {
  const entry = read('src/main.tsx');
  const upFront = [
    ...[...entry.matchAll(/^import '\.\/([^']+\.css)';/gm)].map(
      (m) => `src/${m[1]}`,
    ),
    ...UI,
  ];
  const keyframes = (path: string) =>
    [...read(path).matchAll(/@keyframes\s+([\w-]+)/g)].map((m) => m[1]);
  const shared = new Set(upFront.flatMap(keyframes));
  const words = new Set([
    'none',
    'both',
    'forwards',
    'backwards',
    'infinite',
    'alternate',
    'reverse',
    'normal',
    'running',
    'paused',
    'linear',
    'ease',
    'ease-in',
    'ease-out',
    'ease-in-out',
    'step-start',
    'step-end',
    'inherit',
    'initial',
    'unset',
  ]);
  const missing = cssFiles
    .filter((path) => !path.startsWith('src/video/'))
    .flatMap((path) => {
      const css = read(path).replace(/\/\*[\s\S]*?\*\//g, '');
      const own = new Set(keyframes(path));
      // Functions (`var()`, `cubic-bezier()`, `steps()`) are not names.
      const bare = (value: string) => {
        let flat = value;
        for (let was = ''; was !== flat;) {
          was = flat;
          flat = flat.replace(/[\w-]*\([^()]*\)/g, ' ');
        }
        return flat;
      };
      return [...css.matchAll(/animation(?:-name)?:\s*([^;}]+)/g)]
        .flatMap((m) => bare(m[1]).split(/[\s,]+/))
        .filter(
          (word) =>
            /^[a-zA-Z][\w-]*$/.test(word) &&
            !words.has(word) &&
            !own.has(word) &&
            !shared.has(word),
        )
        .map((word) => `${path}: ${word}`);
    });
  expect([...new Set(missing)]).toEqual([]);
});

const ruleNames = (path: string) =>
  sheet(path).rules.map((rule) => ({
    selectors: rule.selectors.map(normalize),
    names: rule.nodes
      .filter((node) => node.type === 'decl')
      .map((decl) => decl.prop),
  }));

it('defines every token once per theme, in the token source', () => {
  const tokens = ruleNames('src/styles/tokens.css');
  expect(tokens.length).toBeGreaterThan(0);
  for (const rule of tokens) {
    // The token source holds custom properties and nothing else.
    expect(rule.names.filter((name) => !name.startsWith('--'))).toEqual([]);
    // One definition of a name per block.
    const twice = rule.names.filter(
      (name, at) => rule.names.indexOf(name) !== at,
    );
    expect(twice, rule.selectors.join(', ')).toEqual([]);
  }
  // A name set for the dark theme is set there in one block only.
  const dark = tokens
    .filter((rule) => rule.selectors.includes(":root[data-theme='dark']"))
    .flatMap((rule) => rule.names);
  expect(dark.filter((name, at) => dark.indexOf(name) !== at)).toEqual([]);
});

it('sets no custom property on the root outside the token source', () => {
  const root = /^(:root|html)(\[[^\]]*\])?$/;
  const offenders = cssFiles
    .filter((path) => path !== 'src/styles/tokens.css')
    .flatMap((path) =>
      ruleNames(path)
        .filter((rule) => rule.selectors.some((s) => root.test(s)))
        .flatMap((rule) =>
          rule.names
            .filter((name) => name.startsWith('--'))
            .map((name) => `${path} :: ${name}`),
        ),
    );
  expect(offenders).toEqual([]);
});

it.each(cssFiles.filter((path) => path !== 'src/styles/layers.css'))(
  '%s keeps every rule inside one named cascade layer',
  (path) => {
    // Font faces and registered properties do not participate in the cascade.
    const blocks = sheet(path).root.nodes.filter(
      (node) =>
        node.type !== 'comment' &&
        !(
          node.type === 'atrule' &&
          ['font-face', 'property'].includes(node.name)
        ),
    );
    expect(blocks.length).toBe(1);
    const [layer] = blocks;
    expect(
      layer.type === 'atrule' &&
        layer.name === 'layer' &&
        layer.nodes &&
        layer.params,
    ).toBeOneOf(LAYERS);
  },
);

// The scale gate (specs/2026-11-20-unified-theme-navigation, criteria 2 to 4
// and 7). A stylesheet joins MIGRATED when its page has moved off the legacy
// layer; from then on it may only use the shared scales.
// Favorites' own classes, and the shared ones its sheets place. The legacy
// shared names (panel, segmented, artwork and the like) go when the shared
// classes move to the primitives.
const FAVORITES = [
  'favorites',
  'top-',
  'countdown',
  'week',
  'metadata-',
  'ranking',
  'podium-rank',
  'soundtrack',
  'spoken',
  'repeat',
  'on-repeat',
  'kit-',
  'ui-',
  'artwork',
  'analytics-',
  'frame',
  'chart',
];
// A sheet may name a primitive (`ui-`) only to place it, never to restyle it.
// Explore's tools, with the shared classes their rules sit beside.
const EXPLORE = [
  'explore',
  'story',
  'favorites-',
  'month-',
  'genre-',
  'turning-',
  'visual-stories',
  'listening-',
  'layer-',
  'motion-off',
  'pattern',
  'shared-days',
  'shift-',
  'clock-',
  'boomerang-',
  'attraction-',
  'baseline-key',
  'album-run',
  'context',
  'crate',
  'disco',
  'duo',
  'rhythm-',
  'overview-',
  'session',
  'insight',
  'heatmap',
  'connection-',
  'daypart-',
  'discovery-swatch',
  'return-swatch',
  'metric',
  'week',
  'accent',
  'chart',
  'pulse-detail',
  'section-index',
  'two-columns',
  'journey-',
  'rise',
  'fall',
  'selected',
  'secondary',
  'frame',
  'artwork',
  'skeleton-plot',
  'ui-',
];
// The older shared class names, still in most pages' markup. Each lives in
// the primitive's sheet for the same thing, in the same layer, so a page
// meets one definition whichever name its markup uses.
const SHARED_NAMES: Record<string, string[]> = {
  'artwork.css': ['artwork', 'spotify-link'],
};
const MIGRATED: { path: string; layer: string; prefixes: string[] }[] = [
  ...UI.map((path) => ({
    path,
    layer: 'primitives',
    prefixes: ['ui-', ...(SHARED_NAMES[path.split('/').pop()!] ?? [])],
  })),
  {
    path: 'src/components/artwork/art.css',
    layer: 'sections',
    prefixes: ['artist-', 'frame', 'ui-'],
  },
  {
    path: 'src/components/artwork/frame-editor.css',
    layer: 'sections',
    prefixes: ['artist-', 'ui-'],
  },
  { path: 'src/styles/base.css', layer: 'base', prefixes: [] },
  {
    path: 'src/shell.css',
    layer: 'shell',
    prefixes: [
      'app-',
      'main',
      'skip-link',
      'sr-only',
      'theme-',
      'period-toggle',
      'period-panel',
      'sign-out-button',
      'page-edition',
      'coverage-banner',
      'status-dot',
      'analytics-loading',
      'ui-',
    ],
  },
  ...['home', 'deck', 'frame', 'home-names'].map((name) => ({
    path: `src/components/home/${name}.css`,
    layer: 'sections',
    // `primary` is the legacy accent button; the weekly poster is the card
    // Home places, and the shared loading state is sized where it stands.
    prefixes: [
      'home',
      'frame',
      'kit-',
      'ms-',
      'artist-',
      'week-',
      'weekly-poster',
      'analytics-',
      'ui-',
    ],
  })),
  {
    path: 'src/components/public/public-home.css',
    layer: 'sections',
    prefixes: ['public-', 'app-', 'home', 'name-', 'ui-'],
  },
  ...['moments', 'milestone-widgets', 'time-machine', 'unlock'].map((name) => ({
    path: `src/components/moments/${name}.css`,
    layer: 'sections',
    // The shared loading and error states, names and frames are placed here.
    prefixes: [
      'moments',
      'milestones',
      'on-this-day',
      'ms-',
      'otd-',
      'unlock',
      'kit-',
      'analytics-',
      'query-',
      'frame',
      'ui-',
    ],
  })),
  ...[
    'favorites/favorites',
    'favorites/metadata-rankings',
    'favorites/rankings',
    'favorites/soundtrack',
    'favorites/spoken',
    'on-repeat',
    'weekly-favorites',
  ].map((name) => ({
    path: `src/components/${name}.css`,
    layer: 'sections',
    prefixes: FAVORITES,
  })),
  ...[
    'explore',
    'explore/compare',
    'explore/context/context',
    'explore/crate',
    'explore/discography/discography',
    'explore/habits',
    'explore/sessions',
    'insights/insights',
    'listening-stories',
    'listening-stories/favorites-stage',
    'patterns',
  ].map((name) => ({
    path: `src/components/${name}.css`,
    layer: 'sections',
    prefixes: EXPLORE,
  })),
  ...[
    'archive/archive',
    'archive/import-summary',
    'archive/import-tape',
    'explore/coverage-tape',
    'catalog-controls',
  ].map((name) => ({
    path: `src/components/${name}.css`,
    layer: 'sections',
    // Your data's own names, and the shared classes its rules sit beside.
    prefixes: [
      'archive-',
      'coverage-',
      'cov-',
      'import-',
      'export-filters',
      'passkey-',
      'review-list',
      'metadata-',
      'group-',
      'spotify-embed',
      'edition-list',
      'artist-',
      'explore-coverage',
      'level-',
      'recorded',
      'kit-',
      'ui-',
    ],
  })),
  ...motion.map((path) => ({
    path,
    layer: 'kit',
    // motion.css also holds the story controls every stage shares.
    prefixes: ['kit-', 'has-', 'story-controls', 'motion-preference', 'tier-'],
  })),
  {
    // The dev gallery is a page too; its examples place kit parts.
    path: 'src/dev/kit-gallery/kit-gallery.css',
    layer: 'sections',
    prefixes: ['kit-gallery', 'kit-replay', 'motion-preference', 'frame'],
  },
  {
    path: 'src/components/home/month-card.css',
    layer: 'sections',
    prefixes: ['month-card'],
  },
  {
    path: 'src/components/home/record-wall.css',
    layer: 'sections',
    prefixes: ['home-wall'],
  },
  {
    path: 'src/components/details/details.css',
    layer: 'sections',
    // The dialog's own names, and the shared classes its rules sit beside.
    prefixes: [
      'details-',
      'entity-',
      'genre-list',
      'catalog-note',
      'text-button',
      'artwork',
      'frame',
      'kit-',
      'ui-',
    ],
  },
  {
    path: 'src/sign-in.css',
    layer: 'shell',
    prefixes: ['login', 'theme-toggle', 'ui-'],
  },
  {
    path: 'src/components/filters/filters.css',
    layer: 'shell',
    prefixes: [
      'view-filters',
      'period-',
      'more-filters',
      'filter-badge',
      'ui-',
    ],
  },
  {
    path: 'src/components/query-feedback.css',
    layer: 'primitives',
    // The placeholder above Explore is sized where it stands in the page.
    prefixes: ['query-', 'analytics-', 'skeleton-', 'main', 'ui-'],
  },
];
// `path :: selector :: declaration`, each with its reason. Display sizes wait
// for the owner's display scale (P7); kit object geometry is drawn in
// proportion to its container (P8).
const SCALE_EXCEPTIONS: string[] = [
  // P7: a display size keeps its value until the owner settles a display scale.
  'src/components/moments/milestone-widgets.css :: .ms-widget-count .kit-odo, .ms-clock :: font-size: clamp(30px, 22cqi, 64px)',
  'src/components/moments/milestone-widgets.css :: .ms-cal-day :: font-size: 64px',
  'src/components/moments/milestone-widgets.css :: .ms-cal-day :: font-size: 48px',
  'src/components/moments/milestone-widgets.css :: .ms-goal-left .kit-odo :: font-size: clamp(56px, 18cqi, 92px)',
  'src/components/moments/time-machine.css :: .on-this-day .moments-panel-head h2 :: font-size: clamp(34px, 4vw, 44px)',
  "src/components/favorites/favorites.css :: .countdown-name[data-size='xl'] :: font-size: clamp(52px, 7vw, 100px)",
  "src/components/favorites/favorites.css :: .countdown-name[data-size='l'] :: font-size: clamp(42px, 5.4vw, 76px)",
  "src/components/favorites/favorites.css :: .countdown-name[data-size='m'] :: font-size: clamp(32px, 4.2vw, 56px)",
  "src/components/favorites/favorites.css :: .countdown-name[data-size='s'] :: font-size: clamp(26px, 3vw, 40px)",
  'src/components/favorites/spoken.css :: .spoken-summary article > strong :: font-size: clamp(24px, 3vw, 34px)',
  'src/components/on-repeat.css :: .on-repeat-page .ui-panel-heading h2 :: font-size: clamp(32px, 4vw, 52px)',
  'src/components/weekly-favorites.css :: .weeks-head h2 :: font-size: 40px',
  'src/components/weekly-favorites.css :: .weeks-board .kit-flap :: font-size: 48px',
  'src/components/home/home.css :: .home-section-head :is(h2, h3) :: font-size: clamp(32px, 4vw, 52px)',
  'src/components/home/deck.css :: .home-deck-name[data-long] :: font-size: clamp(38px, 4.8vw, 72px)',
  'src/components/home/deck.css :: .home-deck-unknown :: font-size: clamp(28px, 3.4vw, 44px)',
  'src/components/home/deck.css :: .home-clock-figure, .home-clock-gap :: font-size: clamp(30px, 3.4vw, 46px)',
  'src/components/home/record-wall.css :: .home-wall-head h3 :: font-size: clamp(44px, 5.4cqi, 76px)',
  'src/components/explore.css :: .explore-journey-hero h3 :: font-size: clamp(24px, 3vw, 38px)',
  'src/components/explore/compare.css :: .duo-readout > strong :: font-size: clamp(34px, 4vw, 52px)',
  'src/components/explore/crate.css :: .crate-liner h3 :: font-size: clamp(28px, 3.2vw, 40px)',
  'src/components/explore/discography/discography.css :: .disco-readout-big :: font-size: clamp(34px, 5vw, 58px)',
  'src/components/explore/discography/discography.css :: .disco-cover-name :: font-size: max(13px, var(--fs, 12cqi))',
  'src/components/explore/discography/discography.css :: .disco-cover-meta :: font-size: max(13px, 4.6cqi)',
  'src/components/explore/discography/discography.css :: .disco-cover-stamp :: font-size: max(13px, 6cqi)',
  'src/components/explore/discography/discography.css :: .disco-liner h3 :: font-size: clamp(30px, 3.6vw, 44px)',
  'src/components/explore/habits.css :: .rhythm-highlight > strong :: font-size: 58px',
  'src/components/explore/habits.css :: .rhythm-highlight > strong :: font-size: 50px',
  'src/components/explore/sessions.css :: .session-summary article > strong :: font-size: clamp(26px, 3vw, 36px)',
  'src/components/explore/sessions.css :: .explore-sessions .session-hour-highlight > strong :: font-size: 38px',
  'src/components/explore/sessions.css :: .explore-sessions .ui-panel-tool-head h2 :: font-size: clamp(40px, 5.6vw, 72px)',
  'src/components/listening-stories.css :: .story-premiere-date strong :: font-size: clamp(16px, 2vw, 23px)',
  'src/components/listening-stories.css :: .month-spotlight > strong :: font-size: clamp(20px, 2.5vw, 29px)',
  'src/components/listening-stories/favorites-stage.css :: .favorites-stage-heading strong :: font-size: clamp(24px, 3.5vw, 38px)',
  'src/components/patterns.css :: .shared-days-result > div:first-child > strong :: font-size: clamp(48px, 5vw, 68px)',
  'src/components/details/details.css :: .entity-dialog .details-name :: font-size: clamp(40px, 7.4cqi, 84px)',
  'src/components/details/details.css :: .entity-dialog .details-name[data-long] :: font-size: clamp(32px, 5.4cqi, 60px)',
  'src/components/details/details.css :: .details-share dd :: font-size: clamp(48px, 7.6cqi, 80px)',
  'src/components/details/details.css :: .details-clock-figure :: font-size: clamp(24px, 3.4cqi, 36px)',
  'src/dev/kit-gallery/kit-gallery.css :: .kit-gallery-header h1 :: font-size: 40px',
  'src/dev/kit-gallery/kit-gallery.css :: .kit-gallery-number :: font-size: 48px',
  // A stage's travel is timed with its playback: these stay as approved.
  'src/components/listening-stories.css :: .month-cover-scene > button :: transition: transform 500ms ease, opacity 500ms ease',
  'src/components/listening-stories.css :: .month-rank-row :: transition: transform 550ms cubic-bezier(0.22, 0.7, 0.3, 1), opacity 450ms ease',
  'src/components/listening-stories.css :: .month-rank-track > span :: transition: width 550ms cubic-bezier(0.22, 0.7, 0.3, 1)',
  'src/components/listening-stories.css :: .turning-share-track > i, .turning-share-track > b :: transition: width 500ms ease',
  'src/components/listening-stories/favorites-stage.css :: .favorites-racer :: transition: transform 450ms cubic-bezier(0.2, 0.65, 0.3, 1), opacity 450ms ease, border-color 250ms ease',
  'src/components/listening-stories/favorites-stage.css :: .favorites-bar :: transition: transform 450ms cubic-bezier(0.2, 0.65, 0.3, 1)',
  // The card's distance from the top follows the window's height; it is not
  // a spacing step.
  'src/sign-in.css :: .login :: margin: 10vh auto',
];

// The frames of the shareable cards (On repeat, weekly and month cards).
// P8: a kit part keeps its own measures, and the labels fitted to them,
// until the owner settles how objects are drawn. Listed part by part.
const KIT_GEOMETRY: string[] = [
  'src/components/motion/countdown.css :: .kit-countdown :: padding: 26px 32px 22px',
  'src/components/motion/countdown.css :: .kit-countdown::after :: transition: opacity 800ms var(--ease-out)',
  'src/components/motion/countdown.css :: .kit-countdown-show :: --countdown-case: clamp(64px, 30cqw, 200px)',
  'src/components/motion/countdown.css :: .kit-countdown-show :: --countdown-numeral: clamp(92px, 44cqw, 300px)',
  'src/components/motion/countdown.css :: .kit-countdown-show :: gap: 12px 36px',
  'src/components/motion/countdown.css :: .kit-countdown-show :: margin-top: 18px',
  'src/components/motion/countdown.css :: .kit-countdown-rank :: transition: font-weight var(--motion-slow) var(--ease-out), color 500ms var(--ease-out), -webkit-text-stroke-color 500ms var(--ease-out)',
  'src/components/motion/countdown.css :: .kit-countdown-slot :: margin-left: -22px',
  'src/components/motion/countdown.css :: .kit-countdown-burst :: margin: -5px',
  'src/components/motion/countdown.css :: .kit-countdown-rack :: margin-top: 18px',
  'src/components/motion/countdown.css :: .kit-countdown-tracks :: gap: 3px',
  'src/components/motion/countdown.css :: .kit-countdown-tracks > span :: border-radius: 6px 6px 2px 2px',
  'src/components/motion/countdown.css :: .kit-countdown-cols :: gap: 3px',
  'src/components/motion/countdown.css :: .kit-countdown :: padding: 20px 16px 18px',
  'src/components/motion/equalizer.css :: .kit-eq :: gap: 3px',
  'src/components/motion/flaps.css :: .kit-flaps :: gap: 3px',
  'src/components/motion/flaps.css :: .kit-flap :: border-radius: 6px',
  'src/components/motion/flaps.css :: .kit-flap :: font-size: 26px',
  'src/components/motion/medal.css :: .kit-medal-text :: font-size: max(13px, min(30cqi, calc(140cqi / var(--medal-chars))))',
  'src/components/motion/motion.css :: .kit-replay :: padding: 0 14px',
  'src/components/motion/motion.css :: .motion-preference :: gap: 0.5rem',
  'src/components/motion/plaque.css :: .kit-plaque-body :: padding: 22px 20px 18px',
  'src/components/motion/plaque.css :: .kit-plaque-art :: margin: 8px 0 14px',
  'src/components/motion/plaque.css :: .kit-plaque-figure :: font-size: clamp(44px, 18cqi, 76px)',
  'src/components/motion/plaque.css :: .kit-plaque-unit :: font-size: 15px',
  'src/components/motion/plaque.css :: .kit-plaque-name :: font-size: clamp(24px, 5.5cqi, 44px)',
  'src/components/motion/plaque.css :: .kit-plaque-by, .kit-plaque-lines > * :: font-size: 15px',
  'src/components/motion/plaque.css :: .kit-plaque-foot :: padding-top: 14px',
  'src/components/motion/plaque.css :: .kit-plaque-brand :: font-size: 15px',
  'src/components/motion/plaque.css :: .kit-plaque-body :: gap: 22px 40px',
  'src/components/motion/plaque.css :: .kit-plaque-body :: padding: 30px 32px 22px',
  'src/components/motion/plaque.css :: .kit-plaque-figure :: font-size: clamp(60px, 13cqi, 104px)',
  'src/components/motion/shelf.css :: .kit-shelf :: --shelf-pad: 26px',
  'src/components/motion/shelf.css :: .kit-shelf-row :: gap: 44px',
  'src/components/motion/shelf.css :: .kit-shelf-row :: padding: var(--shelf-pad) var(--shelf-pad) 22px',
  'src/components/motion/shelf.css :: .kit-shelf-stack :: --u: min( 10px, calc((100cqi - 2 * var(--shelf-pad)) / var(--shelf-units, 1)) )',
  'src/components/motion/shelf.css :: .kit-shelf-stack :: padding-bottom: 14px',
  'src/components/motion/shelf.css :: .kit-shelf button.kit-shelf-spine :: padding: 10px 0 12px',
  'src/components/motion/shelf.css :: .kit-shelf button.kit-shelf-spine :: border-radius: 3px 3px 0 0',
  'src/components/motion/shelf.css :: .kit-shelf-name :: margin: 12px 0 10px',
  'src/components/motion/shelf.css :: .kit-shelf-name :: --room: 132px',
  'src/components/motion/shelf.css :: .kit-shelf-name :: font-size: max( 13px, min( calc(var(--u) * var(--units) * 0.6), calc(var(--room) / (var(--len, 10) * 0.65)), 28px ) )',
  'src/components/motion/shelf.css :: .kit-shelf-spine[data-multi-year] .kit-shelf-name :: --room: 118px',
  'src/components/motion/shelf.css :: .kit-shelf-spine[data-pressing] .kit-shelf-name :: --room: 121px',
  'src/components/motion/shelf.css :: .kit-shelf-spine[data-multi-year][data-pressing] .kit-shelf-name :: --room: 107px',
  'src/components/motion/shelf.css :: .kit-shelf-spine[data-short] .kit-shelf-name :: --room: 64px',
  'src/components/motion/shelf.css :: .kit-shelf-spine[data-short][data-multi-year] .kit-shelf-name :: --room: 39px',
  'src/components/motion/shelf.css :: .kit-shelf-spine[data-short][data-pressing] .kit-shelf-name :: --room: 53px',
  'src/components/motion/shelf.css :: .kit-shelf-spine[data-short][data-multi-year][data-pressing] .kit-shelf-name :: --room: 28px',
  'src/components/motion/shelf.css :: .kit-shelf-tag :: gap: 7px',
  'src/components/motion/shelf.css :: .kit-shelf-legend p :: margin: 0 0 10px',
  'src/components/motion/shelf.css :: .kit-shelf-legend ul :: gap: 8px 22px',
  'src/components/motion/shelf.css :: .kit-shelf-legend li :: gap: 10px',
  'src/components/motion/shelf.css :: .kit-shelf-row :: gap: 18px',
  'src/components/motion/shelf.css :: .kit-shelf-row :: padding: 16px 14px 14px',
  'src/components/motion/shelf.css :: .kit-shelf-spines :: gap: 3px',
  'src/components/motion/shelf.css :: .kit-shelf-spines :: padding: 30px 22px 0 0',
  'src/components/motion/shelf.css :: .kit-shelf-name :: margin: 0 10px',
  'src/components/motion/shelf.css :: .kit-shelf-name :: font-size: 15px',
  'src/components/motion/tape-deck.css :: .kit-deck :: --deck-door: clamp(6px, 3cqw, 14px)',
  'src/components/motion/tape-deck.css :: .kit-deck :: padding: clamp(10px, 4%, 18px)',
  'src/components/motion/tape-deck.css :: .kit-deck-counter :: border-radius: 6px',
  'src/components/motion/tape-deck.css :: .kit-deck-counter :: font-size: clamp(20px, 9cqw, 42px)',
  'src/components/motion/tape-deck.css :: .kit-deck-meter :: border-radius: 6px',
  'src/components/motion/tape-deck.css :: .kit-deck-cassette :: border-radius: 6px',
  'src/components/motion/tape-deck.css :: .kit-deck-title :: font-size: clamp(20px, 10cqw, 44px)',
  'src/components/motion/tape-deck.css :: .kit-deck-subtitle :: font-size: clamp(13px, 3.6cqw, 17px)',
  'src/components/motion/tape-spine.css :: .kit-spine :: padding: 8px 14px 8px 24px',
  'src/components/motion/tape-spine.css :: .kit-spine-title :: font-size: 15px',
  "src/components/motion/tape-spine.css :: .kit-spine[data-size='large'] :: padding: 10px 14px 12px 26px",
  "src/components/motion/tape-spine.css :: .kit-spine[data-size='large'] .kit-spine-title :: font-size: 28px",
  "src/components/motion/tier-pill.css :: .kit-pill[data-size='large'] :: padding: 3px 10px",
  "src/components/motion/tier-pill.css :: .kit-pill[data-size='large'] :: font-size: 15px",
  'src/components/motion/vinyl.css :: .kit-vinyl[data-band] :: --vinyl-inset: 8px',
  'src/components/motion/waveform.css :: .kit-wave :: padding-top: 10px',
  'src/components/motion/waveform.css :: .kit-wave.has-tag :: padding-top: 52px',
  'src/components/motion/waveform.css :: .kit-wave-playhead::before :: margin-left: -5px',
  'src/components/motion/waveform.css :: .kit-wave-tag :: padding: 6px 10px',
  'src/components/motion/waveform.css :: .kit-wave-tag-swatch :: margin: 0 5px 1px 6px',
  'src/components/motion/waveform.css :: .kit-wave.is-mirrored .kit-wave-playhead::before :: margin-left: -7px',
  'src/components/motion/waveform.css :: .kit-wave.is-mirrored .kit-wave-playhead::after :: margin-left: -7px',
  'src/components/motion/waveform.css :: .kit-wave.is-mirrored .kit-wave-band :: padding-top: 10px',
];
const CARD = /repeat-card|repeat-trio|weekly-poster(?!-actions)|month-card/;
// Every `!important` the stylesheets had before this work, each a motion
// kill switch. The list may shrink; a declaration that is not on it fails.
const IMPORTANT = [
  'src/styles/base.css :: *, *::before, *::after :: scroll-behavior: auto !important',
  'src/styles/base.css :: *, *::before, *::after :: animation: none !important',
  'src/styles/base.css :: *, *::before, *::after :: transition: none !important',
  'src/components/motion/motion.css :: [data-offscreen], [data-offscreen] *, [data-offscreen] *::before, [data-offscreen] *::after :: animation-play-state: paused !important',
  'src/components/motion/motion.css :: [data-moment] *, [data-moment] *::before, [data-moment] *::after :: animation: none !important',
  'src/components/motion/motion.css :: :root[data-reduce-motion] [data-moment] *, :root[data-reduce-motion] [data-moment] *::before, :root[data-reduce-motion] [data-moment] *::after :: animation: none !important',
];
// P8: a fit threshold is the width at which one more column of an object
// fits. It comes from the object's own geometry, not from the page's steps.
const FIT_THRESHOLDS = [
  'src/components/explore/coverage-tape.css :: @container (min-width: 203px)',
  'src/components/explore/coverage-tape.css :: @container (min-width: 279px)',
  'src/components/explore/coverage-tape.css :: @container (min-width: 407px)',
  'src/components/explore/coverage-tape.css :: @container (min-width: 789px)',
  'src/components/motion/countdown.css :: @container countdown (max-width: 1040px)',
  'src/components/motion/countdown.css :: @container countdown (max-width: 660px)',
  'src/components/motion/countdown.css :: @media (max-width: 720px)',
  'src/components/motion/plaque.css :: @container (min-width: 560px)',
  'src/components/motion/shelf.css :: @container kit-shelf (max-width: 600px)',
  'src/components/motion/tape-deck.css :: @container (max-width: 240px)',
  'src/components/motion/waveform.css :: @media (max-width: 600px)',
  // The trend chart takes more room on a very wide window.
  'src/components/explore/habits.css :: @media (min-width: 1600px)',
  // The details deck: where the picture fits beside the words, and where
  // three figures fit in a row.
  'src/components/details/details.css :: @container details (max-width: 720px)',
  'src/components/details/details.css :: @container details (max-width: 520px)',
];
const VIEWPORT_WIDTHS = [480, 750, 1000, 1280];
const CONTAINER_WIDTHS = [360, 480, 640, 800];
const SCALED =
  /^(border(-(top|bottom|start|end)-(left|right|start|end))?-radius|font-size|(row-|column-)?gap|(padding|margin)(-(top|right|bottom|left|inline|block)(-(start|end))?)?)$/;
// A transition is feedback and uses the motion tokens. An animation's timing
// is choreography: it belongs to the part or page that plays it.
const TIMED = /^transition(-(duration|delay))?$/;

// Page and shell sheets sit above the primitives and the kit, so a rule such
// as `.page button` would beat them whatever its specificity. There a control
// is styled through a primitive or its own class, and a bare span or div is
// reached only as a direct child, so it cannot reach into a part.
const PLACES = ['shell', 'sections'];
// `button.own-class` is the section's own control; a bare `button` is not.
const CONTROLS =
  /^(button|a|input|select|textarea|label|summary|dialog|table|th|td)(?![\w.#-])/;
const REACHES_IN = /[\w\])] (span|div|\*)(?![\w-])[^ >+~]*$/;
/**
 * The selectors of a list that style a bare control by descent. `.own > button`
 * passes: a direct child is markup the sheet's own element wrote.
 */
const bareControls = (selectors: string) =>
  list.comma(selectors).filter((selector) => {
    // Hide what is inside brackets, then read the last compound and the
    // combinator before it.
    let flat = selector;
    for (let was = ''; was !== flat;) {
      was = flat;
      flat = flat.replace(/\([^()]*\)|\[[^\][]*\]/g, '_');
    }
    const last = flat.match(/(?:^|(\s*[>+~]\s*|\s+))([^\s>+~]+)$/);
    return !!last && CONTROLS.test(last[2]) && (last[1] ?? '').trim() !== '>';
  });

/** Lengths written as literals: tokens, hairlines, percentages, em and container units pass. */
const rawLengths = (value: string) =>
  [
    ...value
      .replace(/var\(--[\w-]+/g, 'var(')
      .matchAll(/(-?\d*\.?\d+)(px|rem|vw|vh|vmin|vmax|dvh|svh|lvh|ch|pt)\b/g),
  ]
    .filter((m) => !(m[2] === 'px' && Math.abs(Number(m[1])) <= 2))
    .map((m) => m[0]);

const rawTimes = (value: string) =>
  [...value.replace(/var\(--[\w-]+/g, 'var(').matchAll(/(\d*\.?\d+)m?s\b/g)]
    .filter((m) => Number(m[1]) !== 0)
    .map((m) => m[0]);

it.each(MIGRATED)(
  '$path uses only the shared scales, in the $layer layer',
  ({ path, layer, prefixes }) => {
    const css = read(path);
    const flat = css.replace(/\/\*[\s\S]*?\*\//g, '');
    expect(flat.match(/@layer ([a-z]+) \{/)?.[1]).toBe(layer);
    // No colour literal, no specificity bump, no new !important.
    expect(flat.match(/#[0-9a-fA-F]{3,8}\b/g) ?? []).toEqual([]);
    // A colour whose channels are a token (`rgb(var(--x) / a)`) is not a literal.
    expect(
      flat.match(/(?<![\w-])(?:rgba?|hsla?|oklch|oklab)\((?!var\(--)/g) ?? [],
    ).toEqual([]);
    const offenders: string[] = [];
    for (const { selector, at, name, value } of sheet(path).declarations) {
      const where = `${path} :: ${selector} :: ${name}: ${value}`;
      if (value.includes('!important') && !IMPORTANT.includes(where))
        offenders.push(`new !important: ${where}`);
      // An id that something else hangs under is a specificity bump.
      if (/#[a-zA-Z][\w-]*[^,]*[\s>+~]/.test(selector))
        offenders.push(`id as an ancestor: ${where}`);
      if (
        name === 'border-radius' &&
        value
          .split(/[\s/]+/)
          .some((v) => /^[\d.]+px$/.test(v) && parseFloat(v) >= 8)
      )
        offenders.push(`literal tile radius: ${where}`);
      if (SCALE_EXCEPTIONS.includes(where) || KIT_GEOMETRY.includes(where))
        continue;
      // A shareable card keeps its look: its frame is out of scope.
      if (CARD.test(selector)) continue;
      if (/^html\s/.test(selector)) offenders.push(`html prefix: ${where}`);
      if (SCALED.test(name) && rawLengths(value).length)
        offenders.push(`off the scale: ${where}`);
      // A local variable may combine tokens; it may not smuggle a literal in.
      if (name.startsWith('--') && rawLengths(value).length)
        offenders.push(`literal in a local variable: ${where}`);
      if (PLACES.includes(layer)) {
        if (bareControls(selector).length)
          offenders.push(`bare control styled from outside: ${where}`);
        if (REACHES_IN.test(selector))
          offenders.push(`bare container reached by descent: ${where}`);
      }
      if (TIMED.test(name) && rawTimes(value).length)
        offenders.push(`literal duration: ${where}`);
      for (const rule of at) {
        const allowed = rule.startsWith('@container')
          ? CONTAINER_WIDTHS
          : rule.startsWith('@media')
            ? VIEWPORT_WIDTHS
            : null;
        if (!allowed || FIT_THRESHOLDS.includes(`${path} :: ${rule}`)) continue;
        for (const width of rule.matchAll(/width\s*[:<>=]+\s*(\d+)px/g))
          // 751 pairs with 750: the two sides of one breakpoint.
          if (
            !allowed.includes(Number(width[1])) &&
            !allowed.includes(Number(width[1]) - 1)
          )
            offenders.push(`breakpoint ${width[1]}px: ${path} :: ${rule}`);
      }
    }
    expect([...new Set(offenders)]).toEqual([]);
    // A lazy sheet styles only its own classes; states (`is-*`) ride along.
    const classes = [
      ...new Set(
        sheet(path).declarations.flatMap(({ selector }) =>
          [...selector.matchAll(/\.(-?[a-zA-Z_][\w-]*)/g)].map((m) => m[1]),
        ),
      ),
    ];
    expect(
      classes.filter(
        (name) =>
          !name.startsWith('is-') &&
          !prefixes.some((prefix) => name.startsWith(prefix)),
      ),
    ).toEqual([]);
  },
);

// Names a page's sheet may write a rule beside, never alone: the shared
// classes, the primitives, the kit's parts and the state words. A selector
// made only of these would restyle every page that loads after this one.
const BESIDE =
  /^(ui-|kit-|is-|has-|tier-|analytics-|query-|skeleton-|level-|artwork|frame|(spotify-link|selected|motion-preference|story-controls|main|secondary|rise|fall|recorded)$)/;
// Two sheets own a name that is "beside" for everyone else.
const OWNS: Record<string, RegExp> = {
  'src/components/home/frame.css': /^frame/,
  'src/dev/kit-gallery/kit-gallery.css': /^kit-gallery/,
};

it.each(MIGRATED.filter(({ layer }) => layer === 'sections'))(
  '$path: every rule names a class of its own',
  ({ path }) => {
    const mine = (name: string) => OWNS[path]?.test(name) || !BESIDE.test(name);
    const offenders = sheet(path)
      .declarations.filter(
        ({ at }) => !at.some((rule) => rule.startsWith('@keyframes')),
      )
      .flatMap(({ selector }) => list.comma(selector))
      .filter(
        (selector) =>
          ![...selector.matchAll(/\.(-?[a-zA-Z_][\w-]*)/g)].some((m) =>
            mine(m[1]),
          ),
      );
    expect([...new Set(offenders)]).toEqual([]);
  },
);

it('uses no custom property that nothing defines', () => {
  const sheets = cssFiles.filter((path) => !path.startsWith('src/video/'));
  const code = [
    ...files('src/components', '.tsx'),
    ...files('src/dev', '.tsx'),
    'src/App.tsx',
  ];
  const text = (path: string) => read(path).replace(/\/\*[\s\S]*?\*\//g, '');
  const defined = new Set<string>();
  for (const path of sheets)
    for (const m of text(path).matchAll(
      /(--[\w-]+)\s*:|@property\s+(--[\w-]+)/g,
    ))
      defined.add(m[1] ?? m[2]);
  // A component may set one inline, as a style key or with setProperty.
  for (const path of code)
    for (const m of read(path).matchAll(/['"`](--[\w-]+)['"`]|(--[\w-]+)\s*:/g))
      defined.add(m[1] ?? m[2]);
  // Optional page-level override hooks documented in waveform.css.
  const optional = new Set(['--wave-goal', '--wave-ground']);
  const missing = [...sheets, ...code].flatMap((path) =>
    [...text(path).matchAll(/var\(\s*(--[\w-]+)\s*(?:,|\))/g)]
      .filter((m) => !defined.has(m[1]) && !optional.has(m[1]))
      .map((m) => `${path}: ${m[1]}`),
  );
  expect([...new Set(missing)]).toEqual([]);
});

it('puts every stylesheet through the gate', () => {
  const gated = new Set(MIGRATED.map(({ path }) => path));
  // The order statement and the token source hold no rules to check.
  const outside = ['src/styles/layers.css', 'src/styles/tokens.css'];
  expect(
    cssFiles.filter(
      (path) =>
        !path.startsWith('src/video/') &&
        !outside.includes(path) &&
        !gated.has(path),
    ),
  ).toEqual([]);
  const live = new Set(
    MIGRATED.flatMap(({ path }) =>
      sheet(path).declarations.map(
        ({ selector, name, value }) =>
          `${path} :: ${selector} :: ${name}: ${value}`,
      ),
    ),
  );
  expect(
    [...IMPORTANT, ...SCALE_EXCEPTIONS, ...KIT_GEOMETRY].filter(
      (entry) => !live.has(entry),
    ),
  ).toEqual([]);
});

it('keeps the 13px floor in the type scale', () => {
  const css = read('src/styles/tokens.css');
  const sizes = [
    ...css.matchAll(/--fs-[\w-]+:\s*(?:clamp\()?([\d.]+)rem/g),
  ].map((m) => Number(m[1]) * 16);
  expect(sizes.length).toBeGreaterThan(5);
  expect(Math.min(...sizes)).toBe(13);
});

// Style and chart-tick objects (`fontSize: 12`) are drawn in CSS pixels.
// Export cards' SVG attributes (`fontSize="12"`) are viewBox units of an
// image scaled to fit, so they are not counted here.
it('no component styles text under 13px, chart ticks included', () => {
  const offenders = files('src/components', '.tsx').flatMap((path) =>
    [...read(path).matchAll(/fontSize:\s*(\d+(?:\.\d+)?)\b/g)]
      .filter((m) => Number(m[1]) < 13)
      .map((m) => `${path} :: ${m[0]}`),
  );
  expect(offenders).toEqual([]);
});

it('keeps no legacy vinyl styles in the base sheet', () => {
  expect(read('src/styles/base.css')).not.toMatch(
    /\.(record-sleeve|vinyl|vinyl-label|record-spark)\b/,
  );
});

it('uses standard woff2 format instead of deprecated woff2-variations in @font-face', () => {
  const offenders = cssFiles.flatMap((path) =>
    sheet(path)
      .declarations.filter(
        ({ at, name, value }) =>
          at.includes('@font-face') &&
          name === 'src' &&
          /woff2-variations/i.test(value),
      )
      .map(({ value }) => `${path} :: ${value}`),
  );
  expect(offenders).toEqual([]);
});

// Inline confirmation turns destructive triggers red, never smaller: Exclude
// keeps a plain button's full 44px control and surface fill, and Delete
// chapter matches the .disco-button pills beside it.
it('keeps destructive triggers at the size of the buttons they replaced', () => {
  const decl = (path: string, selector: string) =>
    Object.fromEntries(
      sheet(path)
        .declarations.filter((d) => d.selector === selector)
        .map((d) => [d.name, d.value]),
    );
  const exclude = decl(
    'src/components/details/details.css',
    '.catalog-note .catalog-note-exclude',
  );
  expect(exclude['min-height']).toBe('var(--control-l)');
  expect(read('src/styles/tokens.css')).toMatch(/--control-l:\s*44px/);
  expect(exclude.background).toBe('var(--surface)');

  const disco = 'src/components/explore/discography/discography.css';
  const sibling = decl(disco, '.disco-button');
  const danger = decl(disco, '.disco-liner-actions .disco-danger');
  for (const name of ['min-height', 'padding', 'font-size'])
    expect(danger[name], name).toBe(sibling[name]);
});

it('clamps discography sleeve titles to two lines with descender-safe line height inside a flex stack', () => {
  const disco = 'src/components/explore/discography/discography.css';
  const decl = (selector: string) =>
    Object.fromEntries(
      sheet(disco)
        .declarations.filter((d) => d.selector === selector)
        .map((d) => [d.name, d.value]),
    );
  const cover = decl('.disco-cover');
  expect(cover.display).toBe('flex');
  expect(cover['flex-direction']).toBe('column');

  const stage = decl('.disco-cover-stage');
  expect(stage.position).toBe('relative');
  expect(stage['min-height']).toBe('0');
  expect(stage.overflow).toBe('hidden');

  const band = decl('.disco-cover-band');
  expect(band.position).toBe('relative');
  expect(band['min-height']).toBe('30%');
  expect(band.overflow).toBe('hidden');

  const name = decl('.disco-cover-name');
  expect(name.display).toBe('-webkit-box');
  expect(name.overflow).toBe('hidden');
  expect(name['-webkit-box-orient']).toBe('vertical');
  expect(name['-webkit-line-clamp']).toBe('2');
  expect(name['font-family']).toBe('var(--font-display)');
  expect(name['font-size']).toBe('max(13px, var(--fs, 12cqi))');
  expect(Number(name['line-height'])).toBeGreaterThanOrEqual(1.15);
  expect(Number(name['line-height'])).toBeLessThanOrEqual(1.3);
});

it('gives the embedded frame editor and hero decks tokenized scroll margins without a thumbnail preview', () => {
  const editorDecls = sheet(
    'src/components/artwork/frame-editor.css',
  ).declarations;
  expect(editorDecls.some((d) => d.selector.includes('.artist-preview'))).toBe(
    false,
  );

  const topMargin = editorDecls.find(
    (d) =>
      d.selector === '.artist-editor' &&
      d.name === 'scroll-margin-top' &&
      !d.at.some((rule) => rule.startsWith('@media')),
  );
  expect(topMargin?.value).toBe('var(--space-16)');

  const homeDeckTopMargin = sheet(
    'src/components/home/deck.css',
  ).declarations.find(
    (d) =>
      d.selector === '.home-deck-top' &&
      d.name === 'scroll-margin-top' &&
      !d.at.some((rule) => rule.startsWith('@media')),
  );
  expect(homeDeckTopMargin?.value).toBe('var(--space-16)');

  const detailsDecls = sheet('src/components/details/details.css').declarations;
  const detailsDeckTopMargin = detailsDecls.find(
    (d) =>
      d.selector === '.details-deck-top' &&
      d.name === 'scroll-margin-top' &&
      !d.at.some((rule) => rule.startsWith('@media')),
  );
  expect(detailsDeckTopMargin?.value).toBe('var(--space-16)');

  const detailsAnchorHeaderMargin = detailsDecls.find(
    (d) =>
      list
        .comma(d.selector)
        .includes(
          '.details-dialog:has(.ui-dialog-header) .details-tabs-anchor',
        ) &&
      d.name === 'scroll-margin-top' &&
      !d.at.some((rule) => rule.startsWith('@media')),
  );
  const detailsDeckHeaderMargin = detailsDecls.find(
    (d) =>
      list
        .comma(d.selector)
        .includes('.details-dialog:has(.ui-dialog-header) .details-deck-top') &&
      d.name === 'scroll-margin-top' &&
      !d.at.some((rule) => rule.startsWith('@media')),
  );
  expect(detailsAnchorHeaderMargin?.value).toBe('var(--space-56)');
  expect(detailsDeckHeaderMargin?.value).toBe(detailsAnchorHeaderMargin?.value);

  const touchMedia = '@media (max-width: 750px), (pointer: coarse)';
  const detailsAnchorTouchMargin = detailsDecls.find(
    (d) =>
      list
        .comma(d.selector)
        .includes(
          '.details-dialog:has(.ui-dialog-header) .details-tabs-anchor',
        ) &&
      d.name === 'scroll-margin-top' &&
      d.at.includes(touchMedia),
  );
  const detailsDeckTouchMargin = detailsDecls.find(
    (d) =>
      list
        .comma(d.selector)
        .includes('.details-dialog:has(.ui-dialog-header) .details-deck-top') &&
      d.name === 'scroll-margin-top' &&
      d.at.includes(touchMedia),
  );
  expect(detailsAnchorTouchMargin?.value).toBe(
    'calc(var(--space-56) + var(--space-8))',
  );
  expect(detailsDeckTouchMargin?.value).toBe(detailsAnchorTouchMargin?.value);

  const mobileBottom = (
    declarations: ReturnType<typeof sheet>['declarations'],
    selector: string,
  ) =>
    declarations.find(
      (d) =>
        list.comma(d.selector).includes(selector) &&
        d.name === 'scroll-margin-bottom' &&
        d.at.includes('@media (max-width: 750px)'),
    );
  const expectedBottom =
    'calc(var(--tabbar-height) + var(--space-16) + env(safe-area-inset-bottom))';
  const normalize = (value?: string) =>
    value
      ?.replace(/\s+/g, ' ')
      .trim()
      .replace(/\(\s+/g, '(')
      .replace(/\s+\)/g, ')');
  expect(normalize(mobileBottom(editorDecls, '.artist-editor')?.value)).toBe(
    expectedBottom,
  );
  expect(normalize(mobileBottom(editorDecls, '.artist-tools')?.value)).toBe(
    expectedBottom,
  );
  expect(
    normalize(
      mobileBottom(
        sheet('src/components/home/deck.css').declarations,
        '.home-deck-top[data-framing]',
      )?.value,
    ),
  ).toBe(expectedBottom);
});

// Intentional non-CSS class hooks queried by tests or visual capture scripts.
// Every entry must remain live in JSX and absent from non-video CSS.
const NON_CSS_CLASS_HOOKS = [
  'duo-tt',
  'explore-context',
  'explore-journeys',
  'home-cert',
  'moments',
  'story-genre-room',
];

it('renders no static JSX className token without a matching CSS selector', () => {
  const sheets = cssFiles.filter((path) => !path.startsWith('src/video/'));
  const defined = new Set<string>();
  for (const path of sheets) {
    for (const rule of sheet(path).rules) {
      const selector = rule.selector.replace(/\[[^\]]*\]/g, '');
      for (const m of selector.matchAll(/\.(-?[a-zA-Z_][\w-]*)/g)) {
        defined.add(m[1]);
      }
    }
  }

  const code = [
    ...files('src/components', '.tsx'),
    ...files('src/dev', '.tsx'),
    'src/App.tsx',
  ];
  const allowlist = new Set(NON_CSS_CLASS_HOOKS);
  const usedHooks = new Set<string>();
  const offenders: string[] = [];

  for (const path of code) {
    for (const m of read(path).matchAll(
      /\bclassName=(?:"([^"]*)"|'([^']*)')/g,
    )) {
      const raw = m[1] ?? m[2] ?? '';
      for (const token of raw.trim().split(/\s+/).filter(Boolean)) {
        if (token.startsWith('is-')) continue;
        if (defined.has(token)) continue;
        if (allowlist.has(token)) {
          usedHooks.add(token);
          continue;
        }
        offenders.push(`${path}: ${token}`);
      }
    }
  }

  expect([...new Set(offenders)]).toEqual([]);
  expect(NON_CSS_CLASS_HOOKS.filter((hook) => !usedHooks.has(hook))).toEqual(
    [],
  );
});

it('preserves inverted contrast on hovered pressed chips', () => {
  const declarations = sheet('src/components/ui/chip.css').declarations;
  const pressedRuleDecls = Object.fromEntries(
    declarations
      .filter((d) => {
        const selectors = list.comma(d.selector);
        return (
          d.at.includes('@layer primitives') &&
          selectors.includes(".ui-chip[aria-pressed='true']") &&
          selectors.includes(
            ".ui-chip[aria-pressed='true']:hover:not(:disabled)",
          )
        );
      })
      .map((d) => [d.name, d.value]),
  );

  expect(pressedRuleDecls['border-color']).toBe('var(--text)');
  expect(pressedRuleDecls.background).toBe('var(--text)');
  expect(pressedRuleDecls.color).toBe('var(--bg)');
});

function parseHexRgb(hex: string): [number, number, number] {
  const m = hex.trim().match(/^#([0-9a-f]{6})$/i);
  if (!m) throw new Error(`Expected 6-digit hex colour, got ${hex}`);
  const value = parseInt(m[1], 16);
  return [(value >> 16) & 255, (value >> 8) & 255, value & 255];
}

function relativeLuminance([r, g, b]: [number, number, number]): number {
  const channel = (c: number) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

function contrastRatio(
  fg: [number, number, number],
  bg: [number, number, number],
  alpha = 1,
): number {
  const blended: [number, number, number] = [
    fg[0] * alpha + bg[0] * (1 - alpha),
    fg[1] * alpha + bg[1] * (1 - alpha),
    fg[2] * alpha + bg[2] * (1 - alpha),
  ];
  const l1 = relativeLuminance(blended);
  const l2 = relativeLuminance(bg);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

it('paints paper accents with --object-paper-accent at WCAG AA contrast', () => {
  const tokens = read('src/styles/tokens.css');
  const root = block(tokens, /\n\s*:root \{([^}]*)\}/);
  const paperHex = root.match(/--object-paper:\s*(#[0-9a-f]{6});/i)?.[1];
  const accentHex = root.match(
    /--object-paper-accent:\s*(#[0-9a-f]{6});/i,
  )?.[1];
  expect(paperHex).toBe('#f1ece2');
  expect(accentHex).toBe('#b4370d');

  const stampDecls = Object.fromEntries(
    sheet('src/components/explore/discography/discography.css')
      .declarations.filter((d) => d.selector === '.disco-cover-stamp')
      .map((d) => [d.name, d.value]),
  );
  expect(stampDecls.border).toContain('var(--object-paper-accent)');
  expect(stampDecls.color).toBe('var(--object-paper-accent)');
  const stampOpacity = Number(stampDecls.opacity);
  expect(stampOpacity).toBe(0.92);

  const spineDecls = Object.fromEntries(
    sheet('src/components/motion/shelf.css')
      .declarations.filter(
        (d) => d.selector === '.kit-shelf-spine[data-pressing]::after',
      )
      .map((d) => [d.name, d.value]),
  );
  expect(spineDecls.background).toBe('var(--object-paper-accent)');

  const coverageDecls = sheet(
    'src/components/explore/coverage-tape.css',
  ).declarations;
  for (const state of ['1', '2', '3', '4']) {
    const bg = coverageDecls.find(
      (d) =>
        d.selector === `.cov-photo > [data-state='${state}']` &&
        d.name === 'background',
    )?.value;
    expect(bg, `data-state='${state}'`).toContain('var(--object-paper-accent)');
  }

  const paperRgb = parseHexRgb(paperHex!);
  const accentRgb = parseHexRgb(accentHex!);
  expect(contrastRatio(accentRgb, paperRgb)).toBeGreaterThanOrEqual(4.5);
  expect(
    contrastRatio(accentRgb, paperRgb, stampOpacity),
  ).toBeGreaterThanOrEqual(4.5);
});

it('keeps the section rail at a fixed width and stacks scope cues on a second line', () => {
  const decls = sheet('src/shell.css').declarations;
  const baseDecls = (selector: string) =>
    Object.fromEntries(
      decls
        .filter(
          (d) =>
            list.comma(d.selector).includes(selector) &&
            !d.at.some((rule) => rule.startsWith('@media')),
        )
        .map((d) => [d.name, d.value]),
    );

  // The rail flex item must not expand past its fixed basis when section links
  // carry scope cues or switch to bold active text.
  const rail = baseDecls('.app-rail');
  expect(rail.flex).toBe('0 0 268px');
  expect(rail['min-width']).toBe('0');

  const railNav = baseDecls('.app-rail > nav');
  expect(railNav['grid-template-columns']).toBe('minmax(0, 1fr)');

  // Section links place icon + full-width label on row 1 and any scope cue on
  // row 2 in column 2 so the cue can neither widen the rail nor clip the label.
  const section = baseDecls('.app-section');
  expect(section.display).toBe('grid');
  expect(section['grid-template-columns']).toBe('auto minmax(0, 1fr)');
  expect(section['min-width']).toBe('0');
  expect(section['white-space']).toBeUndefined();

  const scope = baseDecls('.app-section-scope');
  expect(scope['grid-column']).toBe('2');
  expect(scope['min-width']).toBe('0');
  expect(scope['margin-left']).toBeUndefined();
  expect(scope['flex-shrink']).toBeUndefined();
});

it('sets dark color-scheme on the always-dark home hero deck', () => {
  const colorScheme = sheet('src/components/home/deck.css').declarations.find(
    (d) =>
      d.at.includes('@layer sections') &&
      d.selector === '.home-deck-top' &&
      d.name === 'color-scheme',
  )?.value;
  expect(colorScheme).toBe('dark');
});

const MIGRATED_ARCHIVE_PANELS = [
  'src/components/ExportControls.tsx',
  'src/components/ImportControls.tsx',
  'src/components/MetadataPanel.tsx',
  'src/components/PasskeyPanel.tsx',
  'src/components/TrackGrouping.tsx',
  'src/components/archive/ArchiveCoverage.tsx',
  'src/components/archive/ExclusionsPanel.tsx',
  'src/components/archive/ScheduledBackups.tsx',
  'src/components/archive/SpotifyConnection.tsx',
];

function jsxStringAttribute(
  node: ts.JsxOpeningLikeElement,
  name: string,
  sourceFile: ts.SourceFile,
): string | undefined {
  for (const prop of node.attributes.properties) {
    if (
      !ts.isJsxAttribute(prop) ||
      prop.name.getText(sourceFile) !== name ||
      !prop.initializer
    ) {
      continue;
    }
    if (ts.isStringLiteral(prop.initializer)) return prop.initializer.text;
    if (
      ts.isJsxExpression(prop.initializer) &&
      prop.initializer.expression &&
      (ts.isStringLiteral(prop.initializer.expression) ||
        ts.isNoSubstitutionTemplateLiteral(prop.initializer.expression))
    ) {
      return prop.initializer.expression.text;
    }
  }
  return undefined;
}

function isAllowedSpecializedInput(
  path: string,
  node: ts.JsxOpeningLikeElement,
  sourceFile: ts.SourceFile,
): boolean {
  const type = jsxStringAttribute(node, 'type', sourceFile);
  if (type === 'file' || type === 'range') return true;
  if (jsxStringAttribute(node, 'role', sourceFile) === 'combobox') return true;
  if (
    path === 'src/components/listening-stories/Origins.tsx' &&
    jsxStringAttribute(node, 'className', sourceFile) === 'story-combobox-input'
  ) {
    return true;
  }
  if (
    path === 'src/components/motion/StoryControls.tsx' &&
    type === 'checkbox'
  ) {
    return true;
  }
  return false;
}

function findRawArchiveControls(path: string, source: string): string[] {
  const sourceFile = ts.createSourceFile(
    path,
    source,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX,
  );
  const offenders: string[] = [];

  const visit = (node: ts.Node) => {
    if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
      const tag = node.tagName.getText(sourceFile);
      const line =
        sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile))
          .line + 1;
      if (tag === 'button' || tag === 'select' || tag === 'label') {
        offenders.push(`${path}:${line} <${tag}>`);
      } else if (tag === 'input') {
        const type = jsxStringAttribute(node, 'type', sourceFile);
        const isImportFileInput =
          path === 'src/components/ImportControls.tsx' && type === 'file';
        if (!isImportFileInput) {
          offenders.push(
            `${path}:${line} <input${type ? ` type="${type}"` : ''}>`,
          );
        }
      }
    }
    ts.forEachChild(node, visit);
  };

  visit(sourceFile);
  return offenders;
}

function findRawFormControls(path: string, source: string): string[] {
  const sourceFile = ts.createSourceFile(
    path,
    source,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX,
  );
  const offenders: string[] = [];

  const visit = (node: ts.Node) => {
    if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
      const tag = node.tagName.getText(sourceFile);
      const line =
        sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile))
          .line + 1;
      if (tag === 'select') {
        offenders.push(`${path}:${line} <select>`);
      } else if (
        tag === 'input' &&
        !isAllowedSpecializedInput(path, node, sourceFile)
      ) {
        const type = jsxStringAttribute(node, 'type', sourceFile);
        offenders.push(
          `${path}:${line} <input${type ? ` type="${type}"` : ''}>`,
        );
      }
    }
    ts.forEachChild(node, visit);
  };

  visit(sourceFile);
  return offenders;
}

it('detects native archive form controls while allowing the import file input', () => {
  expect(
    findRawArchiveControls(
      'src/components/ExportControls.tsx',
      '<form><label>From<input type="date" /></label><input type="checkbox" /></form>',
    ),
  ).toEqual([
    'src/components/ExportControls.tsx:1 <label>',
    'src/components/ExportControls.tsx:1 <input type="date">',
    'src/components/ExportControls.tsx:1 <input type="checkbox">',
  ]);
  expect(
    findRawArchiveControls(
      'src/components/MetadataPanel.tsx',
      '<label>Limit<input type="number" /></label>',
    ),
  ).toEqual([
    'src/components/MetadataPanel.tsx:1 <label>',
    'src/components/MetadataPanel.tsx:1 <input type="number">',
  ]);
  expect(
    findRawArchiveControls(
      'src/components/ImportControls.tsx',
      '<div><input type="file" hidden /><input type="text" /></div>',
    ),
  ).toEqual(['src/components/ImportControls.tsx:1 <input type="text">']);
});

it('detects raw select and standard input controls outside src/components/ui while allowing specialized inputs', () => {
  expect(
    findRawFormControls(
      'src/components/explore/Example.tsx',
      '<div><select /><input /><input type="date" /><input type="url" /><input type="file" /><input type="range" /><input type="search" role="combobox" /></div>',
    ),
  ).toEqual([
    'src/components/explore/Example.tsx:1 <select>',
    'src/components/explore/Example.tsx:1 <input>',
    'src/components/explore/Example.tsx:1 <input type="date">',
    'src/components/explore/Example.tsx:1 <input type="url">',
  ]);
});

it('uses shared UI primitives instead of raw controls in migrated archive panels', () => {
  const offenders = MIGRATED_ARCHIVE_PANELS.flatMap((path) =>
    findRawArchiveControls(path, read(path)),
  );
  expect(offenders).toEqual([]);
});

it('uses shared form primitives instead of raw select or standard input across all components outside src/components/ui', () => {
  const componentFiles = files('src/components', '.tsx').filter(
    (path) => !path.startsWith('src/components/ui/'),
  );
  const offenders = componentFiles.flatMap((path) =>
    findRawFormControls(path, read(path)),
  );
  expect(offenders).toEqual([]);
});

it('lets the import retry button wrap long export names inside its spine', () => {
  expect(read('src/components/ImportControls.tsx')).toMatch(
    /<Button\b[^>]*\bclassName="import-retry"/,
  );
  const buttonDecls = Object.fromEntries(
    sheet('src/components/ui/button.css')
      .declarations.filter((d) => d.selector === '.ui-button')
      .map((d) => [d.name, d.value]),
  );
  expect(buttonDecls['white-space']).toBe('nowrap');

  const retryDecls = Object.fromEntries(
    sheet('src/components/archive/import-tape.css')
      .declarations.filter((d) => d.selector === '.import-retry')
      .map((d) => [d.name, d.value]),
  );
  expect(retryDecls['white-space']).toBe('normal');
  expect(retryDecls['overflow-wrap']).toBe('anywhere');
  expect(retryDecls['max-width']).toBe('100%');
});

it('keeps the listening context view switcher on one scrollable mobile row via ui-overflow-fade-frame', () => {
  const frameDecls = sheet('src/components/ui/overflow-fade.css').declarations;
  const contextDecls = sheet(
    'src/components/explore/context/context.css',
  ).declarations;
  const desktopMedia = '@media (min-width: 751px)';
  const mobileMedia = '@media (max-width: 750px)';
  const narrowMedia = '@media (max-width: 480px)';

  const frameBase = Object.fromEntries(
    frameDecls
      .filter(
        (d) =>
          d.at.includes('@layer primitives') &&
          list.comma(d.selector).includes('.ui-overflow-fade-frame') &&
          !d.at.includes(mobileMedia),
      )
      .map((d) => [d.name, d.value]),
  );
  expect(frameBase.position).toBe('relative');
  expect(frameBase['min-width']).toBe('0');

  const frameStart = Object.fromEntries(
    frameDecls
      .filter(
        (d) =>
          d.at.includes('@layer primitives') &&
          list
            .comma(d.selector)
            .includes('.ui-overflow-fade-frame[data-more-start]::before'),
      )
      .map((d) => [d.name, d.value]),
  );
  expect(frameStart['pointer-events']).toBe('none');
  expect(frameStart.inset).toBe('1px auto 1px 1px');
  expect(frameStart.background).toBe(
    'linear-gradient( to right, var(--overflow-fade-bg, var(--surface)), transparent )',
  );

  const frameEnd = Object.fromEntries(
    frameDecls
      .filter(
        (d) =>
          d.at.includes('@layer primitives') &&
          list
            .comma(d.selector)
            .includes('.ui-overflow-fade-frame[data-more-end]::after'),
      )
      .map((d) => [d.name, d.value]),
  );
  expect(frameEnd['pointer-events']).toBe('none');
  expect(frameEnd.inset).toBe('1px 1px 1px auto');
  expect(frameEnd.background).toBe(
    'linear-gradient( to left, var(--overflow-fade-bg, var(--surface)), transparent )',
  );

  const mobileFrame = Object.fromEntries(
    frameDecls
      .filter(
        (d) =>
          d.at.includes('@layer primitives') &&
          list.comma(d.selector).includes('.ui-overflow-fade-frame') &&
          d.at.includes(mobileMedia),
      )
      .map((d) => [d.name, d.value]),
  );
  expect(mobileFrame.width).toBe('100%');

  const mobileViews = Object.fromEntries(
    frameDecls
      .filter(
        (d) =>
          d.at.includes('@layer primitives') &&
          list
            .comma(d.selector)
            .includes('.ui-overflow-fade-frame > .ui-chips.is-segmented') &&
          d.at.includes(mobileMedia),
      )
      .map((d) => [d.name, d.value]),
  );
  expect(mobileViews['flex-wrap']).toBe('nowrap');
  expect(mobileViews['overflow-x']).toBe('auto');
  expect(mobileViews['overscroll-behavior-x']).toBe('contain');
  expect(mobileViews['scrollbar-width']).toBe('none');

  const mobileChip = Object.fromEntries(
    frameDecls
      .filter(
        (d) =>
          d.at.includes('@layer primitives') &&
          list
            .comma(d.selector)
            .includes(
              '.ui-overflow-fade-frame > .ui-chips.is-segmented > .ui-chip',
            ) &&
          d.at.includes(mobileMedia),
      )
      .map((d) => [d.name, d.value]),
  );
  expect(mobileChip.flex).toBe('1 0 auto');

  const narrowChip = Object.fromEntries(
    frameDecls
      .filter(
        (d) =>
          d.at.includes('@layer primitives') &&
          list
            .comma(d.selector)
            .includes(
              '.ui-overflow-fade-frame > .ui-chips.is-segmented > .ui-chip',
            ) &&
          d.at.includes(narrowMedia),
      )
      .map((d) => [d.name, d.value]),
  );
  expect(narrowChip.padding).toBe('var(--space-6) var(--space-4)');

  const contextFrame = Object.fromEntries(
    contextDecls
      .filter((d) => list.comma(d.selector).includes('.context-views-frame'))
      .map((d) => [d.name, d.value]),
  );
  expect(contextFrame['--overflow-fade-bg']).toBe('var(--bg)');

  expect(
    contextDecls.filter(
      (d) =>
        list.comma(d.selector).includes('.context-views') &&
        d.name === 'flex-wrap',
    ),
  ).toEqual([]);

  const contextDesktopButton = Object.fromEntries(
    contextDecls
      .filter(
        (d) =>
          list.comma(d.selector).includes('.context-views > button') &&
          d.at.includes(desktopMedia),
      )
      .map((d) => [d.name, d.value]),
  );
  expect(contextDesktopButton.flex).toBe('1 1 auto');
  expect(
    contextDecls.filter(
      (d) =>
        list.comma(d.selector).includes('.context-views > button') &&
        d.name === 'flex' &&
        !d.at.includes(desktopMedia),
    ),
  ).toEqual([]);
});

it('keeps the Habits section index sticky inside .section-index-frame with matching overflow fade bg', () => {
  const insightsDecls = sheet(
    'src/components/insights/insights.css',
  ).declarations;
  const mobileMedia = '@media (max-width: 750px)';

  const frame = Object.fromEntries(
    insightsDecls
      .filter(
        (d) =>
          d.at.includes('@layer sections') &&
          list.comma(d.selector).includes('.section-index-frame') &&
          !d.at.includes(mobileMedia),
      )
      .map((d) => [d.name, d.value]),
  );
  expect(frame.position).toBe('sticky');
  expect(frame.top).toBe('0');
  expect(frame['z-index']).toBe('10');
  expect(frame.background).toBe('var(--bg)');
  expect(frame['border-bottom']).toBe('1px solid var(--line)');
  expect(frame['--overflow-fade-bg']).toBe('var(--bg)');

  const indexBase = Object.fromEntries(
    insightsDecls
      .filter(
        (d) =>
          d.at.includes('@layer sections') &&
          list.comma(d.selector).includes('.section-index') &&
          !d.at.includes(mobileMedia),
      )
      .map((d) => [d.name, d.value]),
  );
  expect(indexBase.position).toBeUndefined();
  expect(indexBase.background).toBeUndefined();
  expect(indexBase['border-bottom']).toBeUndefined();
  expect(indexBase['flex-wrap']).toBe('wrap');

  const indexMobile = Object.fromEntries(
    insightsDecls
      .filter(
        (d) =>
          d.at.includes('@layer sections') &&
          list.comma(d.selector).includes('.section-index') &&
          d.at.includes(mobileMedia),
      )
      .map((d) => [d.name, d.value]),
  );
  expect(indexMobile['flex-wrap']).toBe('nowrap');
  expect(indexMobile['overflow-x']).toBe('auto');
  expect(indexMobile['overscroll-behavior-x']).toBe('contain');
  expect(indexMobile['scrollbar-width']).toBe('none');
});

it('gives selects in the Favorites horizontal field row auto width so labels stay on one line', () => {
  const declarations = sheet(
    'src/components/listening-stories/favorites-stage.css',
  ).declarations;
  const fieldDecls = Object.fromEntries(
    declarations
      .filter(
        (d) =>
          d.at.includes('@layer sections') &&
          list
            .comma(d.selector)
            .includes('.favorites-panel > .story-fields > label'),
      )
      .map((d) => [d.name, d.value]),
  );
  expect(fieldDecls['flex-direction']).toBe('row');

  const selectDecls = Object.fromEntries(
    declarations
      .filter(
        (d) =>
          d.at.includes('@layer sections') &&
          list
            .comma(d.selector)
            .includes('.favorites-panel > .story-fields > label > select'),
      )
      .map((d) => [d.name, d.value]),
  );
  expect(selectDecls.width).toBe('auto');
});

type SheetDeclaration = ReturnType<typeof parseCss>['declarations'][number];

const isUpTo480MediaBranch = (branch: string) => {
  const normalized = normalize(branch).toLowerCase();
  if (/\b(?:not|or)\b/.test(normalized)) return false;
  const maxWidth = normalized.match(/\(\s*max-width\s*:\s*([\d.]+)px\s*\)/);
  if (maxWidth && Number(maxWidth[1]) <= 480) return true;
  const rangeLte = normalized.match(/\(\s*width\s*<=\s*([\d.]+)px\s*\)/);
  if (rangeLte && Number(rangeLte[1]) <= 480) return true;
  const rangeLt = normalized.match(/\(\s*width\s*<\s*([\d.]+)px\s*\)/);
  if (rangeLt && Number(rangeLt[1]) <= 480) return true;
  return false;
};

const isUpTo480Media = (at: string[]) =>
  at.some((rule) => {
    if (!rule.startsWith('@media ')) return false;
    const branches = list.comma(rule.slice('@media '.length));
    return branches.length > 0 && branches.every(isUpTo480MediaBranch);
  });

function assertStoryPanelHorizontalFieldRowContract(
  declarations: SheetDeclaration[],
) {
  const above480 = (selector: string) =>
    declarations.filter(
      (d) =>
        d.at.includes('@layer sections') &&
        !isUpTo480Media(d.at) &&
        list.comma(d.selector).includes(selector),
    );

  const labelDecls = above480('.story-panel > .story-fields > label');
  const fieldDecls = Object.fromEntries(
    labelDecls.map((d) => [d.name, d.value]),
  );
  expect(fieldDecls['flex-direction']).toBe('row');
  expect(fieldDecls['align-items']).toBe('center');
  expect(
    labelDecls.filter(
      (d) =>
        (d.name === 'flex-direction' && d.value !== 'row') ||
        (d.name === 'align-items' && d.value !== 'center'),
    ),
  ).toEqual([]);

  const selectRows = above480('.story-panel > .story-fields > label > select');
  const selectDecls = Object.fromEntries(
    selectRows.map((d) => [d.name, d.value]),
  );
  expect(selectDecls.width).toBe('auto');
  expect(
    selectRows.filter((d) => d.name === 'width' && d.value !== 'auto'),
  ).toEqual([]);
}

it('gives selects in story-panel horizontal field rows auto width so labels stay on one line', () => {
  assertStoryPanelHorizontalFieldRowContract(
    sheet('src/components/listening-stories.css').declarations,
  );
});

it('only exempts <= 480px media queries from the story-panel horizontal field row contract', () => {
  const base = `
    @layer sections {
      .story-panel > .story-fields > label {
        flex-direction: row;
        align-items: center;
      }
      .story-panel > .story-fields > label > select {
        width: auto;
      }
  `;

  const allowedMobile = `${base}
      @media (max-width: 480px) {
        .story-panel > .story-fields > label {
          flex-direction: column;
          align-items: stretch;
        }
        .story-panel > .story-fields > label > select {
          width: 100%;
        }
      }
    }
  `;
  expect(() =>
    assertStoryPanelHorizontalFieldRowContract(
      parseCss(allowedMobile).declarations,
    ),
  ).not.toThrow();

  for (const override of [
    `@media (max-width: 750px) { .story-panel > .story-fields > label { flex-direction: column; } }`,
    `@media (max-width: 481px) { .story-panel > .story-fields > label { align-items: stretch; } }`,
    `@media (max-width: 750px) { .story-panel > .story-fields > label > select { width: 100%; } }`,
    `@media (min-width: 481px) { .story-panel > .story-fields > label > select { width: 100%; } }`,
    `@media (max-width: 480px), (pointer: coarse) { .story-panel > .story-fields > label { flex-direction: column; } }`,
  ]) {
    expect(
      () =>
        assertStoryPanelHorizontalFieldRowContract(
          parseCss(`${base}${override}}`).declarations,
        ),
      override,
    ).toThrow();
  }
});

it('centralizes three-state horizontal overflow mask-image fades in ui-overflow-fade primitive', () => {
  expect(read('src/components/ui/styles.ts')).toContain(
    "import './overflow-fade.css';",
  );

  const overflowDecls = sheet(
    'src/components/ui/overflow-fade.css',
  ).declarations.filter(
    (d) => d.at.includes('@layer primitives') && d.name === 'mask-image',
  );
  const bySelector = Object.fromEntries(
    overflowDecls.map((d) => [d.selector, d.value]),
  );

  expect(bySelector).toEqual({
    '.ui-overflow-fade[data-more-start]':
      'linear-gradient( to right, transparent, var(--text) var(--space-32) )',
    '.ui-overflow-fade[data-more-end]':
      'linear-gradient( to left, transparent, var(--text) var(--space-32) )',
    '.ui-overflow-fade[data-more-start][data-more-end]':
      'linear-gradient( to right, transparent, var(--text) var(--space-32), var(--text) calc(100% - var(--space-32)), transparent )',
  });

  for (const path of [
    'src/components/ui/tabs.css',
    'src/components/listening-stories.css',
  ]) {
    expect(
      sheet(path).declarations.filter((d) => d.name === 'mask-image'),
    ).toEqual([]);
  }

  for (const path of [
    'src/components/favorites/rankings.css',
    'src/components/explore/context/context.css',
  ]) {
    expect(
      sheet(path).declarations.filter((d) =>
        /\[data-more-(?:start|end)\]::(?:before|after)/.test(d.selector),
      ),
    ).toEqual([]);
  }
});

it('keeps archive-layout single-column full-width without reviving archive-wide', () => {
  const archiveDecls = sheet('src/components/archive/archive.css').declarations;
  const layoutCols = archiveDecls.filter(
    (d) =>
      list.comma(d.selector).includes('.archive-layout') &&
      d.name === 'grid-template-columns',
  );
  expect(layoutCols).toEqual([
    {
      selector: '.archive-layout',
      at: ['@layer sections'],
      name: 'grid-template-columns',
      value: 'minmax(0, 1fr)',
    },
  ]);

  const groupCols = archiveDecls.filter(
    (d) =>
      list.comma(d.selector).includes('.archive-group') &&
      d.name === 'grid-template-columns',
  );
  expect(groupCols).toEqual([]);

  for (const path of cssFiles) {
    expect(read(path), path).not.toMatch(/\.archive-wide\b/);
  }
});

it('gives the first export filter a full-width row up to 750px while keeping date fields paired and desktop single-row', () => {
  const archiveDecls = sheet('src/components/archive/archive.css').declarations;
  const mobileMedia = '@media (max-width: 750px)';

  const propsFor = (selector: string, mobile: boolean) =>
    Object.fromEntries(
      archiveDecls
        .filter(
          (d) =>
            d.at.includes('@layer sections') &&
            d.at.includes(mobileMedia) === mobile &&
            list.comma(d.selector).includes(selector),
        )
        .map((d) => [d.name, d.value]),
    );

  expect(propsFor('.export-filters > label:first-child', true).flex).toBe(
    '1 0 100%',
  );
  expect(propsFor('.export-filters > label', true)['min-width']).toBe('110px');
  expect(
    propsFor('.export-filters > label:last-child', true)['min-width'],
  ).toBe('110px');

  expect(
    archiveDecls.filter(
      (d) =>
        list
          .comma(d.selector)
          .includes('.export-filters > label:first-child') &&
        !d.at.includes(mobileMedia),
    ),
  ).toEqual([]);
  expect(propsFor('.export-filters > label', false).flex).toBe('1');
});

it('gives countdown controls, progress pill, and rack labels token-backed surface contrast over --orbit-stage', () => {
  const decls = sheet('src/components/favorites/favorites.css').declarations;
  const propsFor = (selector: string) =>
    Object.fromEntries(
      decls
        .filter((d) => list.comma(d.selector).includes(selector))
        .map((d) => [d.name, d.value]),
    );

  const button = propsFor('.countdown-controls .countdown-button');
  expect(button.background).toBe(
    'color-mix(in srgb, var(--orbit-ink) 78%, transparent)',
  );
  expect(button.border).toBe('1px solid var(--orbit-rule)');
  expect(button.color).toBe('var(--orbit-cream)');

  const buttonHover = propsFor('.countdown-controls .countdown-button:hover');
  expect(buttonHover.background).toBe('var(--orbit-ink)');
  expect(buttonHover['border-color']).toBe('var(--orbit-cream)');

  const buttonPressed = propsFor(
    ".countdown-controls .countdown-button[aria-pressed='true']",
  );
  expect(buttonPressed.background).toBe('var(--orbit-ink)');
  expect(buttonPressed['border-color']).toBe('var(--countdown-a)');

  const progress = propsFor('.countdown-progress');
  expect(progress.background).toBe(
    'color-mix(in srgb, var(--orbit-ink) 72%, transparent)',
  );
  expect(progress.border).toBe('1px solid var(--orbit-rule)');
  expect(progress['border-radius']).toBe('var(--radius-pill)');
  expect(progress.padding).toBe('var(--space-4) var(--space-12)');
  expect(progress.color).toBe('var(--orbit-secondary)');

  const place = propsFor('.top-countdown .kit-countdown-place');
  expect(place.color).toBe('var(--orbit-secondary)');
  expect(place['text-shadow']).toBe('0 1px 2px var(--orbit-ink)');

  const stageBackgrounds = decls
    .filter(
      (d) =>
        list.comma(d.selector).includes('.top-countdown .kit-countdown') &&
        d.name === 'background',
    )
    .map((d) => d.value);
  expect(stageBackgrounds.at(-1)).toContain(
    'color-mix(in srgb, var(--orbit-ink) 60%, transparent)',
  );
  expect(stageBackgrounds.at(-1)).toContain('var(--orbit-stage)');
});
