import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

// A bounded adapter for Product Reference v1, not a second token vocabulary.
// Existing Web aliases stay compatible until their consumers migrate.
const tokensUrl = new URL('../../design/tokens.json', import.meta.url);
const outputUrl = new URL('../src/design/product-roles.css', import.meta.url);
const tokens = JSON.parse(readFileSync(tokensUrl, 'utf8'));

function value(path, visited = new Set()) {
  if (visited.has(path)) throw new Error(`Circular token alias: ${path}`);
  const node = path.split('.').reduce((current, key) => current?.[key], tokens);
  if (!node || !Object.hasOwn(node, '$value')) {
    throw new Error(`Missing token value: ${path}`);
  }
  const raw = node.$value;
  if (typeof raw === 'string' && /^\{[^}]+\}$/.test(raw)) {
    return value(raw.slice(1, -1), new Set([...visited, path]));
  }
  return raw;
}

function px(path) {
  const raw = value(path);
  if (typeof raw !== 'string' || !/^\d+(\.\d+)?px$/.test(raw)) {
    throw new Error(`Expected a pixel dimension: ${path}`);
  }
  return Number.parseFloat(raw);
}

function rem(path) {
  return `${px(path) / 16}rem`;
}

function family(path) {
  return value(path)
    .map((name) =>
      /^(serif|sans-serif|system-ui)$/.test(name) ? name : `"${name}"`,
    )
    .join(', ');
}

const declarations = [];
// A value list too long for one line wraps between its comma-separated
// parts, filling each line up to 80 columns, as the repository formatter does.
function wrapValue(entry) {
  const lines = [];
  for (const part of entry.split(', ')) {
    const last = lines.length - 1;
    if (last >= 0 && `    ${lines[last]} ${part},`.length <= 80) {
      lines[last] += ` ${part},`;
    } else {
      lines.push(`${part},`);
    }
  }
  return lines
    .map((line) => `    ${line}`)
    .join('\n')
    .replace(/,$/, ';');
}
function declare(name, entry) {
  const declaration = `  --${name}: ${entry};`;
  if (declaration.length <= 80) {
    declarations.push(declaration);
  } else if (`    ${entry};`.length <= 80) {
    declarations.push(`  --${name}:\n    ${entry};`);
  } else {
    declarations.push(`  --${name}:\n${wrapValue(entry)}`);
  }
}

function typography(name, source, familyName = 'ui', weight) {
  const type = value(`typography.${source}`);
  const size = Number.parseFloat(type.fontSize) / 16;
  declare(
    `font-${name}`,
    `${weight ?? type.fontWeight} ${size}rem / ${type.lineHeight} ${family(`font.family.${familyName}`)}`,
  );
  declare(`tracking-${name}`, type.letterSpacing);
}

typography('media-caption', 'mediaCaption');
typography('story-summary', 'storySummary', 'display');
typography('story-total', 'storyTotal', 'display');
typography('story-category', 'storyCategory');
for (const [name, role] of [
  ['subpage-description-gap', 'subpageDescriptionGap'],
  ['subpage-control-gap', 'subpageControlGap'],
  ['subpage-content-gap', 'subpageContentGap'],
  ['subpage-section-gap', 'subpageSectionGap'],
  ['media-mosaic-gap', 'mediaMosaicGap'],
  ['story-summary-inset', 'storySummaryInset'],
  ['story-category-gap', 'storyCategoryGap'],
  ['story-bar-gap', 'storyBarGap'],
  ['story-lifeline-dot', 'storyLifelineDot'],
  ['story-lifeline-step', 'storyLifelineStep'],
  ['story-lifeline-band', 'storyLifelineBand'],
  ['story-lifeline-preview-media', 'storyLifelinePreviewMedia'],
  ['story-lifeline-row-media', 'storyLifelineRowMedia'],
])
  declare(`space-${name}`, rem(`spacing.${role}`));
declare('opacity-story-chip-fill', `${value('storyChip.fillOpacity') * 100}%`);
declare(
  'opacity-story-chip-fill-active',
  `${value('storyChip.activeFillOpacity') * 100}%`,
);
const storyColors = [
  ['memory', 'storyMemory'],
  ['heart-moment', 'storyHeartMoment'],
  ['milestone', 'storyMilestone'],
  ['surface', 'storySurface'],
  // Discover Fotostory: note slides and stamp keepsakes sit on paper.
  ['paper', 'storyPaper'],
  ['paper-line', 'storyPaperLine'],
];
function storyColorDeclarations(scheme, indent = '  ') {
  return storyColors
    .map(
      ([name, role]) =>
        `${indent}--color-story-${name}: ${value(`color.scheme.${scheme}.${role}`).toLowerCase()};`,
    )
    .join('\n');
}
for (const [name, role] of storyColors) {
  declare(
    `color-story-${name}`,
    value(`color.scheme.light.${role}`).toLowerCase(),
  );
}
typography('page-heading', 'heading1', 'display');
typography(
  'personal-heading',
  'heading2',
  'display',
  value('font.weight.semibold'),
);
typography('subpage-title', 'heading2', 'display', value('font.weight.bold'));
// One line of the title, for controls that share its row (PageHeader.css).
const subpageTitle = value('typography.heading2');
declare(
  'line-subpage-title',
  `calc(${Number.parseFloat(subpageTitle.fontSize) / 16}rem * ${subpageTitle.lineHeight})`,
);
typography('content-heading', 'heading3', 'display');
typography('utility-heading', 'heading2', 'ui', value('font.weight.semibold'));
typography('memory-detail-heading', 'memoryDetailHeading');
typography('section-heading', 'heading3');
typography('reading-body', 'body');
typography('composer-title', 'composerTitle', 'display');
typography('composer-lead', 'composerLead', 'display');
typography('composer-prose', 'composerProse');
typography('composer-context', 'composerContext');
for (const [name, source] of Object.entries({
  'composer-detail-media-height': 'detailMediaHeight',
  'composer-media-height': 'mediaHeight',
  'composer-media-compact-height': 'mediaCompactHeight',
  'composer-thumbnail-size': 'thumbnailSize',
  'composer-intake-height': 'intakeHeight',
}))
  declare(name, rem(`composer.${source}`));
typography('supporting-copy', 'bodySmall');
typography('navigation-label', 'meta', 'ui', value('font.weight.semibold'));
typography('action-label', 'body', 'ui', value('font.weight.semibold'));
typography(
  'add-action-label',
  'bodySmall',
  'ui',
  value('font.weight.semibold'),
);

for (const role of [
  'surface',
  'surfaceHover',
  'edge',
  'foreground',
  'backdropBlur',
]) {
  const name = role.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`);
  declare(`media-overlay-${name}`, value(`mediaOverlay.${role}`).toLowerCase());
}

for (const mark of ['white', 'black', 'rose', 'blue', 'yellow'])
  declare(`photo-mark-${mark}`, value(`photoMark.${mark}`).toLowerCase());

// The page behind the Album diary, one role set per scheme.
const diaryRoles = Object.keys(tokens.diaryPage.light);
function diaryPageName(role) {
  return `diary-${role.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`)}`;
}
function diaryPageDeclarations(indent = '  ') {
  return diaryRoles
    .map(
      (role) =>
        `${indent}--${diaryPageName(role)}: ${value(`diaryPage.dark.${role}`).toLowerCase()};`,
    )
    .join('\n');
}
for (const role of diaryRoles)
  declare(diaryPageName(role), value(`diaryPage.light.${role}`).toLowerCase());

declare(
  'navigation-surface-opacity',
  `${value('navigationGlass.surfaceOpacity') * 100}%`,
);
declare('navigation-backdrop-blur', value('navigationGlass.backdropBlur'));
// CSS function lists wrap between functions, matching the repository formatter.
const mapFilterLines = ['  --map-dark-tile-filter:'];
for (const part of value('mapAppearance.darkTileFilter').split(' ')) {
  const last = mapFilterLines.length - 1;
  if (`${mapFilterLines[last]} ${part};`.length > 80) {
    mapFilterLines.push(`    ${part}`);
  } else mapFilterLines[last] += ` ${part}`;
}
declarations.push(`${mapFilterLines.join('\n')};`);
declare('map-paper-tile-filter', value('mapAppearance.paperTileFilter'));

declare('sensitive-media-blur', value('mediaPrivacy.concealmentBlur'));
declare('radius-media', rem('radius.large'));
declare('radius-content', rem('radius.card'));
declare('radius-sheet-top', rem('radius.sheet'));
declare('radius-floating-create', value('radius.large'));
declare('border-surface-width', value('border.surfaceFrame'));
declare('border-control-width', value('border.controlFrame'));
declare('border-authored-width', value('border.authoredFrame'));
declare('border-divider-width', value('border.hairline'));
declare('composer-max', value('layout.composerMax'));
declare('touch-target-web', value('size.touchTarget.webMinimum'));
declare('touch-target-comfortable', value('size.control.comfortable'));
declare(
  'touch-target-floating-create',
  value('size.touchTarget.floatingCreate'),
);
declare('icon-size-standard', value('size.icon.standard'));
declare('icon-size-large', value('size.icon.large'));
declare('add-action-icon', value('size.icon.medium'));
declare('media-action-icon', value('size.icon.medium'));
declare('media-action-inset', value('spacing.2'));
declare('space-content-group', rem('spacing.3'));
declare('space-section', rem('spacing.8'));
declare('page-gutter-narrow', value('layout.mobileGutterNarrow'));
declare('page-gutter-comfortable', value('layout.mobileGutter'));
declare('page-gutter', 'var(--page-gutter-narrow)');
declare('duration-feedback', value('motion.duration.fast'));
declare('control-pressed-scale', value('motion.feedback.pressedScale'));
declare(
  'control-pressed-scale-emphasis',
  value('motion.feedback.emphasizedPressedScale'),
);
declare(
  'control-pressed-brightness',
  value('motion.feedback.pressedBrightness'),
);
declare('feedback-success-scale', value('motion.feedback.successScale'));
declare(
  'feedback-success-scale-card',
  value('motion.feedback.successScaleCard'),
);
declare('duration-transition', value('motion.duration.standard'));
declare('duration-context', value('motion.duration.emphasized'));
declare('duration-map-camera', value('motion.duration.mapCamera'));
declare('duration-map-stack', value('motion.duration.mapStack'));
declare('duration-controls-return', value('motion.duration.controlsReturn'));
declare('duration-sequence-beat', value('motion.duration.sequenceBeat'));
// Motion Contract 4.1, Enter module: the one entrance of a page module.
declare('duration-module-enter', value('motion.duration.moduleEnter'));
declare('motion-module-rise', value('motion.module.rise'));
declare('duration-send-flight', value('motion.duration.sendFlight'));
declare('duration-card-arrival', value('motion.duration.cardArrival'));
declare(
  'duration-card-arrival-sweep',
  value('motion.duration.cardArrivalSweep'),
);
declare('duration-gesture-moment', value('motion.duration.gestureMoment'));
// Motion Contract 5.3: Enter stagger steps and their cap (#2073).
declare('duration-stagger-item', value('motion.stagger.item'));
declare('duration-stagger-module', value('motion.stagger.module'));
declare('motion-stagger-max-items', value('motion.stagger.maxItems'));
declare('duration-gesture-sequence', value('motion.duration.gestureSequence'));
declare('duration-garden-flight', value('motion.duration.gardenFlight'));
declare('duration-connection-draw', value('motion.duration.connectionDraw'));
declare('duration-handwriting', value('motion.duration.handwriting'));
declare('duration-marker-sweep', value('motion.duration.markerSweep'));
declare('duration-connection-beat', value('motion.duration.connectionBeat'));
declare(
  'duration-connection-travel',
  value('motion.duration.connectionTravel'),
);
declare(
  'duration-connection-travel-far',
  value('motion.duration.connectionTravelFar'),
);
// Momente > Erinnerungen Fotostory: dwell per slide and slow photo zoom.
declare('duration-story-slide', value('motion.duration.storySlide'));
// The "Wisst ihr noch?" lead slide dwells longer so its photo can develop.
declare('duration-story-lead-slide', value('motion.duration.storyLeadSlide'));
declare('duration-story-develop', value('motion.duration.storyDevelop'));
declare('duration-story-ken-burns', value('motion.duration.storyKenBurns'));
// Loading domain: one turn of a pending-status spinner (pull to refresh).
declare('duration-loading-cycle', value('motion.duration.loadingCycle'));
declare(
  'duration-loading-show-delay',
  value('motion.duration.loadingShowDelay'),
);
// Motion Contract M1 (#2548): named roles instead of a factor on another role.
declare('duration-reveal', value('motion.duration.reveal'));
declare('duration-reveal-unfold', value('motion.duration.revealUnfold'));
declare('duration-wir-content-rise', value('motion.duration.wirContentRise'));
declare('duration-value-arrive', value('motion.duration.valueArrive'));
declare('duration-card-arrival-wait', value('motion.duration.cardArrivalWait'));
declare('duration-garden-glow', value('motion.duration.gardenGlow'));
declare('duration-garden-pop-in', value('motion.duration.gardenPopIn'));
declare('duration-remote-game-pulse', value('motion.duration.remoteGamePulse'));
declare(
  'duration-memory-stack-develop',
  value('motion.duration.memoryStackDevelop'),
);
declare('duration-loading-sweep', value('motion.duration.loadingSweep'));
declare('duration-loading-pulse', value('motion.duration.loadingPulse'));
declare('duration-flight-landing', value('motion.duration.flightLanding'));
declare(
  'duration-flight-landing-double',
  value('motion.duration.flightLandingDouble'),
);
declare('duration-flight-tail', value('motion.duration.flightTail'));
declare('duration-value-settle', value('motion.duration.valueSettle'));
declare('duration-trail-draw-max', value('motion.duration.trailDrawMax'));
// Ambient idle motion (ring breath, hanging sway) settles after this many
// cycles instead of looping forever, so an idle page stops rendering frames.
declare('motion-ambient-repeat', value('motion.repeat.ambient'));
// A decorative scene (the Wir garden) plays its ambient motion only while on
// screen and only this long in total, then rests in place (#2063).
declare('duration-ambient-rest', value('motion.duration.ambientRest'));
for (const role of [
  'standard',
  'enter',
  'exit',
  'playback',
  'travel',
  'settle',
  'sheet',
]) {
  declare(
    `easing-${role}`,
    `cubic-bezier(${value(`motion.easing.${role}`).join(', ')})`,
  );
}

const overlay = value('shadow.overlay');
declare(
  'elevation-overlay',
  `${overlay.offsetX} ${overlay.offsetY} ${overlay.blur} ${overlay.spread} var(--color-shadow-overlay)`,
);

const comfortableMin = px('layout.breakpoint.compactComfortableMin');
const lightLink = value('color.scheme.light.link').toLowerCase();
const darkLink = value('color.scheme.dark.link').toLowerCase();
declare('color-link-text', lightLink);
declare(
  'color-action-primary',
  value('color.scheme.light.brandStrong').toLowerCase(),
);
declare(
  'color-on-action-primary',
  value('color.scheme.light.onAccent').toLowerCase(),
);
declare(
  'color-action-emphasis',
  value('color.scheme.light.actionEmphasis').toLowerCase(),
);
declare(
  'color-on-action-emphasis',
  value('color.scheme.light.onActionEmphasis').toLowerCase(),
);
declare(
  'memory-detail-background',
  value('color.scheme.light.memoryDetailBackground').toLowerCase(),
);

const css = `/* Generated by scripts/generate-product-roles.mjs from design/tokens.json.
 * Do not edit. Run npm run tokens:generate after changing the source.
 * Import after theme.css. Canonical motion roles are consumed directly by production styles.
 */
:root {
${declarations.join('\n')}
}

:root[data-theme="dark"] {
${storyColorDeclarations('dark')}
${diaryPageDeclarations()}
  --color-link-text: ${darkLink};
  --color-action-primary: ${value('color.scheme.dark.brandStrong').toLowerCase()};
  --color-on-action-primary: ${value('color.scheme.dark.onAccent').toLowerCase()};
  --color-action-emphasis: ${value('color.scheme.dark.actionEmphasis').toLowerCase()};
  --color-on-action-emphasis: ${value('color.scheme.dark.onActionEmphasis').toLowerCase()};
  --memory-detail-background: ${value('color.scheme.dark.memoryDetailBackground').toLowerCase()};
}

@media (prefers-color-scheme: dark) {
  :root:not([data-theme]) {
${storyColorDeclarations('dark', '    ')}
${diaryPageDeclarations('    ')}
    --color-link-text: ${darkLink};
    --color-action-primary: ${value('color.scheme.dark.brandStrong').toLowerCase()};
    --color-on-action-primary: ${value('color.scheme.dark.onAccent').toLowerCase()};
    --color-action-emphasis: ${value('color.scheme.dark.actionEmphasis').toLowerCase()};
    --color-on-action-emphasis: ${value('color.scheme.dark.onActionEmphasis').toLowerCase()};
    --memory-detail-background: ${value('color.scheme.dark.memoryDetailBackground').toLowerCase()};
  }
}

@media (min-width: ${comfortableMin}px) {
  :root {
    --page-gutter: var(--page-gutter-comfortable);
  }
}

/* Browser text/zoom may narrow the shell without changing viewport queries.
 * Keep the actual product content on the same D7 boundary in that case.
 */
@container product-shell (width < ${comfortableMin}px) {
  .product-main {
    --page-gutter: var(--page-gutter-narrow);
  }
}

@container product-shell (width >= ${comfortableMin}px) {
  .product-main {
    --page-gutter: var(--page-gutter-comfortable);
  }
}

@media (prefers-reduced-motion: reduce) {
  :root {
    --duration-feedback: ${value('motion.duration.instant')};
    --duration-transition: ${value('motion.duration.instant')};
    --duration-context: ${value('motion.duration.instant')};
    --duration-map-camera: ${value('motion.duration.instant')};
    --duration-map-stack: ${value('motion.duration.instant')};
    --duration-controls-return: ${value('motion.duration.instant')};
    --duration-sequence-beat: ${value('motion.duration.instant')};
    --duration-module-enter: ${value('motion.duration.instant')};
    --duration-send-flight: ${value('motion.duration.instant')};
    --duration-card-arrival: ${value('motion.duration.instant')};
    --duration-card-arrival-sweep: ${value('motion.duration.instant')};
    --duration-gesture-moment: ${value('motion.duration.instant')};
    --duration-stagger-item: ${value('motion.duration.instant')};
    --duration-stagger-module: ${value('motion.duration.instant')};
    --duration-gesture-sequence: ${value('motion.duration.instant')};
    --duration-garden-flight: ${value('motion.duration.instant')};
    --duration-connection-draw: ${value('motion.duration.instant')};
    --duration-handwriting: ${value('motion.duration.instant')};
    --duration-marker-sweep: ${value('motion.duration.instant')};
    --duration-connection-beat: ${value('motion.duration.instant')};
    --duration-connection-travel: ${value('motion.duration.instant')};
    --duration-connection-travel-far: ${value('motion.duration.instant')};
    --duration-story-develop: ${value('motion.duration.instant')};
    --duration-story-ken-burns: ${value('motion.duration.instant')};
    --duration-loading-cycle: ${value('motion.duration.instant')};
    --duration-loading-show-delay: ${value('motion.duration.instant')};
    --duration-reveal: ${value('motion.duration.instant')};
    --duration-reveal-unfold: ${value('motion.duration.instant')};
    --duration-wir-content-rise: ${value('motion.duration.instant')};
    --duration-value-arrive: ${value('motion.duration.instant')};
    --duration-card-arrival-wait: ${value('motion.duration.instant')};
    --duration-garden-glow: ${value('motion.duration.instant')};
    --duration-garden-pop-in: ${value('motion.duration.instant')};
    --duration-remote-game-pulse: ${value('motion.duration.instant')};
    --duration-memory-stack-develop: ${value('motion.duration.instant')};
    --duration-loading-sweep: ${value('motion.duration.instant')};
    --duration-loading-pulse: ${value('motion.duration.instant')};
    --duration-flight-landing: ${value('motion.duration.instant')};
    --duration-flight-landing-double: ${value('motion.duration.instant')};
    --duration-flight-tail: ${value('motion.duration.instant')};
    --duration-value-settle: ${value('motion.duration.instant')};
    --duration-trail-draw-max: ${value('motion.duration.instant')};
  }
}

@media (forced-colors: active) {
  :root {
    --border-surface-width: ${value('border.hairline')};
    --border-control-width: ${value('border.hairline')};
  }
}
`;

const args = process.argv.slice(2);
if (args.length > 1 || (args.length === 1 && args[0] !== '--check')) {
  throw new Error('Usage: node scripts/generate-product-roles.mjs [--check]');
}
if (args[0] === '--check') {
  if (readFileSync(outputUrl, 'utf8') !== css) {
    throw new Error(
      'Product role adapter is stale. Run npm run tokens:generate.',
    );
  }
  console.log('Product role adapter matches design/tokens.json.');
} else {
  mkdirSync(new URL('../src/design/', import.meta.url), { recursive: true });
  writeFileSync(outputUrl, css);
  console.log(`Generated ${fileURLToPath(outputUrl)}.`);
}
