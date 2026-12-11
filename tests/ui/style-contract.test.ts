import { readdirSync, readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

const read = (path: string) => readFileSync(path, 'utf8');
const block = (css: string, start: RegExp) => css.match(start)?.[1] ?? '';
const motion = () =>
  readdirSync('src/components/motion')
    .filter((file) => file.endsWith('.css'))
    .map((file) => `src/components/motion/${file}`);
const OWNED = () => [
  ...motion(),
  'src/components/moments/moments.css',
  'src/components/moments/milestone-widgets.css',
  'src/components/moments/time-machine.css',
  'src/components/moments/unlock.css',
  'src/components/home/home.css',
  'src/components/home/deck.css',
  'src/components/details/details.css',
  'src/components/home/home-names.css',
  'src/components/home/month-card.css',
  'src/components/explore/discography/discography.css',
  'src/components/explore/compare.css',
  'src/components/explore/crate.css',
  'src/components/explore/sessions.css',
  'src/dev/kit-gallery/kit-gallery.css',
  'src/components/favorites/spoken.css',
  'src/components/favorites/favorites.css',
  'src/components/weekly-favorites.css',
  'src/components/on-repeat.css',
  'src/components/archive/import-tape.css',
  'src/components/archive/import-summary.css',
  'src/components/explore/coverage-tape.css',
];

/** Each rule inside `@media (prefers-reduced-motion: reduce)` blocks. */
const reducedMotionRules = (css: string) => {
  const rules: { selectors: string[]; body: string }[] = [];
  const opener = '@media (prefers-reduced-motion: reduce) {';
  for (let at = css.indexOf(opener); at >= 0; at = css.indexOf(opener, at)) {
    let depth = 1;
    let end = at + opener.length;
    while (depth > 0) {
      if (css[end] === '{') depth++;
      if (css[end] === '}') depth--;
      end++;
    }
    const inner = css.slice(at + opener.length, end - 1);
    for (const m of inner.matchAll(/([^{}]+)\{([^{}]*)\}/g))
      rules.push({
        selectors: m[1].split(',').map((s) => s.trim().replace(/\s+/g, ' ')),
        body: m[2].replace(/\s+/g, ' ').trim(),
      });
    at = end;
  }
  return rules;
};

it.each(motion())(
  '%s mirrors every reduced-motion guard under :root[data-reduce-motion]',
  (path) => {
    const css = read(path).replace(/\/\*[\s\S]*?\*\//g, '');
    const top = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => ({
      selectors: m[1].split(',').map((s) => s.trim().replace(/\s+/g, ' ')),
      body: m[2].replace(/\s+/g, ' ').trim(),
    }));
    for (const guard of reducedMotionRules(css))
      for (const selector of guard.selectors)
        expect(
          top.some(
            (rule) =>
              rule.body === guard.body &&
              rule.selectors.includes(`:root[data-reduce-motion] ${selector}`),
          ),
          `${selector} { ${guard.body} }`,
        ).toBe(true);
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

/** Splits a declaration's value at its top-level commas. */
const layers = (value: string) => {
  const out = [''];
  let depth = 0;
  for (const ch of value) {
    if (ch === '(') depth++;
    if (ch === ')') depth--;
    if (ch === ',' && depth === 0) out.push('');
    else out[out.length - 1] += ch;
  }
  return out.map((part) => part.trim());
};

it.each(motion())(
  '%s: every loop reads its play state from --kit-loop',
  (path) => {
    const css = read(path).replace(/\/\*[\s\S]*?\*\//g, '');
    for (const rule of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
      const body = rule[2].replace(/\s+/g, ' ');
      const animation = body.match(/(?:^|;)\s*animation:([^;]+);/)?.[1];
      if (!animation?.includes('infinite')) continue;
      const selector = rule[1].trim().replace(/\s+/g, ' ');
      // A loop, an infinite animation, pauses under [data-paused]; the
      // entrances declared with it don't.
      const want = layers(animation).map((layer) =>
        / infinite\b/.test(layer) ? 'var(--kit-loop, running)' : 'running',
      );
      const state = body.match(/animation-play-state:([^;]+);/)?.[1];
      expect(state && layers(state), selector).toEqual(want);
    }
  },
);

/** Every rule body for exactly `selector`, comments dropped, spaces collapsed. */
const rules = (css: string, selector: string) =>
  [...css.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]+)\{([^{}]*)\}/g)]
    .filter((m) => m[1].trim().replace(/\s+/g, ' ') === selector)
    .map((m) => m[2].replace(/\s+/g, ' ').trim());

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
  // The poster pass's alias names are gone with their last use.
  expect(css).not.toMatch(/--poster-radius-/);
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

it.each(motion().filter((path) => !path.endsWith('/motion.css')))(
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

it.each(OWNED())(
  '%s: no colour literal, no tile-sized literal radius, no text under 13px',
  (path) => {
    const css = read(path);
    expect(css.match(/#[0-9a-fA-F]{3,8}\b/g) ?? []).toEqual([]);
    expect(css.match(/(?<![\w-])(?:rgba?|hsla?)\(/g) ?? []).toEqual([]);
    const radii = [...css.matchAll(/border-radius:\s*([^;]+);/g)]
      .flatMap((m) => m[1].trim().split(/\s+/))
      .filter((v) => /^\d+(\.\d+)?px$/.test(v) && parseFloat(v) >= 8);
    expect(radii).toEqual([]);
    const sizes = [...css.matchAll(/font-size:\s*(\d+(?:\.\d+)?)px/g)].map(
      (m) => Number(m[1]),
    );
    expect(sizes.filter((n) => n < 13)).toEqual([]);
    // A clamp() floor is text at its smallest.
    const floors = [
      ...css.matchAll(/font-size:\s*clamp\(\s*(\d+(?:\.\d+)?)px/g),
    ].map((m) => Number(m[1]));
    expect(floors.filter((n) => n < 13)).toEqual([]);
  },
);

const cssFiles = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = `${dir}/${entry.name}`;
    if (entry.isDirectory()) return cssFiles(path);
    return entry.name.endsWith('.css') ? [path] : [];
  });

// Selectors allowed to stay under 13px: decorative, aria-hidden text that
// scales with its container (ruling R4), or font-size on non-text. Format:
// "path :: selector". None are needed today (the aria-hidden initials use
// container-query units, which are not px and so are never flagged).
const SMALL_TEXT_ALLOWED: string[] = [];

it('no CSS file under src declares a text font-size under 13px', () => {
  const offenders: string[] = [];
  for (const path of cssFiles('src')) {
    const css = read(path).replace(/\/\*[\s\S]*?\*\//g, '');
    for (const rule of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
      const selector = rule[1].trim().replace(/\s+/g, ' ');
      for (const decl of rule[2].matchAll(
        /font-size:\s*(\d+(?:\.\d+)?)(px|rem|em)/g,
      )) {
        const px = Number(decl[1]) * (decl[2] === 'px' ? 1 : 16);
        if (decl[2] !== 'em' && px < 13) {
          if (!SMALL_TEXT_ALLOWED.includes(`${path} :: ${selector}`))
            offenders.push(`${path} :: ${selector} :: ${decl[0]}`);
        }
      }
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
    ...cssFiles('src/components/ui'),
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
  const missing = cssFiles('src')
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

/** The text of a stylesheet with comments and top-level blocks of `names` removed. */
const withoutTopLevel = (css: string, names: string[]) => {
  let out = '';
  let depth = 0;
  const text = css.replace(/\/\*[\s\S]*?\*\//g, '');
  for (let at = 0; at < text.length; at++) {
    if (depth === 0) {
      const rule = names.find((name) => text.startsWith(name, at));
      if (rule) {
        let end = text.indexOf('{', at) + 1;
        for (let open = 1; open > 0; end++) {
          if (text[end] === '{') open++;
          if (text[end] === '}') open--;
        }
        at = end - 1;
        continue;
      }
    }
    if (text[at] === '{') depth++;
    if (text[at] === '}') depth--;
    out += text[at];
  }
  return out.trim();
};

/** Each rule of a stylesheet as its selectors and its declarations' names. */
const ruleNames = (css: string) =>
  [...css.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]+)\{([^{}]*)\}/g)]
    .map((m) => ({
      selectors: m[1].split(',').map((s) => s.trim().replace(/\s+/g, ' ')),
      names: [...m[2].matchAll(/(?:^|;)\s*([\w-]+)\s*:/g)].map((d) => d[1]),
    }))
    .filter((rule) => !rule.selectors[0].startsWith('@'));

it('defines every token once per theme, in the token source', () => {
  const tokens = ruleNames(read('src/styles/tokens.css'));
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
  const offenders = cssFiles('src')
    .filter((path) => path !== 'src/styles/tokens.css')
    .flatMap((path) =>
      ruleNames(read(path))
        .filter((rule) => rule.selectors.some((s) => root.test(s)))
        .flatMap((rule) =>
          rule.names
            .filter((name) => name.startsWith('--'))
            .map((name) => `${path} :: ${name}`),
        ),
    );
  expect(offenders).toEqual([]);
});

it.each(cssFiles('src').filter((path) => path !== 'src/styles/layers.css'))(
  '%s keeps every rule inside one named cascade layer',
  (path) => {
    // Font faces and registered properties are not cascaded; they stay outside.
    const css = withoutTopLevel(read(path), ['@font-face', '@property']);
    const layer = css.match(/^@layer ([a-z]+) \{/)?.[1];
    expect(LAYERS, `${path} opens with a known layer`).toContain(layer);
    // One block: the brace that opens the layer closes at the very end.
    let depth = 0;
    let closedAt = -1;
    for (let at = css.indexOf('{'); at < css.length; at++) {
      if (css[at] === '{') depth++;
      if (css[at] === '}' && --depth === 0) {
        closedAt = at;
        break;
      }
    }
    expect(closedAt, `${path} has rules outside its layer`).toBe(
      css.length - 1,
    );
  },
);

// The scale gate (specs/2026-11-20-unified-theme-navigation, criteria 2 to 4
// and 7). A stylesheet joins MIGRATED when its page has moved off the legacy
// layer; from then on it may only use the shared scales.
const UI = cssFiles('src/components/ui');
// Favorites' own classes, and the shared ones its sheets place. The legacy
// shared names (panel, segmented, artwork and the like) go when the shared
// classes move to the primitives.
const FAVORITES = [
  'favorites',
  'top-',
  'muted',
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
  'panel',
  'section-heading',
  'segmented',
  'selected',
  'artwork',
  'name-button',
  'empty',
  'rank',
  'eyebrow',
  'explore-',
  'analytics-',
  'frame',
  'primary',
  'chart',
  'notice',
  'subtext',
  'search',
  'table-scroll',
  'catalog-',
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
  'panel',
  'eyebrow',
  'frame',
  'artwork',
  'name-button',
  'table-scroll',
  'skeleton-plot',
  'ui-',
];
// The older shared class names, still in most pages' markup. Each lives in
// the primitive's sheet for the same thing, in the same layer, so a page
// meets one definition whichever name its markup uses.
const SHARED_NAMES: Record<string, string[]> = {
  'artwork.css': ['artwork', 'spotify-link'],
  'button.css': [
    'button',
    'primary',
    'name-button',
    'segmented',
    'selected',
    'actions',
  ],
  'chip.css': ['badge'],
  'field.css': ['search'],
  'kicker.css': ['eyebrow', 'explore-kicker', 'explore-card-label'],
  'panel.css': ['panel', 'section-heading', 'explore-', 'eyebrow', 'badge'],
  'state.css': ['muted', 'notice', 'error', 'results', 'empty'],
  'table.css': [
    'table-scroll',
    'subtext',
    'rank',
    'catalog-cell',
    'pagination',
  ],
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
      'name-button',
      'artist-',
      'week-',
      'weekly-poster',
      'primary',
      'analytics-',
      'ui-',
    ],
  })),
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
      'name-button',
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
      'explore-card-label',
      'explore-panel',
      'level-',
      'recorded',
      'kit-',
      'panel',
      'eyebrow',
      'muted',
      'actions',
      'error',
      'button',
      'ui-',
    ],
  })),
  ...readdirSync('src/components/motion')
    .filter((file) => file.endsWith('.css'))
    .map((file) => ({
      path: `src/components/motion/${file}`,
      layer: 'kit',
      // motion.css also holds the story controls every stage shares.
      prefixes: [
        'kit-',
        'has-',
        'story-controls',
        'story-announcement',
        'motion-preference',
        'tier-',
      ],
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
      'dialog-close',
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
    prefixes: [
      'query-',
      'analytics-',
      'skeleton-',
      'main',
      'explore-layout',
      'ui-',
    ],
  },
];
// `path :: selector :: declaration`, each with its reason. Display sizes wait
// for the owner's display scale (P7); kit object geometry is drawn in
// proportion to its container (P8).
const SCALE_EXCEPTIONS: string[] = [
  // P7: a display size keeps its value until the owner settles a display scale.
  'src/sign-in.css :: .login-title :: font-size: clamp(34px, 6vw, 58px)',
  'src/components/moments/milestone-widgets.css :: .ms-widget-count .kit-odo, .ms-clock :: font-size: clamp(30px, 22cqi, 64px)',
  'src/components/moments/milestone-widgets.css :: .ms-cal-day :: font-size: 64px',
  'src/components/moments/milestone-widgets.css :: .ms-cal-day :: font-size: 48px',
  'src/components/moments/milestone-widgets.css :: .ms-goal-left .kit-odo :: font-size: clamp(56px, 18cqi, 92px)',
  'src/components/moments/time-machine.css :: .on-this-day .moments-panel-head h2 :: font-size: clamp(34px, 4vw, 44px)',
  "src/components/favorites/favorites.css :: .countdown-name[data-size='xl'] :: font-size: clamp(52px, 7vw, 100px)",
  "src/components/favorites/favorites.css :: .countdown-name[data-size='l'] :: font-size: clamp(42px, 5.4vw, 76px)",
  "src/components/favorites/favorites.css :: .countdown-name[data-size='m'] :: font-size: clamp(32px, 4.2vw, 56px)",
  "src/components/favorites/favorites.css :: .countdown-name[data-size='s'] :: font-size: clamp(26px, 3vw, 40px)",
  'src/components/favorites/favorites.css :: .countdown-chart-head h2 :: font-size: 40px',
  'src/components/favorites/favorites.css :: .countdown-row-rank :: font-size: 52px',
  'src/components/favorites/favorites.css :: .countdown-row-rank :: font-size: 40px',
  'src/components/favorites/spoken.css :: .spoken-summary article > strong :: font-size: clamp(24px, 3vw, 34px)',
  'src/components/on-repeat.css :: .on-repeat-page .section-heading h2 :: font-size: clamp(32px, 4vw, 52px)',
  'src/components/weekly-favorites.css :: .weeks-head h2 :: font-size: 40px',
  'src/components/weekly-favorites.css :: .weeks-board .kit-flap :: font-size: 48px',
  'src/components/home/home.css :: .home-section-head :is(h2, h3) :: font-size: clamp(32px, 4vw, 52px)',
  'src/components/home/deck.css :: .home-deck-name :: font-size: clamp(44px, 6.6vw, 100px)',
  'src/components/home/deck.css :: .home-deck-name[data-long] :: font-size: clamp(38px, 4.8vw, 72px)',
  'src/components/home/deck.css :: .home-deck-unknown :: font-size: clamp(28px, 3.4vw, 44px)',
  'src/components/home/deck.css :: .home-deck-share dd :: font-size: clamp(56px, 6vw, 88px)',
  'src/components/home/deck.css :: .home-clock-figure, .home-clock-gap :: font-size: clamp(30px, 3.4vw, 46px)',
  'src/components/home/record-wall.css :: .home-wall-head h3 :: font-size: clamp(44px, 5.4cqi, 76px)',
  'src/components/explore.css :: .explore-journey-hero h3 :: font-size: clamp(24px, 3vw, 38px)',
  'src/components/explore/compare.css :: .duo-head h2 :: font-size: clamp(40px, 5.6vw, 72px)',
  'src/components/explore/compare.css :: .duo-readout > strong :: font-size: clamp(34px, 4vw, 52px)',
  'src/components/explore/compare.css :: .duo-head h2 :: font-size: 40px',
  'src/components/explore/crate.css :: .crate-head h2 :: font-size: clamp(40px, 5.6vw, 72px)',
  'src/components/explore/crate.css :: .crate-liner h3 :: font-size: clamp(28px, 3.2vw, 40px)',
  'src/components/explore/crate.css :: .crate-head h2 :: font-size: 40px',
  'src/components/explore/discography/discography.css :: .disco-head h2 :: font-size: clamp(44px, 6.6vw, 84px)',
  'src/components/explore/discography/discography.css :: .disco-readout-big :: font-size: clamp(34px, 5vw, 58px)',
  'src/components/explore/discography/discography.css :: .disco-cover-name :: font-size: max(13px, var(--fs, 12cqi))',
  'src/components/explore/discography/discography.css :: .disco-cover-meta :: font-size: max(13px, 4.6cqi)',
  'src/components/explore/discography/discography.css :: .disco-cover-stamp :: font-size: max(13px, 6cqi)',
  'src/components/explore/discography/discography.css :: .disco-liner h3 :: font-size: clamp(30px, 3.6vw, 44px)',
  'src/components/explore/discography/discography.css :: .disco-head h2 :: font-size: 46px',
  'src/components/explore/habits.css :: .rhythm-highlight > strong :: font-size: 58px',
  'src/components/explore/habits.css :: .rhythm-highlight > strong :: font-size: 50px',
  'src/components/explore/sessions.css :: .session-summary article > strong :: font-size: clamp(26px, 3vw, 36px)',
  'src/components/explore/sessions.css :: .explore-sessions .session-hour-highlight > strong :: font-size: 38px',
  'src/components/explore/sessions.css :: .explore-sessions .explore-panel-heading h2 :: font-size: clamp(40px, 5.6vw, 72px)',
  'src/components/listening-stories.css :: .story-premiere-heading h2 :: font-size: clamp(32px, 4.6vw, 54px)',
  'src/components/listening-stories.css :: .story-premiere-date strong :: font-size: clamp(16px, 2vw, 23px)',
  'src/components/listening-stories.css :: .month-spotlight > strong :: font-size: clamp(20px, 2.5vw, 29px)',
  'src/components/listening-stories.css :: .story-premiere-heading h2 :: font-size: 38px',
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
  'src/sign-in.css :: .login :: margin: 6vh auto',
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
  'src/components/motion/motion.css :: .story-controls :: gap: 0.6rem',
  'src/components/motion/motion.css :: .story-controls :: margin: 1rem 0',
  'src/components/motion/motion.css :: .story-controls label :: gap: 0.3rem',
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
  'src/components/motion/shelf.css :: .kit-shelf-name :: font-size: max( 13px, min( calc(var(--u) * var(--units) * 0.6), calc(var(--room) / (var(--len, 10) * 0.6)), 28px ) )',
  'src/components/motion/shelf.css :: .kit-shelf-spine[data-short] .kit-shelf-name :: --room: 64px',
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

/** Every declaration of a stylesheet with the selector and at-rules around it. */
const declarations = (css: string) => {
  const text = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const out: { selector: string; at: string[]; name: string; value: string }[] =
    [];
  const stack: string[] = [];
  let chunk = '';
  const flush = () => {
    for (const part of chunk.split(';')) {
      const colon = part.indexOf(':');
      if (colon < 0) continue;
      const name = part.slice(0, colon).trim();
      if (!/^-{0,2}[a-z][\w-]*$/i.test(name)) continue;
      out.push({
        selector: [...stack].reverse().find((s) => !s.startsWith('@')) ?? '',
        at: stack.filter((s) => s.startsWith('@')),
        name,
        value: part
          .slice(colon + 1)
          .trim()
          .replace(/\s+/g, ' '),
      });
    }
    chunk = '';
  };
  for (const ch of text) {
    if (ch === '{') {
      const prelude = chunk.split(';').pop()!.trim().replace(/\s+/g, ' ');
      chunk = chunk.slice(0, chunk.lastIndexOf(';') + 1);
      flush();
      stack.push(prelude);
    } else if (ch === '}') {
      flush();
      stack.pop();
    } else chunk += ch;
  }
  return out;
};

// Page and shell sheets sit above the primitives and the kit, so a rule such
// as `.page button` would beat them whatever its specificity. There a control
// is styled through a primitive or its own class, and a bare span or div is
// reached only as a direct child, so it cannot reach into a part.
const PLACES = ['shell', 'sections'];
// `button.own-class` is the section's own control; a bare `button` is not.
const CONTROLS =
  /^(button|a|input|select|textarea|label|summary|dialog|table|th|td)(?![\w.#-])/;
const REACHES_IN = /[\w\])] (span|div|\*)(?![\w-])[^ >+~]*$/;
/** A selector list split at its top-level commas. */
const selectorsOf = (list: string) => {
  const out = [''];
  let depth = 0;
  for (const ch of list) {
    if (ch === '(' || ch === '[') depth++;
    if (ch === ')' || ch === ']') depth--;
    if (ch === ',' && depth === 0) out.push('');
    else out[out.length - 1] += ch;
  }
  return out.map((selector) => selector.trim()).filter(Boolean);
};
/**
 * The selectors of a list that style a bare control by descent. `.own > button`
 * passes: a direct child is markup the sheet's own element wrote.
 */
const bareControls = (list: string) =>
  selectorsOf(list).filter((selector) => {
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
    for (const { selector, at, name, value } of declarations(css)) {
      const where = `${path} :: ${selector} :: ${name}: ${value}`;
      if (value.includes('!important') && !IMPORTANT.includes(where))
        offenders.push(`new !important: ${where}`);
      // An id that something else hangs under is a specificity bump.
      if (/#[a-zA-Z][\w-]*[^,]*[\s>+~]/.test(selector))
        offenders.push(`id as an ancestor: ${where}`);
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
        declarations(css).flatMap(({ selector }) =>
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
  /^(ui-|kit-|is-|has-|tier-|analytics-|query-|skeleton-|level-|artwork|search|frame|(panel|section-heading|eyebrow|badge|name-button|spotify-link|button|primary|segmented|selected|actions|muted|notice|error|results|empty|table-scroll|subtext|rank|catalog-cell|pagination|explore-layout|explore-panel|explore-panel-heading|explore-heading-action|explore-kicker|explore-card-label|explore-summary|explore-empty|explore-context-track|motion-preference|story-controls|story-announcement|main|secondary|rise|fall|recorded)$)/;
// Two sheets own a name that is "beside" for everyone else.
const OWNS: Record<string, RegExp> = {
  'src/components/home/frame.css': /^frame/,
  'src/dev/kit-gallery/kit-gallery.css': /^kit-gallery/,
};

it.each(MIGRATED.filter(({ layer }) => layer === 'sections'))(
  '$path: every rule names a class of its own',
  ({ path }) => {
    const mine = (name: string) => OWNS[path]?.test(name) || !BESIDE.test(name);
    const offenders = declarations(read(path))
      .filter(({ at }) => !at.some((rule) => rule.startsWith('@keyframes')))
      .flatMap(({ selector }) => selectorsOf(selector))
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
  const sheets = cssFiles('src').filter(
    (path) => !path.startsWith('src/video/'),
  );
  const code = [
    ...tsxFiles('src/components'),
    ...tsxFiles('src/dev'),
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
  const missing = [...sheets, ...code].flatMap((path) =>
    [...text(path).matchAll(/var\(\s*(--[\w-]+)\s*\)/g)]
      .filter((m) => !defined.has(m[1]))
      .map((m) => `${path}: ${m[1]}`),
  );
  expect([...new Set(missing)]).toEqual([]);
});

it('puts every stylesheet through the gate', () => {
  const gated = new Set(MIGRATED.map(({ path }) => path));
  // The order statement and the token source hold no rules to check.
  const outside = ['src/styles/layers.css', 'src/styles/tokens.css'];
  expect(
    cssFiles('src').filter(
      (path) =>
        !path.startsWith('src/video/') &&
        !outside.includes(path) &&
        !gated.has(path),
    ),
  ).toEqual([]);
  // Nothing on the pinned list of !important declarations has gone stale.
  const live = MIGRATED.flatMap(({ path }) =>
    declarations(read(path))
      .filter(({ value }) => value.includes('!important'))
      .map(
        ({ selector, name, value }) =>
          `${path} :: ${selector} :: ${name}: ${value}`,
      ),
  );
  expect(IMPORTANT.filter((entry) => !live.includes(entry))).toEqual([]);
});

it('keeps the 13px floor in the type scale', () => {
  const css = read('src/styles/tokens.css');
  const sizes = [
    ...css.matchAll(/--fs-[\w-]+:\s*(?:clamp\()?([\d.]+)rem/g),
  ].map((m) => Number(m[1]) * 16);
  expect(sizes.length).toBeGreaterThan(5);
  expect(Math.min(...sizes)).toBe(13);
});

const tsxFiles = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = `${dir}/${entry.name}`;
    if (entry.isDirectory()) return tsxFiles(path);
    return entry.name.endsWith('.tsx') ? [path] : [];
  });

// Style and chart-tick objects (`fontSize: 12`) are drawn in CSS pixels.
// Export cards' SVG attributes (`fontSize="12"`) are viewBox units of an
// image scaled to fit, so they are not counted here.
it('no component styles text under 13px, chart ticks included', () => {
  const offenders = tsxFiles('src/components').flatMap((path) =>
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
