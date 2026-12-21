#!/usr/bin/env node
// HABirdDashboard - build the custom Lovelace card from the shared source.
//
// The static page under homeassistant/www/ stays the single source of
// truth; this script transforms it into dist/habird-card.js, a
// self-contained <habird-card> web component:
//
//   - the app runs inside a shadow root (document.* -> shadow root,
//     position:fixed -> absolute within the card, body -> an .av-shell
//     wrapper div)
//   - URL-hash routing becomes internal state (a card must not own the
//     browser URL)
//   - configuration comes from the card's setConfig() instead of
//     config.js, and weather reads the hass object HA injects - no token
//   - bird artwork lazy-loads from a CDN view of this repo (or any
//     image_base the user configures), so nothing is copied to /config/www
//
// Run:  node homeassistant/card/build.js
// Out:  dist/habird-card.js  (committed - HACS serves it from the repo)

'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..', '..');
const WWW = path.join(ROOT, 'homeassistant', 'www');
const OUT = path.join(ROOT, 'dist', 'habird-card.js');

const appSrc = fs.readFileSync(path.join(WWW, 'apt.js'), 'utf8');
// Generated silhouette tables (DIMS/MASKS) live in their own file so the
// app source stays reviewable; the card build inlines them - the shipped
// artifact remains a single self-contained .js for HACS.
const masksSrc = fs.readFileSync(path.join(WWW, 'masks.js'), 'utf8');
const seasonalSrc = fs.readFileSync(path.join(WWW, 'seasonal.js'), 'utf8');
const cssSrc = fs.readFileSync(path.join(WWW, 'styles.css'), 'utf8');
const htmlSrc = fs.readFileSync(path.join(WWW, 'index.html'), 'utf8');

// Translation tables: one self-registering file per language under
// homeassistant/www/i18n/. Inline every file (en first so it's the base
// the others fall back to). A new-language PR is a single new file here -
// no build.js edit needed. Text is a few KB per language, negligible next
// to masks.js (~2 MB).
const i18nDir = path.join(WWW, 'i18n');
const i18nSrc = fs.readdirSync(i18nDir)
  .filter(function (f) { return f.endsWith('.js'); })
  .sort(function (a, b) { return a === 'en.js' ? -1 : b === 'en.js' ? 1 : a.localeCompare(b); })
  .map(function (f) { return fs.readFileSync(path.join(i18nDir, f), 'utf8'); })
  .join('\n');

// ---------- Template: <body> contents, scripts stripped, in a shell div ----------
const bodyMatch = htmlSrc.match(/<body[^>]*>([\s\S]*)<\/body>/);
if (!bodyMatch) throw new Error('no <body> in index.html');
// Strip HTML comments BEFORE scripts: some comments (e.g. the i18n
// bootstrap note) contain literal "<script ...>" as prose. The script-tag
// strip below is a naive regex that would otherwise latch onto that
// in-comment "<script>", eat through to the next real </script>, and leave
// the comment's "<!--" unterminated - which then swallows the <style> block
// _boot appends after this template, killing all card CSS. Dropping
// comments first makes the script strip see only real tags.
const template = '<div class="av-shell av-local">'
  + bodyMatch[1]
      .replace(/<!--[\s\S]*?-->/g, '')
      .replace(/<script[\s\S]*?<\/script>/g, '')
  + '</div>';

// ---------- CSS: scope to the shadow root / card box ----------
let css = cssSrc
  .replace(/:root\[data-theme="dark"\]/g, ':host([data-theme="dark"])')
  .replace(/:root \{/g, ':host {')
  // the html/body page rules become the shell wrapper's
  .replace(/html, body \{/g, '.av-shell {')
  .replace(/(^|\n)(\s*)body \{/g, '$1$2.av-shell {')
  .replace(/body\.av-local/g, '.av-shell.av-local')
  .replace(/body\.admin-on/g, '.av-shell.admin-on')
  .replace(/body\.ww-cursor-hidden/g, '.av-shell.ww-cursor-hidden')
  .replace(/body\.av-title-overlay/g, '.av-shell.av-title-overlay')
  .replace(/body\.av-picker-top/g, '.av-shell.av-picker-top')
  .replace(/body\.av-no-picker/g, '.av-shell.av-no-picker')
  // app chrome pinned to the app frame, not the browser viewport
  .replace(/position: fixed/g, 'position: absolute')
  // Responsiveness must track the CARD's box, not the browser window: a
  // narrow card on a wide desktop needs the compact layouts. The :host
  // is declared a size container below; width media queries become
  // container queries and viewport units become container units.
  .replace(/@media \(max-width: (\d+)px\)/g, '@container av-card (max-width: $1px)')
  .replace(/@media \(min-width: (\d+)px\)/g, '@container av-card (min-width: $1px)')
  .replace(/(\d+(?:\.\d+)?)vh/g, '$1cqh')
  .replace(/(\d+(?:\.\d+)?)vw/g, '$1cqw');

css += `
/* ---- card-build additions ---- */
:host {
  display: block; position: relative;
  width: 100%; height: 100%; min-height: 560px;
  overflow: hidden;
  border-radius: var(--ha-card-border-radius, 12px);
  /* The card box is the responsive container all @container rules and
     cq units resolve against. */
  container: av-card / size;
}
.av-shell { position: absolute; inset: 0; overflow: hidden; }
/* Card default: transparent, so the collage sits directly on the HA
   dashboard - text stays whatever colour the dashboard theme inherits in.
   background: paper restores the page's warm ground, so it must also pin
   the foreground to the card's own ink: on a paper ground the inherited
   --primary-text-color can land light-on-light (e.g. a dark HA theme with
   HA dark-mode off) and wash the numerals / captions out. Child elements
   mostly set color: var(--ink) already; this covers the inherited base
   and anything using color: inherit. */
.av-shell { background: transparent; }
.av-shell.av-bg-paper { background: var(--paper); color: var(--ink); }
/* font: system swaps the editorial serif/mono pairing for HA's own
   typeface (set per-theme by HA; Roboto stock). */
.av-shell.av-font-system {
  --av-font-display: var(--ha-font-family-body, var(--mdc-typography-font-family, Roboto, "Segoe UI", sans-serif));
  --av-font-mono: var(--ha-font-family-body, var(--mdc-typography-font-family, Roboto, "Segoe UI", sans-serif));
}
/* The view picker hugs the card's bottom edge (the page floats it higher). */
.slider { bottom: 10px; }
/* ...and the species-name strip rides just above it (or on the edge when
   the picker is hidden / at the top). */
.name-strip { bottom: 58px; }
.av-shell.av-no-picker .name-strip, .av-shell.av-picker-top .name-strip { bottom: 12px; }
/* The collage owns the WHOLE card - no reserved band for the picker
   (it's stamped into the packing grid as an obstacle instead), so the
   flock centres in the true middle of the card. */
.view#v0 { padding: 12px 14px; }
/* Clock/weather sit a finger's width off the card's true corners. */
.wall-widgets[data-corner$="right"] { right: 16px; }
.wall-widgets[data-corner$="left"]  { left: 16px; }
.wall-widgets[data-corner^="top"]   { top: 12px; }
.wall-widgets[data-corner^="bottom"] { bottom: 14px; }
/* In system-font mode the empty state reads as a normal sentence in the
   configured font instead of editorial letterspaced small-caps. */
.av-shell.av-font-system .empty {
  font: 14px/1.5 var(--av-font-mono);
  text-transform: none; letter-spacing: 0;
}
/* In system-font mode the picker drops the editorial small-caps treatment
   and reads like native HA tabs. */
.av-shell.av-font-system .slider button {
  font: 500 13px/1 var(--av-font-mono);
  letter-spacing: 0; text-transform: capitalize;
  padding: 9px 16px;
}
/* BirdNET-Pi admin chrome has no backend here (same as the static HA build). */
#menuBtn, #menu-dd, #returnToAtlas, #adminScreen { display: none !important; }
`;

// ---------- JS: rebase the app onto the shadow root ----------
let app = appSrc;
function must(s, from, to, minCount) {
  const n = s.split(from).length - 1;
  if (n < (minCount == null ? 1 : minCount)) {
    throw new Error('transform expected >=' + (minCount == null ? 1 : minCount) +
      ' of ' + JSON.stringify(from) + ', found ' + n);
  }
  return s.split(from).join(to);
}

// Validate the IIFE shape up front; the actual wrap happens AFTER the
// text transforms so the shim preamble (which legitimately contains
// patterns like window.addEventListener('resize', ...)) is never
// rewritten by its own transforms.
if (!app.startsWith('(function () {')) throw new Error('unexpected app header');
if (!app.trimEnd().endsWith('})();')) throw new Error('unexpected app footer');

const PREAMBLE = `function runHABirdApp(__root, __shell, __cardConfig, __imgBase) {
  // ---- card-build shims (see homeassistant/card/build.js) ----
  var __realdoc = document;
  var __host = __root.host;
  // Internal stand-in for location.hash: a card must not rewrite the
  // browser URL. Writes fire the app's router on the next tick, like a
  // real hashchange.
  var __route = {
    _h: '', onchange: null,
    get hash() { return this._h; },
    set hash(v) {
      v = v ? (String(v).charAt(0) === '#' ? String(v) : '#' + v) : '';
      if (v === this._h) return;
      this._h = v;
      var self = this;
      setTimeout(function () { if (self.onchange) self.onchange(); }, 0);
    },
  };
  // Resize plumbing: handlers registered here run on window resizes AND
  // card-box resizes (the wrapper wires a ResizeObserver to __fireResize).
  var __resizeFns = [];
  function __onResize(fn) {
    __resizeFns.push(fn);
    window.addEventListener('resize', fn);
  }
  __root.__fireResize = function () {
    __resizeFns.forEach(function (fn) { try { fn(); } catch (e) {} });
  };
`;

// Keep page-visibility on the real document (shadow roots have none),
// then move every other document-level hook into the shadow root.
app = must(app, "document.addEventListener('visibilitychange'", "__realdoc.addEventListener('visibilitychange'");
app = must(app, 'document.addEventListener(', '__root.addEventListener(', 5);
app = must(app, 'document.getElementById(', '__root.getElementById(', 50);
app = must(app, 'document.querySelector', '__root.querySelector', 3);
app = must(app, 'document.contains(', '__root.contains(');
app = must(app, 'document.body', '__shell', 2);
app = must(app, 'document.documentElement', '__host', 3);
app = must(app, "window.addEventListener('hashchange', syncRouter);", '__route.onchange = syncRouter;');
app = must(app, 'location.hash', '__route.hash', 8);
app = must(app, "window.addEventListener('resize',", '__onResize(', 2);
app = must(app, 'var AV_CFG = window.AV_CONFIG || {};', 'var AV_CFG = __cardConfig || {};');
app = must(app, "'./assets/illustrations/'", "(__imgBase + 'illustrations/')", 2);
app = must(app, "'./assets/cutouts/'", "(__imgBase + 'cutouts/')");

// Now wrap: IIFE -> named function taking the card's plumbing.
app = app.replace('(function () {', PREAMBLE);
app = app.replace(/\}\)\(\);\s*$/, '}\n');

// Anything still touching `document.` must be on the whitelist.
const leftover = [...app.matchAll(/document\.(\w+)/g)].map((m) => m[1]);
// createElement / createElementNS make detached nodes on the page document,
// then get appended into the shadow root - document-scoping them would be
// wrong, not right. (createElementNS: the analog clock dial's SVG face.)
const allowed = new Set(['createElement', 'createElementNS', 'fonts', 'hidden', 'cookie']);
const bad = leftover.filter((name) => !allowed.has(name));
if (bad.length) throw new Error('unscoped document usage: ' + [...new Set(bad)].join(', '));

// ---------- Card wrapper ----------
const wrapper = `
// Default artwork source: this repo via jsDelivr. Only species you have
// actually heard are ever fetched (one PNG per species+pose, cached by
// the browser). Point image_base at '/local/habird/assets/' instead if
// you copied the artwork locally (homeassistant/install.sh layout).
var HABIRD_CDN_ASSETS = 'https://cdn.jsdelivr.net/gh/adamoberley/HABirdDashboard@HABirdDashboard/avian/assets/';

var HABIRD_VERSION = '1.9.2';

var HABIRD_EDITOR_SCHEMA = [
  { name: 'dashboard', type: 'expandable', flatten: true, title: 'Dashboard', expanded: true, schema: [
    { name: 'title', selector: { text: {} } },
    { name: '', type: 'grid', schema: [
      { name: 'names', selector: { select: { mode: 'dropdown', options: [
        { value: 'off', label: 'Off' },
        { value: 'common', label: 'Common names' },
        { value: 'scientific', label: 'Scientific names' },
        { value: 'both', label: 'Common + scientific' },
      ] } } },
      { name: 'names_size', selector: { number: { min: 8, max: 40, step: 1, mode: 'slider', unit_of_measurement: 'px' } } },
    ] },
    { name: '', type: 'grid', schema: [
      { name: 'background', selector: { select: { mode: 'dropdown', options: [
        { value: 'transparent', label: 'Transparent' },
        { value: 'paper', label: 'Paper' },
      ] } } },
      { name: 'font', selector: { select: { mode: 'dropdown', options: [
        { value: 'system', label: 'Home Assistant' },
        { value: 'serif', label: 'Editorial serif' },
      ] } } },
    ] },
    { name: '', type: 'grid', schema: [
      { name: 'seasonal_theme', selector: { select: { mode: 'dropdown', options: [
        { value: 'none', label: 'None' },
        { value: 'winter', label: 'Winter (snow)' },
        { value: 'christmas', label: 'Christmas' },
        { value: 'auto', label: 'Auto (Christmas in December)' },
      ] } } },
      { name: 'snow_density', selector: { number: { min: 0, max: 3, step: 0.1, mode: 'slider' } } },
    ] },
    { name: '', type: 'grid', schema: [
      { name: 'paper_color', selector: { text: {} } },
      { name: 'paper_color_dark', selector: { text: {} } },
    ] },
    { name: '', type: 'grid', schema: [
      { name: 'ink_color', selector: { text: {} } },
      { name: 'ink_color_dark', selector: { text: {} } },
    ] },
    { name: '', type: 'grid', schema: [
      { name: 'window', selector: { select: { mode: 'dropdown', options: [
        { value: '1', label: 'Last hour' },
        { value: '12', label: 'Last 12 hours' },
        { value: '24', label: 'Last 24 hours' },
        { value: '72', label: 'Last 3 days' },
        { value: '168', label: 'Last 7 days' },
        { value: '336', label: 'Last 14 days' },
        { value: '720', label: 'Last 30 days' },
        { value: 'all', label: 'All time' },
      ] } } },
      { name: 'view_selector', selector: { boolean: {} } },
      { name: 'view', selector: { select: { mode: 'dropdown', options: [
        { value: 'collage', label: 'Collage' },
        { value: 'stats', label: 'Stats' },
        { value: 'atlas', label: 'Atlas' },
      ] } } },
      { name: 'selector_position', selector: { select: { mode: 'dropdown', options: [
        { value: 'bottom', label: 'Bottom' },
        { value: 'top', label: 'Top' },
      ] } } },
    ] },
    { name: '', type: 'grid', schema: [
      { name: 'clock', selector: { boolean: {} } },
      { name: 'corner', selector: { select: { mode: 'dropdown', options: [
        { value: 'bottom-right', label: 'Bottom right' },
        { value: 'bottom-left', label: 'Bottom left' },
        { value: 'top-right', label: 'Top right' },
        { value: 'top-left', label: 'Top left' },
        { value: 'center', label: 'Center' },
      ] } } },
      { name: 'weather', selector: { boolean: {} } },
      { name: 'weather_entity', selector: { entity: { domain: 'weather' } } },
      { name: 'forecast_days', selector: { number: { min: 0, max: 7, step: 1, mode: 'box', unit_of_measurement: 'days' } } },
    ] },
    { name: 'hide_cursor', selector: { boolean: {} } },
    { name: 'collage_fill', selector: { number: { min: 0.1, max: 1, step: 0.05, mode: 'slider' } } },
    { name: 'size_contrast', selector: { number: { min: 0, max: 0.8, step: 0.05, mode: 'slider' } } },
    { name: 'paper_texture', selector: { number: { min: 0, max: 0.2, step: 0.01, mode: 'slider' } } },
    { name: 'collage_spacing', selector: { number: { min: 0, max: 1, step: 0.05, mode: 'slider' } } },
  ] },
  { name: 'ring', type: 'expandable', flatten: true, title: 'Ring collage', schema: [
    { name: 'collage_shape', selector: { select: { mode: 'dropdown', options: [
      { value: 'cluster', label: 'Cluster (filled)' },
      { value: 'ring', label: 'Ring (open centre)' },
    ] } } },
    { name: 'collage_hole', selector: { number: { min: 0.1, max: 0.7, step: 0.05, mode: 'slider' } } },
    { name: 'collage_flow', selector: { select: { mode: 'dropdown', options: [
      { value: 'cw', label: 'Clockwise' },
      { value: 'ccw', label: 'Counter-clockwise' },
      { value: 'off', label: 'Off (natural)' },
    ] } } },
    { name: 'collage_flow_strength', selector: { number: { min: 0, max: 1, step: 0.05, mode: 'slider' } } },
  ] },
  { name: 'birds', type: 'expandable', flatten: true, title: 'Birds & audio', schema: [
    { name: 'tap_action', selector: { select: { mode: 'dropdown', options: [
      { value: 'both', label: 'Open info + play call (default)' },
      { value: 'info', label: 'Open info only' },
      { value: 'call', label: 'Play reference call only' },
    ] } } },
    { name: 'xeno_canto_key', selector: { text: {} } },
    { name: 'sit_confidence', selector: { number: { min: 0, max: 1.01, step: 0.01, mode: 'slider' } } },
    { name: 'audio_boost', selector: { number: { min: 0, max: 48, step: 6, mode: 'slider', unit_of_measurement: 'dB' } } },
    { name: 'image_base', selector: { text: {} } },
  ] },
  { name: 'audubon', type: 'expandable', flatten: true, title: 'Audubon clock', schema: [
    { name: 'audubon_clock_device', selector: { device: { integration: 'habird' } } },
    { name: 'clock_style', selector: { select: { mode: 'dropdown', options: [
      { value: 'digital', label: 'Digital (default)' },
      { value: 'analog', label: 'Analog dial only (no digits)' },
      { value: 'both', label: 'Analog dial + digital readout' },
    ] } } },
    { name: '', type: 'grid', schema: [
      { name: 'clock_placement', selector: { select: { mode: 'dropdown', options: [
        { value: 'grouped', label: 'Grouped with weather/calendar' },
        { value: 'main', label: 'Centered, main widget' },
      ] } } },
      { name: 'clock_size', selector: { text: {} } },
    ] },
    { name: '', type: 'grid', schema: [
      { name: 'clock_birds', selector: { boolean: {} } },
      { name: 'clock_seconds', selector: { boolean: {} } },
      { name: 'clock_hours', selector: { select: { mode: 'dropdown', options: [
        { value: '12', label: '12 (fold AM+PM)' },
        { value: '24', label: '24 (distinct hours)' },
      ] } } },
      { name: 'clock_reassign', selector: { select: { mode: 'dropdown', options: [
        { value: 'daily', label: 'Daily' },
        { value: 'hourly', label: 'Hourly' },
        { value: 'manual', label: 'Manual (on reload)' },
      ] } } },
      { name: 'clock_window_days', selector: { number: { min: 1, max: 365, step: 1, mode: 'box', unit_of_measurement: 'days' } } },
      { name: 'clock_min_confidence', selector: { number: { min: 0, max: 1, step: 0.05, mode: 'slider' } } },
    ] },
    { name: 'clock_chime', selector: { boolean: {} } },
    { name: '', type: 'grid', schema: [
      { name: 'clock_chime_media_player', selector: { entity: { domain: 'media_player' } } },
      { name: 'clock_chime_quiet_hours', selector: { text: {} } },
      { name: 'clock_chime_max_seconds', selector: { number: { min: 0, max: 60, step: 1, mode: 'box', unit_of_measurement: 's' } } },
    ] },
  ] },
  { name: 'calendar_group', type: 'expandable', flatten: true, title: 'Calendar', schema: [
    { name: 'calendar', selector: { boolean: {} } },
    { name: 'calendar_entities', selector: { entity: { multiple: true, filter: [{ domain: 'calendar' }] } } },
    { name: '', type: 'grid', schema: [
      { name: 'calendar_view', selector: { select: { mode: 'dropdown', options: [
        { value: 'both', label: 'Month + agenda' },
        { value: 'month', label: 'Month grid' },
        { value: 'agenda', label: 'Agenda' },
      ] } } },
      { name: 'calendar_week_start', selector: { select: { mode: 'dropdown', options: [
        { value: 'sunday', label: 'Sunday' },
        { value: 'monday', label: 'Monday' },
      ] } } },
      { name: 'agenda_days_ahead', selector: { number: { min: 1, max: 60, step: 1, mode: 'box', unit_of_measurement: 'days' } } },
      { name: 'agenda_max_events', selector: { number: { min: 1, max: 20, step: 1, mode: 'box' } } },
    ] },
  ] },
  { name: 'connection', type: 'expandable', flatten: true, title: 'Connection & data', schema: [
    { name: 'data_source', selector: { select: { mode: 'dropdown', options: [
      { value: 'auto', label: 'Automatic' },
      { value: 'api', label: 'BirdNET-Go API only' },
      { value: 'ha', label: 'MQTT history only' },
    ] } } },
    { name: 'birdnet_url', selector: { text: {} } },
    { name: 'api_token', selector: { text: {} } },
    { name: '', type: 'grid', schema: [
      { name: 'history_days', selector: { number: { min: 1, max: 365, step: 1, mode: 'box', unit_of_measurement: 'days' } } },
      { name: 'poll_seconds', selector: { number: { min: 10, max: 3600, step: 10, mode: 'box', unit_of_measurement: 's' } } },
    ] },
    { name: 'live', selector: { boolean: {} } },
    { name: 'visits_sensors', selector: { entity: { multiple: true, filter: [{ domain: 'sensor' }] } } },
  ] },
];
var HABIRD_LABELS = {
  view: 'View',
  window: 'Time window',
  title: 'Title',
  names: 'Species names',
  names_size: 'Species names size',
  view_selector: 'Show the view switcher',
  selector_position: 'Switcher position',
  background: 'Background',
  font: 'Font',
  seasonal_theme: 'Seasonal theme',
  snow_density: 'Snow density',
  clock: 'Clock',
  weather: 'Weather',
  weather_entity: 'Weather entity',
  forecast_days: 'Forecast days',
  corner: 'Weather/calendar corner',
  hide_cursor: 'Hide idle cursor',
  sit_confidence: 'Sit confidence',
  audio_boost: 'Recording volume boost',
  tap_action: 'Tap on a bird',
  xeno_canto_key: 'Xeno-Canto API key',
  collage_fill: 'Collage fill',
  size_contrast: 'Size contrast',
  paper_color: 'Paper color (light)',
  paper_color_dark: 'Paper color (dark)',
  ink_color: 'Ink color (light)',
  ink_color_dark: 'Ink color (dark)',
  paper_texture: 'Paper texture',
  collage_shape: 'Collage shape',
  collage_hole: 'Ring centre size',
  collage_flow: 'Ring flow (spin)',
  collage_flow_strength: 'Flow strength',
  collage_spacing: 'Bird spacing',
  image_base: 'Artwork base URL',
  birdnet_url: 'BirdNET-Go URL',
  api_token: 'BirdNET-Go API token',
  data_source: 'Data source',
  history_days: 'History span',
  poll_seconds: 'Refresh interval',
  live: 'Live updates',
  visits_sensors: 'Feeder visit sensors',
  audubon_clock_device: 'BirdNET-Go Audubon Clock device',
  clock_style: 'Clock style',
  clock_placement: 'Clock placement',
  clock_size: 'Dial size',
  clock_birds: 'Hour birds',
  clock_seconds: 'Second hand',
  clock_hours: 'Hour positions',
  clock_reassign: 'Reassign birds',
  clock_window_days: 'Assignment window',
  clock_min_confidence: 'Min confidence',
  clock_chime: 'Hourly chime',
  clock_chime_media_player: 'Chime speaker',
  clock_chime_max_seconds: 'Chime max length',
  clock_chime_quiet_hours: 'Quiet hours',
  calendar: 'Calendar',
  calendar_entities: 'Calendar entities',
  calendar_view: 'Calendar view',
  calendar_week_start: 'Week starts',
  agenda_days_ahead: 'Agenda days ahead',
  agenda_max_events: 'Agenda max events',
};
var HABIRD_HELPERS = {
  title: 'Default (blank): no heading. Any text adds a title the birds pack around, clock-style.',
  names: "Default: off. Lists every species in the window as a line of names along the bottom of the collage - a legend for birds you don't recognise (tap a name for its details). Also the one place a species without artwork still appears.",
  names_size: 'Font size of the species-name strip, in pixels (default 13).',
  seasonal_theme: 'Default: none. Winter adds falling snow; Christmas adds snow, twinkling lights along the top and a small tree bottom-right; Auto is Christmas in December and off otherwise.',
  snow_density: 'Snow amount multiplier (default 1, 0 = no snow).',
  view_selector: 'Turn off to lock this card to one view.',
  selector_position: 'Top pairs poorly with a title - both sit centred up top.',
  weather_entity: 'Default (blank): the first weather.* entity found.',
  forecast_days: 'Days of daily forecast (high/low + precipitation) shown under the current conditions. 0 hides it. Uses your HA weather entity in your HA units.',
  corner: "Where the weather/calendar block lives. Independent of the clock's own placement (Audubon clock section below) - the two can be in different corners, or the clock centered while this stays put.",
  hide_cursor: 'For wall displays: pointer disappears after 8 s idle.',
  sit_confidence: 'Birds perch at or above this detection confidence and fly below it. 0 = always perched, 1.01 = always flying.',
  audio_boost: "Detection clips are quiet; this boosts playback up to +48 dB (0 dB = off), compressed to curb clipping. Faint clips get much louder; the loudest can distort a little near the top - ease off if so.",
  tap_action: "What tapping a bird does. Default opens the info modal and plays the reference call. Call/both need a Xeno-Canto key; without one they fall back to just opening info.",
  xeno_canto_key: "Default (blank): reference calls off. A free key from xeno-canto.org/account turns them on - a clean example call to compare against your station's own captures.",
  collage_fill: 'How much of the card the flock fills (0.5 ≈ half, 1.0 ≈ nearly edge-to-edge). Busier days spread a little wider on their own. Birds always shrink to fit, so higher is safe.',
  size_contrast: 'How much bigger your most-heard birds are drawn than the rest. Lower keeps every bird closer to the same size; 0 makes them all essentially the same size; higher lets the loudest few dominate.',
  paper_color: 'With Background: Paper, the page colour in light mode (hex, e.g. #f0e8d5). Blank uses the theme default (near-white).',
  paper_color_dark: 'With Background: Paper, the page colour in dark mode (hex, e.g. #15120d). Blank uses the theme default (charcoal).',
  ink_color: 'Text/foreground colour in light mode (hex). Blank: a custom Paper color gets an automatic near-black or near-white that contrasts it - set this only to force a specific shade.',
  ink_color_dark: 'Text/foreground colour in dark mode (hex). Blank: a custom Paper color (dark) gets an automatic contrasting ink - set this only to force a specific shade.',
  paper_texture: 'With Background: Paper, a faint paper grain over the background (0 = off, ~0.06 = subtle), so it reads like a print on washi rather than flat colour.',
  collage_shape: 'Cluster packs one filled flock from the centre out; ring opens the middle into a halo of birds in flight.',
  collage_hole: 'Ring shape only: how big the open centre is, as a fraction of the card. Bigger = a wider gap and a thinner band of birds.',
  collage_flow: 'Ring shape only: bank each in-flight bird along the circle so the flock wheels around the centre, like a murmuration. Off keeps natural orientations.',
  collage_flow_strength: "How strictly birds align to the circle. 1 = a full head-to-tail wheel; lower keeps more of the natural pose.",
  collage_spacing: 'How much space sits between birds (any shape). Birds never overlap; lower packs them closer and a touch bigger, higher gives more breathing room.',
  image_base: 'Default (blank): artwork from the CDN. Use /local/habird-art/ for an offline copy.',
  birdnet_url: 'Default (blank): this host on port 8080, or HA ingress when remote.',
  api_token: "Default (blank): none. Required if BirdNET-Go's Security > Private Mode is on - every API call 401s without it. Create a token in BirdNET-Go's own settings; sent as an Authorization: Bearer header, never to Wikipedia/Xeno-Canto/Home Assistant.",
  data_source: 'Automatic uses the API and falls back to the MQTT sensors.',
  history_days: 'How far MQTT history reaches; bounded by recorder retention.',
  poll_seconds: 'Safety-net refresh. MQTT pushes new detections instantly.',
  live: "Opens a live connection to BirdNET-Go's own detection stream (in addition to the MQTT push above) so new calls refresh the card within a couple seconds. Falls back to the interval above alone if the stream is unavailable (older BirdNET-Go, or Private Mode).",
  visits_sensors: "Optional: a feeder camera's BirdNET-style “... scientific name” sensors (e.g. published by an LLM Vision automation). Their sightings blend in as per-species “visits” next to the audio “calls” - on hover, in the atlas and in the detail view.",
  audubon_clock_device: "Optional. Bind the dial to a BirdNET-Go Audubon Clock integration device (Settings → Devices & Services) instead of computing the hour→bird assignment in the browser: the card reads that device's position sensors directly, and its own client-side chime (below) turns itself off automatically to avoid chiming twice - the integration owns casting when a device is bound. Blank (default): the card computes and chimes on its own, as before.",
  clock_style: 'Analog swaps the digital block for an Audubon "singing bird clock" dial (a bird illustration at each hour, drawn from that hour’s detections) with no digits anywhere - real Audubon clocks have none. Both keeps a digital time/conditions readout in the dial’s own hub.',
  clock_placement: "Grouped (default) keeps the clock with weather/calendar wherever the Dashboard section's corner puts them - unchanged from before. Main pulls it out into its own dead-centre widget, sized way up, with the flock ringing it; weather/calendar (if on) stay together at their own corner instead of piling into the middle with it.",
  clock_size: "Any CSS size - '220px', '42vmin', '20rem' - overriding the automatic default (184px grouped, scaling up to ~560px when placement is Main). Relative units scale with the viewport/card. Blank = automatic.",
  clock_birds: 'Show an illustration at each hour position (analog styles only).',
  clock_hours: '12 folds each hour together with the one 12 h away (a robin at 7am and 7pm share a slot). 24 gives distinct dawn and dusk birds - needs a richer species pool.',
  clock_reassign: 'How often the hour->bird assignment is recomputed. The result is persisted and only re-shuffles when a challenger clearly beats the incumbent.',
  clock_window_days: 'How many days of detection history the hour assignment is built from (default 30).',
  clock_min_confidence: 'Ignore detections below this confidence when building the hour assignment. 0 keeps them all.',
  clock_chime: "On the hour, cast that hour's bird call to a real HA speaker (needs an analog style, a Xeno-Canto key above, and a media player below). The call is fetched from Xeno-Canto - no local audio files to manage.",
  clock_chime_media_player: 'The HA media_player entity to cast the chime to. Required for chimes to actually play.',
  clock_chime_max_seconds: "Xeno-Canto recordings can run minutes long; this cuts playback with media_stop after N seconds so the chime stays a brief cue instead of rambling on (or sounding like it's looping on players that repeat the track). 0 = let it play in full.",
  clock_chime_quiet_hours: 'e.g. 22:00-07:00 - no chimes during this range (wraps past midnight).',
  calendar: 'A month grid and/or agenda from your HA calendar entities, refreshed every 5 min. Needs the card’s HA connection.',
  calendar_entities: 'Which calendar.* entities to show. Events from all of them are merged.',
};

class HABirdCard extends HTMLElement {
  setConfig(config) {
    config = config || {};
    if (config.view && ['collage', 'stats', 'atlas'].indexOf(config.view) < 0) {
      throw new Error("view must be 'collage', 'stats' or 'atlas'");
    }
    if (config.window && config.window !== 'all' && !(+config.window > 0)) {
      throw new Error("window must be a positive number of hours or 'all'");
    }
    if (config.names != null && ['off', 'common', 'scientific', 'both'].indexOf(config.names) < 0) {
      throw new Error("names must be 'off', 'common', 'scientific' or 'both'");
    }
    if (config.names_size != null && !(+config.names_size > 0)) {
      throw new Error('names_size must be a positive number of pixels');
    }
    if (config.seasonal_theme != null &&
        ['none', 'winter', 'christmas', 'auto'].indexOf(config.seasonal_theme) < 0) {
      throw new Error("seasonal_theme must be 'none', 'winter', 'christmas' or 'auto'");
    }
    if (config.snow_density != null && !(Number(config.snow_density) >= 0)) {
      throw new Error('snow_density must be a number of 0 or more');
    }
    if (config.forecast_days != null &&
        (!(Number(config.forecast_days) >= 0) || Number(config.forecast_days) > 10)) {
      throw new Error('forecast_days must be a number from 0 to 10');
    }
    if (config.sit_confidence != null &&
        (typeof config.sit_confidence !== 'number' || config.sit_confidence < 0 || config.sit_confidence > 1.01)) {
      throw new Error('sit_confidence must be a number from 0 to 1.01');
    }
    this._config = config;
    // Height follows HA's own card sizing (getGridOptions); theme always
    // follows Home Assistant (see _applyHassTheme) - neither is configurable.
    // Config changes after boot (dashboard editor live preview) need a
    // fresh app instance - cheapest correct thing is a full re-boot.
    if (this._booted) {
      this._booted = false;
      // Tear down the old instance's live bits the same way
      // disconnectedCallback does - otherwise its SSE connection, poll
      // timer and document-level visibilitychange listener are orphaned
      // (unreachable, but never closed) every time setConfig reboots the
      // app, e.g. the dashboard editor calling setConfig on every keystroke
      // during live preview.
      if (this._stopLive) { this._stopLive(); this._stopLive = null; }
      this._refresh = null;
      this._watchIds = null;
      this._lastStamp = null;
      if (this.shadowRoot) this.shadowRoot.innerHTML = '';
      if (this.isConnected) this._boot();
    }
  }
  set hass(hass) {
    this._hass = hass;
    this._applyHassTheme();
    this._watchDetections(hass);
  }
  // Push-driven data: HA hands the card a fresh hass object on every
  // state change. When a BirdNET-Go MQTT sensor (scientific name /
  // confidence) advances, refresh the collage right away (debounced for
  // the burst of sibling sensor updates) instead of waiting for the
  // safety-net poll.
  _watchDetections(hass) {
    if (!hass || !hass.states || !this._refresh) return;
    if (!this._watchIds) {
      var ids = [];
      Object.keys(hass.states).forEach(function (id) {
        if (/_scientific_name$/.test(id)) {
          ids.push(id, id.replace(/_scientific_name$/, '_confidence'));
        }
      });
      this._watchIds = ids;
    }
    if (!this._watchIds.length) return;
    var stamp = this._watchIds.map(function (id) {
      var st = hass.states[id];
      return st ? (st.last_updated || st.last_changed || st.state) : '';
    }).join('|');
    if (this._lastStamp != null && stamp !== this._lastStamp) {
      clearTimeout(this._refreshT);
      var self = this;
      this._refreshT = setTimeout(function () {
        if (self._refresh) self._refresh();
      }, 1200);
    }
    this._lastStamp = stamp;
  }
  // Always follow Home Assistant's light/dark mode. Re-applied after boot
  // too: the app applies its own saved theme while initialising, which
  // would otherwise clobber the hass-driven choice.
  _applyHassTheme() {
    if (this._hass && this._hass.themes) {
      if (this._hass.themes.darkMode) this.setAttribute('data-theme', 'dark');
      else this.removeAttribute('data-theme');
    }
  }
  connectedCallback() { this._boot(); }
  _boot() {
    if (this._booted) return;
    this._booted = true;
    var c = this._config || {};
    var root = this.shadowRoot || this.attachShadow({ mode: 'open' });
    root.innerHTML = HABIRD_TEMPLATE + '<style>' + HABIRD_CSS + '</style>';
    var shell = root.querySelector('.av-shell');
    if ((c.font || 'system') !== 'serif') shell.classList.add('av-font-system');
    if ((c.background || 'transparent') === 'paper') shell.classList.add('av-bg-paper');
    var self = this;
    var avConfig = {
      title: c.title || '',                  // '' = no title block
      // Species-name strip along the bottom of the collage (issue #69):
      // off (default) | common | scientific | both, and its font size in px.
      names: c.names || 'off',
      namesSize: (c.names_size != null && +c.names_size > 0) ? +c.names_size : 13,
      view: c.view || 'collage',             // which view this card shows
      viewSelector: c.view_selector !== false,
      selectorPosition: c.selector_position || 'bottom',
      windowHours: c.window || 24,           // hours, or 'all'
      birdnetGoUrl: c.birdnet_url || '',
      apiToken: c.api_token || '',   // Bearer token for BirdNET-Go's "Private Mode"
      dataSource: c.data_source || 'auto',
      language: c.language || '',        // UI language override ('' = auto: hass -> browser)
      historyDays: c.history_days,
      haSensors: c.ha_sensors,   // YAML-only: explicit *_scientific_name entity ids
      // Feeder-camera sightings: *_scientific_name entity ids of a second,
      // BirdNET-style sensor set (e.g. published by an LLM Vision
      // automation). Blended into tooltips, atlas and modal as "visits".
      visitsSensors: c.visits_sensors,
      // MQTT sensor updates push refreshes (see _watchDetections), so the
      // timer is just a safety net - much longer than the page's 30s.
      pollSeconds: c.poll_seconds || 60,
      // Live detections: an EventSource straight to BirdNET-Go's own
      // stream, as a second (independent) push-refresh trigger alongside
      // the MQTT watcher above. On by default; the off switch is for old
      // BirdNET-Go builds or Private Mode installs, where the stream
      // 404s/401s on every boot and there's no point retrying it.
      live: c.live !== false,
      // How much of the card the flock fills (0.1-1.0, default 0.5). The
      // count curve in renderCollage nudges it per bird count.
      collageFill: (typeof c.collage_fill === 'number') ? c.collage_fill : 0.5,
      // How much bigger the most-heard birds are drawn (0.2-0.8, default
      // 0.5). Feeds the count->area exponent in renderCollage's tuning().
      sizeContrast: (typeof c.size_contrast === 'number') ? c.size_contrast : 0.5,
      // Paper ground: per-theme colour override + an optional grain. paperBg
      // gates the grain to when the card is actually showing a paper ground
      // (with a transparent card the collage sits on the dashboard).
      paperColor: c.paper_color || '',
      paperColorDark: c.paper_color_dark || '',
      inkColor: c.ink_color || '',
      inkColorDark: c.ink_color_dark || '',
      paperTexture: (typeof c.paper_texture === 'number') ? c.paper_texture : 0,
      paperBg: (c.background || 'transparent') === 'paper',
      // Collage shape: 'cluster' (default filled blob) or 'ring' (open
      // centre). collage_hole sizes the ring's gap (ignored for cluster).
      collageShape: c.collage_shape || 'cluster',
      collageHole: (typeof c.collage_hole === 'number') ? c.collage_hole : 0.5,
      // Ring flow: bank in-flight birds along the tangent (cw default). Strength
      // 0-1 scales from natural orientation to a full wheel. Ignored unless ring.
      collageFlow: c.collage_flow || 'cw',
      collageFlowStrength: (typeof c.collage_flow_strength === 'number') ? c.collage_flow_strength : 1,
      // Gap between birds (0-1, default 0 = tightest). They never overlap; this
      // only tunes breathing room. Applies to every collage shape.
      collageSpacing: (typeof c.collage_spacing === 'number') ? c.collage_spacing : 0,
      audioBoostDb: (c.audio_boost == null ? 24 : +c.audio_boost),
      tapAction: c.tap_action || 'both',          // both | info | call
      xenoCantoKey: c.xeno_canto_key || '',        // enables reference calls
      __exposeRefresh: function (fn) { self._refresh = fn; },
      // Lets disconnectedCallback close the live SSE stream (if any) when
      // the card leaves the dashboard, instead of it lingering forever.
      __exposeLiveStop: function (fn) { self._stopLive = fn; },
      sitConfidence: (typeof c.sit_confidence === 'number') ? c.sit_confidence : 0.90,
      wall: {
        clock: !!c.clock,
        weather: !!c.weather,
        corner: c.corner || 'bottom-right',
        hideCursor: !!c.hide_cursor,
        weatherEntity: c.weather_entity || '',
        forecastDays: (c.forecast_days == null ? 0 : +c.forecast_days),
        fahrenheit: !!c.fahrenheit,   // BirdNET-Go fallback only; hass uses HA units
        // Audubon analog clock
        // Optional: bind to a BirdNET-Go Audubon Clock integration device
        // instead of computing the assignment/chime client-side.
        audubonClockDeviceId: c.audubon_clock_device || '',
        clockStyle: c.clock_style || 'digital',
        clockPlacement: c.clock_placement || 'grouped',
        clockSize: c.clock_size || '',
        clockBirds: c.clock_birds !== false,
        clockHours: (+c.clock_hours === 24) ? 24 : 12,
        clockSeconds: !!c.clock_seconds,
        clockWindowDays: (c.clock_window_days == null ? 30 : +c.clock_window_days),
        clockReassign: c.clock_reassign || 'daily',
        clockMinConfidence: (c.clock_min_confidence == null ? 0 : +c.clock_min_confidence),
        hourBirds: c.hour_birds || {},
        // Chimes - cast to a media_player, call fetched from Xeno-Canto
        clockChime: !!c.clock_chime,
        clockChimeQuietHours: c.clock_chime_quiet_hours || '',
        clockChimeMediaPlayer: c.clock_chime_media_player || '',
        clockChimeMaxSeconds: (c.clock_chime_max_seconds == null ? 5 : +c.clock_chime_max_seconds),
        // Calendar
        calendar: !!c.calendar,
        calendarEntities: c.calendar_entities || [],
        calendarView: c.calendar_view || 'both',
        calendarWeekStart: c.calendar_week_start || 'sunday',
        agendaDaysAhead: (c.agenda_days_ahead == null ? 7 : +c.agenda_days_ahead),
        agendaMaxEvents: (c.agenda_max_events == null ? 6 : +c.agenda_max_events),
      },
      __getHass: function () { return self._hass; },
    };
    var imgBase = (c.image_base || HABIRD_CDN_ASSETS).replace(/\\/?$/, '/');
    runHABirdApp(root, shell, avConfig, imgBase);
    // Optional seasonal overlay (default off): a click-through layer on top
    // of the app inside the shell. Dropped with the shadow root on re-boot.
    if (c.seasonal_theme && window.HABirdSeasonal) {
      window.HABirdSeasonal.mount(shell, c.seasonal_theme,
        c.snow_density == null ? 1 : +c.snow_density);
    }
    this._applyHassTheme();
    // Prime the MQTT watch against the current hass so the very next
    // sensor update (not the one after) triggers a push refresh.
    this._watchIds = null;
    this._lastStamp = null;
    this._watchDetections(this._hass);
    if (window.ResizeObserver) {
      this._ro = new ResizeObserver(function () {
        if (root.__fireResize) root.__fireResize();
      });
      this._ro.observe(this);
    }
  }
  disconnectedCallback() {
    if (this._ro) { this._ro.disconnect(); this._ro = null; }
    if (this._stopLive) { this._stopLive(); this._stopLive = null; }
  }
  getCardSize() { return 8; }
  // Sections-view sizing: full width, tall by default, never crushed.
  getGridOptions() {
    return { columns: 'full', rows: 8, min_rows: 4 };
  }
  static getStubConfig() {
    return { clock: true, weather: true, corner: 'bottom-right' };
  }
  static getConfigElement() {
    return document.createElement('habird-card-editor');
  }
}

class HABirdCardEditor extends HTMLElement {
  setConfig(config) { this._config = config || {}; this._render(); }
  set hass(hass) { this._hass = hass; this._render(); }
  _render() {
    if (!this._config) return;
    if (!this._form) {
      // ha-form ships with the dashboard editor; if a future HA build
      // hasn't defined it yet the visual editor stays empty and HA's
      // YAML editor still works.
      this._form = document.createElement('ha-form');
      this._form.computeLabel = function (s) { return HABIRD_LABELS[s.name] || s.name; };
      this._form.computeHelper = function (s) { return HABIRD_HELPERS[s.name]; };
      var self = this;
      this._form.addEventListener('value-changed', function (ev) {
        var config = Object.assign({}, self._config, ev.detail.value);
        self.dispatchEvent(new CustomEvent('config-changed', {
          detail: { config: config }, bubbles: true, composed: true,
        }));
      });
      this.appendChild(this._form);
    }
    this._form.schema = HABIRD_EDITOR_SCHEMA;
    this._form.data = Object.assign({ corner: 'bottom-right', clock_placement: 'grouped', sit_confidence: 0.90, window: '24', background: 'transparent', font: 'system', data_source: 'auto', view: 'collage', view_selector: true, selector_position: 'bottom', names: 'off', names_size: 13, collage_fill: 0.5, size_contrast: 0.5, paper_color: '', paper_color_dark: '', ink_color: '', ink_color_dark: '', paper_texture: 0, audio_boost: 24, live: true }, this._config);
    this._form.hass = this._hass;
  }
}

console.info(
  '%c BIRD CARD %c v' + HABIRD_VERSION + ' ',
  'background:#1a1612;color:#ece8e1;font-weight:700;border-radius:4px 0 0 4px;padding:2px 6px',
  'background:#4a3f31;color:#ece8e1;border-radius:0 4px 4px 0;padding:2px 6px'
);
if (!customElements.get('habird-card')) customElements.define('habird-card', HABirdCard);
if (!customElements.get('habird-card-editor')) customElements.define('habird-card-editor', HABirdCardEditor);
window.customCards = window.customCards || [];
if (!window.customCards.some(function (c) { return c.type === 'habird-card'; })) {
  window.customCards.push({
    type: 'habird-card',
    name: 'Bird Card',
    description: 'Live bird collage from your BirdNET-Go detections, with optional clock and weather.',
    documentationURL: 'https://github.com/adamoberley/HABirdDashboard',
    // HA 2026.6+ entity-picker card suggestions: when the user picks an
    // entity that looks like one of BirdNET-Go's MQTT sensors, offer this
    // card in the picker instead of leaving them to find it by name. {}
    // is a fully valid config (the card auto-discovers every *_scientific_name
    // sensor hass exposes) - no entity-specific config to build here.
    // getEntitySuggestion is just an extra property on the registration
    // object; older HA builds that don't know about it never call it, so
    // its presence can't break them. Guarded in a try/catch anyway since a
    // thrown error here runs inside HA's own picker UI, not this card.
    getEntitySuggestion: function (hass, entityId) {
      try {
        var id = String(entityId || '').toLowerCase();
        if (id.split('.')[0] !== 'sensor') return null;
        var suffixes = ['_scientific_name', '_confidence', '_last_species', '_sound_level'];
        for (var i = 0; i < suffixes.length; i++) {
          if (id.slice(-suffixes[i].length) === suffixes[i]) {
            return { config: { type: 'custom:habird-card' } };
          }
        }
        return null;
      } catch (e) {
        return null;
      }
    },
  });
}
`;

const out = `/* habird-card.js - generated by homeassistant/card/build.js. DO NOT EDIT.
 * Source of truth: homeassistant/www/{apt.js,seasonal.js,styles.css,index.html}. */
(function () {
'use strict';
var HABIRD_TEMPLATE = ${JSON.stringify(template)};
var HABIRD_CSS = ${JSON.stringify(css)};

${masksSrc}
${seasonalSrc}
${i18nSrc}
${app}
${wrapper}
})();
`;

fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, out);
console.log('wrote ' + path.relative(ROOT, OUT) + ' (' + (out.length / 1024 | 0) + ' KB)');
