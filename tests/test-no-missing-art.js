// Only images that exist are requested: cached art only when a habird sensor
// reports it, and the embedded placeholder for a species with no art.
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const fs = require('fs');
const { JSDOM } = require('jsdom');
const CARD = fs.readFileSync(ROOT + '/dist/habird-card.js', 'utf8');

const dom = new JSDOM('<!doctype html><html><body></body></html>', {
  url: 'http://ha.local:8123/lovelace/birds', runScripts: 'outside-only', pretendToBeVisual: true,
});
const { window } = dom;
const errors = [];
window.addEventListener('error', e => errors.push((e.error && e.error.stack) || e.message));

const summary = [
  { scientific_name: 'Calypte anna', common_name: "Anna's Hummingbird", count: 500, first_heard: '2026-01-02 08:00:00', last_heard: '2026-06-10 13:55:00', max_confidence: 0.99 },
  { scientific_name: 'Avis fictitia', common_name: 'Unillustrated Bird', count: 9, first_heard: '2026-06-01 09:00:00', last_heard: '2026-06-10 08:20:00', max_confidence: 0.71 },
];
const daily = summary.map(s => ({ ...s, hourly_counts: Array(24).fill(1), latest_heard: '13:55:00' }));
window.fetch = (url) => {
  const p = String(url).replace('http://ha.local:8080', '');
  const ok = (b) => Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(JSON.parse(JSON.stringify(b))) });
  if (p.startsWith('/api/v2/analytics/species/summary')) return ok(summary);
  if (p.startsWith('/api/v2/analytics/species/daily')) return ok(daily);
  if (p.includes('/analytics/')) return ok({ data: [] });
  if (p.includes('/detections')) return ok({ data: [] });
  return Promise.resolve({ ok: false, status: 404, json: () => Promise.reject(404) });
};
window.Audio = class { addEventListener(){} load(){} play(){return Promise.resolve();} pause(){} };
Object.defineProperty(window.HTMLElement.prototype, 'clientWidth', { get() { return this.id === 'collage' ? 1200 : 300; } });
Object.defineProperty(window.HTMLElement.prototype, 'clientHeight', { get() { return this.id === 'collage' ? 800 : 100; } });
window.HTMLCanvasElement.prototype.getContext = () => null;
window.ResizeObserver = class { observe(){} disconnect(){} };

window.eval(CARD);

const hass = {
  themes: { darkMode: true },
  states: {
    'weather.forecast_home': { state: 'partlycloudy', attributes: { temperature: 64.2, temperature_unit: '°F' } },
    'sensor.hour_1': { state: 'x', attributes: { art_url: 'https://ha.example/local/community/habird_cache/art/calypte-anna.png' } },
    'sun.sun': { attributes: { next_rising: '2026-06-11T05:42:00Z', next_setting: '2026-06-10T20:31:00Z' } },
  },
};

const card = window.document.createElement('habird-card');
card.setConfig({ clock: true, weather: true, corner: 'top-left', sit_confidence: 0.96 });
card.hass = hass;
window.document.body.appendChild(card);

setTimeout(() => {
  const assert = require('assert');
  try {
    const root = card.shadowRoot;
    const src = (sel) => root.querySelector(sel).getAttribute('src');
    for (const box of ['.gtile', '.bird-card']) {
      assert.strictEqual(src(box + '[data-sci="Calypte anna"] img'),
        '/local/community/habird_cache/art/calypte-anna.png', box + ' cached art');
      assert.ok(src(box + '[data-sci="Avis fictitia"] img').startsWith('data:image/webp;base64,'),
        box + ' placeholder');
    }
    const all = [...root.querySelectorAll('img')].map((i) => i.getAttribute('src') || '');
    assert.ok(!all.some((u) => u.includes('avis-fictitia')), 'no request for missing art: ' + all);
    // A cached copy that fails to load steps down to the illustration, then stops.
    const img = root.querySelector('.gtile[data-sci="Calypte anna"] img');
    img.onerror();
    assert.ok(img.getAttribute('src').includes('illustrations/calypte-anna.png'), 'illustration');
    img.onerror();
    assert.ok(img.getAttribute('src').startsWith('data:'), 'placeholder after failures');
    assert.deepStrictEqual(errors, [], 'errors: ' + errors.join('; '));
    console.log('NO-MISSING-ART TEST PASSED');
    process.exit(0);
  } catch (e) { console.error('FAIL:', e.message); process.exit(1); }
}, 2000);
