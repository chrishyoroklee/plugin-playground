// sitecheck: use the site the way a visitor does, in a real browser, and say what broke.
//
//   node scripts/sitecheck.mjs                         # the built site in dist/, served here, in Chromium
//   node scripts/sitecheck.mjs --browser webkit        # ...or firefox, or all
//   node scripts/sitecheck.mjs --url https://chrishyoroklee.github.io/plugin-playground/
//   node scripts/sitecheck.mjs --quick                 # a handful of presets, not every one
//
// The unit tests hold the pieces. This holds the page: that it loads and starts Python,
// that every preset builds in the browser's engine, that it makes sound, that each
// download is the file it claims to be, that Edit does what its buttons say, that a
// shared link reopens the same device, that a Learn lesson can be done from start to
// end, and that nothing logs an error along the way.
// It needs the network (Pyodide comes from a CDN) and `npx playwright install`. It makes
// no sound: see MUTE.

import { chromium, firefox, webkit } from 'playwright';
import { createServer } from 'node:http';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { deviceIn, installerFileName } from '../src/plugin/stamp.ts';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const flag = (name, fallback) => (args.includes(name) ? args[args.indexOf(name) + 1] : fallback);
const QUICK = args.includes('--quick');
const ENGINES = { chromium, firefox, webkit };
const wanted = flag('--browser', 'chromium');
const browsers = wanted === 'all' ? Object.keys(ENGINES) : [wanted];
const OUT = flag('--out', path.join(ROOT, 'build', 'sitecheck'));

// ── the built site, served from a folder, as GitHub Pages serves it ─────────────

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.mp3': 'audio/mpeg',
  '.whl': 'application/octet-stream', '.md': 'text/markdown', '.png': 'image/png', '.svg': 'image/svg+xml', '.wasm': 'application/wasm' };

const STAND_INS = {
  macos: ['plugin-playground-macos.pkg', 'runtime-macos.pkg'],
  windows: ['plugin-playground-windows-setup.exe', 'runtime-windows.exe'],
  linux: ['plugin-playground-linux.tar.gz', 'runtime-linux.tar.gz'],
};

async function serve() {
  const dist = path.join(ROOT, 'dist');
  if (!existsSync(path.join(dist, 'index.html'))) throw new Error('there is no dist/: run `npm run build` first');
  const server = createServer(async (req, res) => {
    const url = decodeURIComponent(new URL(req.url, 'http://x').pathname).replace(/^\/plugin-playground/, '');
    // With no installers built here, say that they exist and serve the small stand-ins the
    // tests use (test/fixtures), so the Download menu does what it does for a visitor.
    const built = existsSync(path.join(dist, 'downloads', 'index.json'));
    if (url === '/downloads/index.json' && !built) {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ runtime: Object.fromEntries(Object.keys(STAND_INS).map((s) => [s, `downloads/${STAND_INS[s][0]}`])) }));
      return;
    }
    const standIn = Object.values(STAND_INS).find(([name]) => url === `/downloads/${name}`);
    const file = standIn && !built ? path.join(ROOT, 'test', 'fixtures', standIn[1]) : path.join(dist, url.endsWith('/') ? url + 'index.html' : url);
    try {
      const body = await readFile(file);
      res.writeHead(200, { 'content-type': TYPES[path.extname(file)] ?? 'application/octet-stream' });
      res.end(body);
    } catch {
      res.writeHead(404);
      res.end('not found');
    }
  });
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  return { url: `http://127.0.0.1:${server.address().port}/plugin-playground/`, close: () => server.close() };
}

// ── silence ─────────────────────────────────────────────────────────────────────

// Runs in the page before anything of its own. Whatever the page connects to "the
// speakers" is connected to a gain of zero in front of them.
const MUTE = () => {
  const real = Object.getOwnPropertyDescriptor(BaseAudioContext.prototype, 'destination').get;
  const silent = new WeakMap();
  Object.defineProperty(BaseAudioContext.prototype, 'destination', {
    configurable: true,
    get() {
      const out = real.call(this);
      if (typeof OfflineAudioContext !== 'undefined' && this instanceof OfflineAudioContext) return out;
      if (!silent.has(this)) {
        const gate = this.createGain();
        gate.gain.value = 0;
        gate.connect(out);
        silent.set(this, gate);
      }
      return silent.get(this);
    },
  });
  for (const tag of [HTMLAudioElement, HTMLVideoElement]) {
    const play = tag.prototype.play;
    tag.prototype.play = function () { this.muted = true; this.volume = 0; return play.call(this); };
  }
  window.__muted = true;
};

// ── one browser ─────────────────────────────────────────────────────────────────

async function check(name, url) {
  const problems = [];
  const note = (ok, what, detail = '') => {
    console.log(`  ${ok ? 'ok  ' : 'FAIL'}  ${what}${detail ? `  ${detail}` : ''}`);
    if (!ok) problems.push(`${what}${detail ? `: ${detail}` : ''}`);
  };
  // Silent, always. The page is asked to play, and a headless browser still has the
  // machine's speakers: so the browser is muted where it has a switch for that, and in
  // every browser the page's way out to the speakers is swapped for one turned to zero.
  // The checks read the page's own level meter, which sits before the output.
  const launch = name === 'chromium' ? { args: ['--mute-audio', '--autoplay-policy=no-user-gesture-required'] }
    : name === 'firefox' ? { firefoxUserPrefs: { 'media.volume_scale': '0.0', 'media.autoplay.default': 0, 'media.autoplay.blocking_policy': 0 } } : {};
  const browser = await ENGINES[name].launch(launch);
  const context = await browser.newContext({ acceptDownloads: true, viewport: { width: 1400, height: 950 } });
  await context.addInitScript(MUTE);
  if (name === 'chromium') await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  const page = await context.newPage();
  const errors = [];
  const failed = [];
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('response', (r) => { if (r.status() >= 400) failed.push(`${r.status()} ${r.url()}`); });
  const shots = path.join(OUT, name);
  await mkdir(shots, { recursive: true });

  const state = () => page.evaluate(() => document.body.dataset.state);
  const settle = async (timeout = 90000) => {
    await page.waitForTimeout(350);
    await page.waitForFunction(() => ['ready', 'error'].includes(document.body.dataset.state), null, { timeout });
    return state();
  };
  const level = () => page.evaluate(() => Number(getComputedStyle(document.getElementById('meter-l')).getPropertyValue('--level')));
  const loudest = async (ms = 1500) => {
    let top = 0;
    for (let waited = 0; waited < ms; waited += 100) { await page.waitForTimeout(100); top = Math.max(top, await level()); }
    return top;
  };
  const stopEditing = async () => {
    await page.keyboard.press('Escape');
    if (await page.evaluate(() => document.body.classList.contains('is-editing'))) await page.locator('#btn-edit').click();
  };

  // A preset, the way a visitor reaches it: open its plugin in the left panel, then click it.
  const presetRow = (name) => page.locator('#presets .preset').filter({ has: page.locator('b', { hasText: new RegExp(`^${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`) }) }).first();
  const reveal = async (row) => {
    if (await row.isVisible()) return;
    await row.locator('xpath=ancestor::div[contains(@class, "plugin")][1]').locator('.plugin-head').click();
    await settle();
    if (!(await row.isVisible())) await row.locator('xpath=ancestor::div[contains(@class, "plugin")][1]').locator('.plugin-head').click();
  };
  const choose = async (name) => {
    const row = presetRow(name);
    await reveal(row);
    await row.click();
  };
  const presetShown = () => page.evaluate(() => { const s = document.getElementById('preset-pick'); return s.options[s.selectedIndex]?.textContent ?? ''; });

  try {
    // 1. it loads, and Python starts
    const began = Date.now();
    await page.goto(url);
    const first = await settle(240000).catch(() => 'timeout');
    note(first === 'ready', 'the page loads and builds its first device', `${((Date.now() - began) / 1000).toFixed(1)} s`);
    if (first !== 'ready') throw new Error('the page did not start');
    // Not a check of the site: a check that this run cannot be heard, before it presses Play.
    const gain = await page.evaluate(() => {
      if (!window.__muted) return 'the mute did not run';
      const probe = new AudioContext();
      const value = probe.destination.gain ? probe.destination.gain.value : 'not a gain';
      void probe.close();
      return value;
    });
    if (gain !== 0) throw new Error(`this run would be audible (${gain}); stopping before it plays anything`);

    // 1b. the quick tour: it greets a first visit, steps forward and back, closes, is
    // remembered, and Help opens it again. This context is new, so this is a first visit.
    const tourOpen = () => page.evaluate(() => document.getElementById('tour').open);
    const card = () => page.locator('#tour .tour-step:not([hidden]) h2').textContent();
    const greeted = await tourOpen();
    const titles = [];
    const backFirst = await page.locator('#tour-back').isVisible();
    if (greeted) {
      await page.screenshot({ path: path.join(shots, 'tour.png') });
      for (let i = 0; i < 4; i++) {
        titles.push(await card());
        if (i < 3) await page.locator('#tour-next').click();
      }
    }
    const lastButton = greeted ? await page.locator('#tour-next').textContent() : '';
    if (greeted) await page.keyboard.press('ArrowLeft');
    const back = greeted ? await card() : '';
    if (greeted) await page.locator('#tour-skip').click();
    const kept = await page.evaluate(() => localStorage.getItem('plugin-playground-tour'));
    note(greeted && !backFirst && titles.length === 4 && new Set(titles).size === 4 && lastButton === 'Start making' && back === titles[2]
      && !(await tourOpen()) && kept === 'seen', 'the quick tour greets a first visit, steps through four cards, closes and is remembered', titles.join(', '));
    await page.locator('#btn-help').click();
    await page.locator('#btn-tour').click();
    const reopened = await tourOpen() && await card() === titles[0];
    await page.keyboard.press('Escape');
    note(reopened && !(await tourOpen()), 'Help opens the tour again, and Escape closes it');

    // 2. every preset builds, on both tabs. Nothing has been played yet, which is how a
    // visitor first meets the tabs (and where Safari once never switched).
    const lists = {};
    for (const tab of ['effect', 'instrument']) {
      await page.locator(`#mode-${tab}`).click();
      const switched = await page.waitForFunction((id) => document.getElementById(id).getAttribute('aria-selected') === 'true', `mode-${tab}`, { timeout: 15000 })
        .then(() => true, () => false);
      note(switched, `the ${tab === 'effect' ? 'Effect' : 'Instrument'} tab opens before anything has been played`);
      if (!switched) continue;
      await settle();
      const count = await page.locator('#presets .preset').count();
      lists[tab] = await page.locator('#presets .preset b').first().textContent();
      const which = QUICK ? [0, 1, Math.floor(count / 2), count - 2, count - 1] : [...Array(count).keys()];
      const bad = [];
      for (const i of which) {
        const preset = page.locator('#presets .preset').nth(i);
        const title = await preset.locator('b').textContent();
        await reveal(preset);
        await preset.click();
        const s = await settle().catch(() => 'timeout');
        const dials = await page.locator('#device .live-dial').count();
        const shown = await presetShown();
        if (s !== 'ready' || dials < 1 || shown !== title) bad.push(`${title} (${s}, ${dials} dials, menu says "${shown}")`);
        if (await page.locator('#drawer.open').count()) await page.locator('#drawer-close').click();
      }
      note(bad.length === 0, `${which.length} of ${count} ${tab} presets build`, bad.slice(0, 5).join('; '));
    }
    note(lists.effect !== lists.instrument, 'the two tabs list different presets', `${lists.effect} / ${lists.instrument}`);

    // 2b. a category lists plugins, and a plugin's presets are inside it
    await page.locator('#mode-effect').click();
    await settle();
    await page.locator('#sections .section-chip', { hasText: /^EQ$/ }).click();
    const eqPlugins = await page.locator('#presets .plugin:not(.is-rack) .plugin-head b').allTextContents();
    note(eqPlugins.join(',') === 'Three Band EQ,Parametric EQ,Graphic EQ,Tilt EQ', 'EQ lists four plugins, not a dozen presets', eqPlugins.join(', '));
    await page.locator('#presets .plugin[data-plugin="eq"] .plugin-head').click();
    await settle();
    const inside = await page.locator('#presets .plugin[data-plugin="eq"] .preset b').allTextContents();
    const title = await page.locator('#device-title').textContent();
    note(title === 'Three Band EQ' && inside.includes('Smile Curve') && inside.includes('Mid Push'), 'opening a plugin shows its presets inside it', `${title}: ${inside.join(', ')}`);
    const menu = await page.locator('#preset-pick option').allTextContents();
    await page.locator('#preset-pick').selectOption({ label: 'Mid Push' });
    await settle();
    const afterPick = await presetShown();
    await page.locator('#preset-next').click();
    await settle();
    const afterNext = await presetShown();
    await page.locator('#preset-pick').selectOption({ label: 'Default' });
    await settle();
    const flat = await page.evaluate(() => JSON.parse(decodeURIComponent(escape(atob(window.playground.device().replace(/-/g, '+').replace(/_/g, '/'))))).chain.find((e) => e.module === 'eq').values);
    note(menu[0] === 'Default' && afterPick === 'Mid Push' && afterNext !== 'Mid Push' && flat.low === 0 && flat.mid === 0 && flat.high === 0
      && await page.locator('#device-title').textContent() === 'Three Band EQ',
      'the plugin\'s preset menu and arrows change its settings, and Default is flat', `${menu.join(', ')}; then ${afterPick}, ${afterNext}`);
    await page.locator('#sections .section-chip', { hasText: /^All$/ }).click();

    // 3. it makes sound: an effect on its sample, bypassed, and an instrument on a key
    await page.locator('#mode-effect').click();
    await settle();
    await choose('Shoegaze Wall');
    await settle();
    await page.locator('#btn-play').click();
    const wet = await loudest(2500);
    note(wet > 0.05, 'an effect plays its sample', `meter ${wet.toFixed(2)}`);
    await page.locator('#btn-bypass').click();
    const dry = await loudest(1200);
    note(dry > 0.05, 'bypass plays the sample dry', `meter ${dry.toFixed(2)}`);
    await page.locator('#btn-bypass').click();
    await page.locator('#btn-play').click();
    await page.waitForTimeout(300);

    await page.locator('#mode-instrument').click();
    await settle();
    await choose('Saw Lead');
    await settle();
    const key = page.locator('#piano .key').nth(12);
    const box = await key.boundingBox();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height * 0.7);
    await page.mouse.down();
    const played = await loudest(1200);
    await page.mouse.up();
    note(played > 0.05, 'an instrument sounds when a key is pressed', `meter ${played.toFixed(2)}`);
    await page.waitForTimeout(600);

    // 4. the downloads are the files they say they are
    for (const tab of ['effect', 'instrument']) {
      await page.locator(`#mode-${tab}`).click();
      await settle();
      await page.locator('#btn-download').click();
      const [amxd] = await Promise.all([page.waitForEvent('download', { timeout: 60000 }), page.locator('#dl-amxd').click()]);
      const amxdBytes = await readFile(await amxd.path());
      note(amxdBytes.subarray(0, 4).toString('latin1') === 'ampf' && amxdBytes.length > 4000, `${tab}: the Max for Live device downloads`,
        `${amxd.suggestedFilename()}, ${amxdBytes.length} bytes`);
      if (!(await page.locator('#downloads.open').count())) await page.locator('#btn-download').click();
      // The device file alone is under "Have Plugins Playground already?".
      if (!(await page.locator('#dl-more[open]').count())) await page.locator('#dl-more summary').click();
      const [dev] = await Promise.all([page.waitForEvent('download', { timeout: 60000 }), page.locator('#dl-device').click()]);
      const text = (await readFile(await dev.path())).toString('utf8');
      const ok = text.startsWith('ppdevice 1\n') && text.includes(`\nkind ${tab}\n`) && text.includes('\n@end\n') && /\nface \S+/.test(text) && /\nsettings \S+/.test(text);
      note(ok && dev.suggestedFilename().endsWith('.ppdevice'), `${tab}: the plugin's device file downloads`, `${dev.suggestedFilename()}, ${text.length} bytes`);
      // ...with the plugin's presets in it, for the menu in its window, and the programs they need
      const presets = (text.match(/\npreset \d+ /g) ?? []).length;
      const programs = (text.match(/(^|\n)ppdevice 1\n/g) ?? []).length;
      note(presets >= 1 && /\ncurrent -?\d+\n$/.test(text) && /^ppdevice 1\nruntime 4\n/.test(text), `${tab}: the file holds the plugin's presets`,
        `${presets} presets, ${programs} programs`);
      const href = await page.locator('#dl-installer').getAttribute('href');
      note(!!href && /plugin-playground-(macos|windows|linux)/.test(href), `${tab}: Plugins Playground on its own is offered`, href ?? 'no link');
      // The plugin, for each system: its installer with that same device inside it.
      const name = await page.evaluate(() => document.getElementById('name').value);
      for (const [system, label] of [['macos', 'macOS'], ['windows', 'Windows'], ['linux', 'Linux']]) {
        await page.locator('#dl-systems button', { hasText: label }).click();
        const [got] = await Promise.all([page.waitForEvent('download', { timeout: 60000 }), page.locator('#dl-plugin').click()]);
        const bytes = new Uint8Array(await readFile(await got.path()));
        const inside = await deviceIn(system, bytes).catch((e) => `damaged: ${e.message}`);
        note(inside === text && got.suggestedFilename() === installerFileName(system, name),
          `${tab}: the ${label} plugin downloads as one installer, carrying the device`, `${got.suggestedFilename()}, ${bytes.length} bytes`);
      }
      await page.keyboard.press('Escape');
      await page.mouse.click(700, 500);
    }

    // 5. Edit: effects, the EQ, a knob, a dial that turns by itself, colours
    await page.locator('#mode-effect').click();
    await settle();
    await choose('Quarter Echo');
    await settle();
    await page.locator('#btn-edit').click();
    await page.waitForTimeout(200);
    const onDevice = () => page.locator('#device .edit-card.is-effect').count();
    const cardsBefore = await onDevice();
    await page.locator('.edit-add', { hasText: 'Effect' }).click();
    const offered = await page.locator('#dial-pop .edit-option b').allTextContents();
    note(offered.includes('EQ') && offered.includes('Parametric EQ') && offered.includes('Reverb'), 'Edit: + Effect offers what is not on the device', offered.join(', '));
    // a click anywhere else closes the menu, whichever one it is
    await page.mouse.click(8, 8);
    const shutEffect = await page.locator('#dial-pop').isHidden();
    await page.locator('.edit-add', { hasText: 'Look' }).click();
    const lookOpen = await page.locator('#dial-pop').isVisible();
    await page.mouse.click(8, 8);
    note(shutEffect && lookOpen && await page.locator('#dial-pop').isHidden(), 'Edit: a click away closes the + Effect and Look menus');
    await page.locator('.edit-add', { hasText: 'Effect' }).click();
    await page.locator('#dial-pop .edit-option').filter({ has: page.locator('b', { hasText: /^EQ$/ }) }).click();
    await settle();
    const eqDials = await page.locator('#device .dv-widget[data-module="eq"]').count();
    note((await onDevice()) === cardsBefore + 1 && eqDials === 4, 'Edit: the EQ goes on with its four dials', `${eqDials} dials`);

    const cards = page.locator('#device .edit-card.is-effect');
    const grip = await cards.last().locator('.edit-grip').boundingBox();
    const target = await cards.first().boundingBox();
    const orderOf = () => page.locator('#chain .mod.is-on').evaluateAll((els) => els.map((e) => e.dataset.id));
    const before = await orderOf();
    await page.mouse.move(grip.x + grip.width / 2, grip.y + 10);
    await page.mouse.down();
    await page.mouse.move(grip.x - 30, grip.y + 10, { steps: 4 });
    await page.mouse.move(target.x + 4, target.y + 12, { steps: 8 });
    await page.mouse.up();
    await settle();
    const after = await orderOf();
    note(after[0] === before[before.length - 1], 'Edit: dragging an effect moves it', `${before.join(' > ')}  to  ${after.join(' > ')}`);

    await page.locator('#device .dv-widget[data-target="delay.time"]').click();
    await page.locator('#dial-pop .edit-option', { hasText: 'Sweep' }).click();
    await settle();
    note((await page.locator('#device .dv-widget.is-moved').count()) === 1 && (await page.locator('#device .moved-ring').count()) === 1,
      'Edit: a dial set to sweep is marked and shows how far');
    await page.keyboard.press('Escape');
    // the end of that arc is a handle: taken round to the dial's far end, it sweeps further
    const saved = () => page.evaluate(() => JSON.parse(decodeURIComponent(escape(atob(window.playground.device().replace(/-/g, '+').replace(/_/g, '/'))))));
    await page.waitForTimeout(500);
    const farBefore = (await saved()).motion.routes[0].amount;
    const ring = await page.locator('#device .dv-widget[data-target="delay.time"] .moved-ring').boundingBox();
    const gripAt = await page.locator('#device .dv-widget[data-target="delay.time"] .moved-grip').boundingBox();
    await page.mouse.move(gripAt.x + gripAt.width / 2, gripAt.y + gripAt.height / 2);
    await page.mouse.down();
    // the far end of a dial's travel is at half past four: 45 degrees below the horizontal, on the right
    const unit = ring.width / 44;
    await page.mouse.move(ring.x + (22 + 14.4 * Math.SQRT1_2) * unit, ring.y + (25 + 14.4 * Math.SQRT1_2) * unit, { steps: 8 });
    await page.mouse.up();
    await settle();
    await page.waitForTimeout(500);
    const farAfter = (await saved()).motion.routes[0].amount;
    note(farAfter !== farBefore && farAfter > 30 && farAfter < 60 && (await page.locator('#dial-pop:not([hidden]) h2').count()) === 0,
      'Edit: dragging the end of the arc sets how far the dial sweeps', `${farBefore} to ${farAfter}`);

    await page.locator('.edit-add', { hasText: 'Knob' }).click();
    await settle();
    await page.locator('#device .dv-widget[data-target="delay.mix"]').click();
    await settle();
    await page.locator('#device .dv-widget[data-target="eq.high"]').click();
    await settle();
    const linked = await page.locator('#device .dv-widget.is-linked').count();
    await page.locator('.edit-done').click();
    await settle();
    note(linked === 2 && (await page.locator('#device .dv-widget[data-knob]').count()) === 1, 'Edit: a knob of one\'s own links to the dials clicked', `${linked} linked`);

    await page.locator('.edit-add', { hasText: 'Look' }).click();
    await page.locator('.edit-theme', { hasText: 'Midnight' }).click();
    await settle();
    const backdrop = await page.locator('#device .dv-panel').first().evaluate((e) => getComputedStyle(e).backgroundColor);
    note(backdrop === 'rgb(23, 24, 28)', 'Edit: a theme recolours the device', backdrop);
    await page.locator('#device .edit-card.is-effect').first().locator('.edit-x').click();
    await settle();
    note((await onDevice()) === cardsBefore, 'Edit: an effect\'s x takes it off');
    await stopEditing();
    await page.screenshot({ path: path.join(shots, 'edited.png') });

    // 5a. the other kinds of EQ and of reverb: each is its own device with its own picture
    for (const [preset, kind, dials] of [['Parametric Sculpt', 'peq', 10], ['Graphic Curve', 'geq', 6], ['Tilt Bright', 'tilt', 2], ['Bus Glue', 'comp', 6]]) {
      await choose(preset);
      await settle();
      const canvas = page.locator(`#device .dv-graph[data-kind="${kind}"] canvas`);
      const drawn = (await canvas.count()) === 1 && await canvas.evaluate((c) => {
        const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
        let n = 0;
        for (let i = 3; i < d.length; i += 4) if (d[i] > 0) n++;
        return n;
      });
      const count = await page.locator(`#device .dv-widget[data-module="${kind}"]`).count();
      note(drawn > 200 && count === dials, `${preset}: its own picture and ${dials} dials`, `${drawn} pixels, ${count} dials`);
    }
    await choose('Vocal Plate');
    await settle();
    const spaces = page.locator('#device .dv-typeslot[data-kind="reverb"] .dv-types button');
    const reverbPicture = await page.locator('#device .dv-graph[data-kind="reverb"]').count();
    const spaceNames = await spaces.allTextContents();
    await spaces.filter({ hasText: 'Room' }).click();
    await settle();
    const nowRoom = await page.evaluate(() => JSON.parse(decodeURIComponent(escape(atob(window.playground.device().replace(/-/g, '+').replace(/_/g, '/'))))).chain.find((e) => e.module === 'reverb').options.space);
    note(spaceNames.join(',') === 'Room,Hall,Plate' && nowRoom === 'room' && reverbPicture === 0,
      'the reverb is knobs, with its three spaces picked on its card', `${spaceNames.join(', ')}; now ${nowRoom}; ${reverbPicture} pictures`);

    // 5b. pictures: an EQ's curve is there, dragging it turns the dial, and Look can take them away
    await choose('Mid Push');
    await settle();
    const picture = page.locator('#device .dv-graph[data-kind="eq"] canvas');
    const midBefore = await page.locator('#device .live-dial[data-param="EQ Mid"]').getAttribute('aria-valuenow');
    const pb = await picture.boundingBox();
    const inked = pb && await picture.evaluate((c) => {
      const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
      let n = 0;
      for (let i = 3; i < d.length; i += 4) if (d[i] > 0) n++;
      return n;
    });
    note(!!pb && inked > 200, 'a picture is drawn above the EQ\'s dials', `${inked} pixels`);
    if (pb) {
      // the middle dot sits at the Freq dial's frequency and the Mid dial's gain: take it down and to the left
      const handle = await page.evaluate(() => {
        const s = JSON.parse(decodeURIComponent(escape(atob(window.playground.device().replace(/-/g, '+').replace(/_/g, '/')))));
        return s.chain.find((e) => e.module === 'eq').values;
      });
      const hx = pb.x + pb.width * Math.log(handle.freq / 20) / Math.log(1000);
      const hy = pb.y + pb.height / 2 - (handle.mid / 18) * (pb.height / 2 - 3 * pb.height / 70);
      await page.mouse.move(hx, hy);
      await page.mouse.down();
      await page.mouse.move(hx - pb.width * 0.15, pb.y + pb.height * 0.8, { steps: 6 });
      await page.mouse.up();
      await page.waitForTimeout(700);
      const midAfter = Number(await page.locator('#device .live-dial[data-param="EQ Mid"]').getAttribute('aria-valuenow'));
      const saved = await page.evaluate(() => JSON.parse(decodeURIComponent(escape(atob(window.playground.device().replace(/-/g, '+').replace(/_/g, '/'))))).chain.find((e) => e.module === 'eq').values);
      note(midAfter < 0 && Math.abs(saved.mid - midAfter) < 0.01 && saved.freq < handle.freq, 'dragging the picture turns the dials, and is saved',
        `Mid ${midBefore} to ${midAfter.toFixed(1)} dB, Freq ${Math.round(handle.freq)} to ${Math.round(saved.freq)} Hz`);
    }
    // while it plays, what is sounding is drawn behind the curve
    if (pb) {
      const filled = () => picture.evaluate((c) => {
        const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
        let n = 0;
        for (let i = 3; i < d.length; i += 4) if (d[i] > 0) n++;
        return n;
      });
      const silent = await filled();
      await page.locator('#btn-play').click();
      let most = 0;
      for (let i = 0; i < 12; i++) { await page.waitForTimeout(150); most = Math.max(most, await filled()); }
      await page.locator('#btn-play').click();
      await page.waitForTimeout(400);
      note(most > silent * 1.15 && Math.abs((await filled()) - silent) < silent * 0.05, 'while it plays, the spectrum is drawn behind the EQ\'s curve, and goes when it stops',
        `${silent} pixels silent, ${most} playing`);
    }
    // a module's kinds are along the top of its picture
    await choose('Telephone');
    await settle();
    const types = page.locator('#device .dv-graph[data-kind="filter"] .dv-types button');
    const was = await page.locator('#device .dv-graph[data-kind="filter"] .dv-types button[aria-checked="true"]').getAttribute('data-choice');
    const other = was === 'highpass' ? 'lowpass' : 'highpass';
    await page.locator(`#device .dv-graph[data-kind="filter"] .dv-types button[data-choice="${other}"]`).click();
    await settle();
    await page.waitForTimeout(500);
    const mode = (await saved()).chain.find((e) => e.module === 'filter').options.mode;
    note((await types.count()) === 4 && mode === other
      && (await page.locator('#device .dv-graph[data-kind="filter"] .dv-types button[aria-checked="true"]').getAttribute('data-choice')) === other,
      'a picture\'s type buttons change the module\'s kind', `${was} to ${mode}`);

    await page.locator('#btn-edit').click();
    await page.locator('.edit-add', { hasText: 'Look' }).click();
    await page.locator('.edit-look', { hasText: 'Dials only' }).click();
    await settle();
    note((await page.locator('#device .dv-graph').count()) === 0, 'Look: Dials only takes the pictures away');
    await page.locator('.edit-look', { hasText: 'A picture and dials' }).click();
    await settle();
    note((await page.locator('#device .dv-graph').count()) > 0, 'Look: and puts them back');
    await stopEditing();

    // 6. signed out, the address does not keep the device; Copy link makes a link that reopens exactly it
    await page.waitForTimeout(600);
    const plain = await page.evaluate(() => location.href);
    await page.locator('#btn-settings').click();
    await page.locator('#btn-share').click();
    await page.keyboard.press('Escape');
    const link = await page.evaluate(() => location.href);
    const mine = await page.evaluate(() => ({ code: document.getElementById('code').textContent, title: document.getElementById('device-title').textContent }));
    const second = await context.newPage();
    await second.goto(link);
    await second.waitForFunction(() => ['ready', 'error'].includes(document.body.dataset.state), null, { timeout: 240000 });
    const theirs = await second.evaluate(() => ({ code: document.getElementById('code').textContent, title: document.getElementById('device-title').textContent }));
    note(!plain.includes('#s=') && link.includes('#s=') && theirs.code === mine.code && theirs.title === mine.title,
      'signed out, the address keeps no device; Copy link reopens it, script for script', plain);
    // and the page's own address, reloaded, starts over
    await second.goto(link.split('#')[0]);
    await second.waitForFunction(() => ['ready', 'error'].includes(document.body.dataset.state), null, { timeout: 240000 });
    const fresh = await second.evaluate(() => document.getElementById('code').textContent);
    note(fresh !== mine.code, 'signed out, a reload starts over: nothing that was made is kept');
    await second.close();

    // 7. Describe it, the free way: a pasted answer becomes a device
    await page.locator('#tab-build').click();
    await page.locator('#ai-request').fill('a bright slap echo');
    await page.evaluate(() => { document.getElementById('ai-paste-box').open = true; });
    const answer = { name: 'Slap Check', explanation: 'A short bright echo.', synth: [], output_gain: 0, lfo1: { shape: 'sine', rate: 1 }, lfo2: { shape: 'sine', rate: 6 },
      follow_sens: 6, knobs: [], motion: [],
      chain: [{ id: 'delay', options: [{ id: 'style', choice: 'stereo' }], dials: [{ id: 'time', value: 110 }, { id: 'feedback', value: 10 }, { id: 'mix', value: 30 }] },
        { id: 'eq', options: [], dials: [{ id: 'low', value: -2 }, { id: 'mid', value: 0 }, { id: 'freq', value: 1000 }, { id: 'high', value: 5 }] }] };
    await page.locator('#ai-answer').fill(`Here it is:\n\`\`\`json\n${JSON.stringify(answer, null, 1)}\n\`\`\``);
    await page.locator('#ai-apply').click();
    await settle();
    note((await page.locator('#device-title').textContent()) === 'Slap Check' && (await page.locator('#device .live-dial').count()) === 8,
      'Describe it: a pasted answer builds the device', await page.locator('#ai-note').textContent());

    // 8. Learn: the course home, a lesson done the way a learner does it, and back again
    const deviceBefore = await page.locator('#device-title').textContent();
    await page.locator('#mode-learn').click();
    await page.waitForTimeout(300);
    const lessons = await page.locator('.learn-node').count();
    note(lessons === 10 && await page.locator('.main').isHidden() && (await page.locator('.learn-node[data-state="next"] .learn-node-title').textContent()) === 'Gain and decibels',
      'Learn: the course home lists the lessons, with the first one next', `${lessons} lessons`);
    await page.screenshot({ path: path.join(shots, 'learn-home.png') });

    const heading = () => page.locator('.learn-title').textContent();
    const tone = () => page.locator('.learn-foot').getAttribute('data-tone');
    const passed = async () => { await page.waitForSelector('.learn-foot[data-tone="right"]', { timeout: 15000 }).catch(() => {}); return (await tone()) === 'right'; };
    // the action bar's main button, whatever it says: Continue, Check, or Try again
    const proceed = () => page.locator('.learn-foot .chunky.primary, .learn-foot .chunky.good, .learn-foot .chunky.bad').first().click();
    const lit = () => page.locator('.learn-spot');
    const openLesson = async (title) => {
      await page.locator('.learn-node-title', { hasText: new RegExp(`^${title}$`) }).click();
      await page.waitForSelector('.learn-title');
      await settle();
    };
    // A dial turned by dragging it, as a hand does: up to turn it up, down to turn it down.
    // Nothing lit means nothing to turn: the check after it says so, rather than this waiting.
    const drag = async (target, dy) => {
      if (!(await target.count())) return;
      const b = await target.boundingBox();
      await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
      await page.mouse.down();
      await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2 + dy, { steps: 20 });
      await page.mouse.up();
      await page.waitForTimeout(700); // a dial is checked once it has come to rest
    };

    await openLesson('Distortion');
    const opened = (await page.locator('#device-title').textContent()) === 'My First Fuzz' && (await saved()).chain.some((e) => e.module === 'drive' && e.on);
    await proceed(); // reading
    const waiting = await page.locator('.learn-foot .chunky.wide').isDisabled();
    await page.locator('#btn-play').click();
    note(opened && waiting && await passed(), 'Learn: a lesson opens its own device, and a step waits for the learner, then ticks itself off', await heading());
    await proceed();
    const driveLit = await lit().locator('.live-dial[data-param="Distortion Drive"]').count();
    await drag(lit().first(), -260);
    const amount = (await saved()).chain.find((e) => e.module === 'drive').values.amount;
    note(driveLit === 1 && amount >= 7 && await passed(), 'Learn: the step lights the dial it asks for, and turning it far enough passes', `Drive ${amount}`);
    await proceed();
    await page.locator('#btn-bypass').click();
    await page.waitForTimeout(200);
    const once = await tone();
    await page.locator('#btn-bypass').click();
    note(once === 'plain' && await passed() && (await page.locator('#btn-bypass').getAttribute('aria-pressed')) === 'false',
      'Learn: comparing takes Bypass on and off again');
    await proceed();
    await page.locator('.learn-choice', { hasText: 'An echo' }).click();
    await page.locator('.learn-foot .chunky.primary', { hasText: 'Check' }).click();
    const wrong = await tone();
    await proceed(); // Try again
    const rightKey = await page.locator('.learn-choice', { hasText: 'New frequencies' }).getAttribute('data-key');
    await page.keyboard.press(rightKey);
    await page.keyboard.press('Enter');
    note(wrong === 'wrong' && await passed() && (await page.locator('.learn-why').count()) === 1,
      'Learn: a wrong answer says so and can be tried again; the right one, by its number key and Enter, explains why');
    await proceed();
    await lit().locator('button[data-choice="fuzz"]').click();
    await settle();
    note(await passed() && (await saved()).chain.find((e) => e.module === 'drive').options.character === 'fuzz', 'Learn: picking the lit type passes');
    await proceed();
    await drag(lit().first(), 300);
    const toneHz = (await saved()).chain.find((e) => e.module === 'drive').values.tone;
    note(toneHz <= 3000 && await passed(), 'Learn: turning a dial down into its range passes', `Tone ${Math.round(toneHz)} Hz`);
    await proceed();
    const built = await page.locator('.learn-finish .learn-title').textContent().catch(() => '');
    // signed out, progress is not kept: it lasts for the visit and is not written to the browser
    const learnKept = await page.evaluate(() => localStorage.getItem('plugin-playground-learn'));
    await page.locator('.learn-foot .chunky', { hasText: 'Download your plugin' }).click();
    const downloadOpen = await page.locator('#downloads').evaluate((e) => e.classList.contains('open'));
    await page.keyboard.press('Escape');
    note(built === 'You built a fuzz pedal' && learnKept === null && downloadOpen,
      'Learn: the lesson ends with what was built, offers the download, and keeps nothing in the browser signed out', `${built}; kept: ${learnKept}`);
    await page.screenshot({ path: path.join(shots, 'learn-finish.png') });
    await page.locator('.learn-foot .chunky', { hasText: 'Keep editing' }).click();
    await settle();
    note((await page.locator('#mode-effect').getAttribute('aria-selected')) === 'true' && await page.locator('#pane-learn').isHidden()
      && (await page.locator('#device-title').textContent()) === 'My First Fuzz',
      'Learn: Keep editing takes the lesson\'s device into the editor');

    // the chain lesson: Edit, then + Effect
    await page.locator('#mode-learn').click();
    note((await page.locator('.learn-node[data-state="done"] .learn-node-title').allTextContents()).join() === 'Distortion',
      'Learn: the course home marks the lesson done');
    await openLesson('Build a chain');
    await proceed();
    await page.locator('#btn-play').click();
    await passed();
    await proceed();
    const editLit = (await lit().getAttribute('id')) === 'btn-edit';
    await page.locator('#btn-edit').click();
    await page.waitForTimeout(300);
    const addLit = (await lit().textContent()) === '+ Effect';
    await page.locator('.edit-add', { hasText: '+ Effect' }).click();
    // by its name: Chorus says "delay" in its line of help
    await page.locator('#dial-pop .edit-option').filter({ has: page.locator('b', { hasText: /^Delay$/ }) }).click();
    await settle();
    const order = (await saved()).chain.filter((e) => e.on).map((e) => e.module).join(' > ');
    note(editLit && addLit && order === 'drive > delay' && await passed(), 'Learn: a chain step lights Edit, then + Effect, and passes when the effect is on', order);
    await stopEditing();

    // every lesson, start to end: each hands-on step lights one thing, and Skip moves on
    const unlit = [];
    const unfinished = [];
    for (let i = 0; i < lessons; i++) {
      await page.locator('.learn-close').click().catch(() => {});
      const title = await page.locator('.learn-node-title').nth(i).textContent();
      await openLesson(title);
      for (let steps = 0; steps < 16 && !(await page.locator('.learn-finish').count()); steps++) {
        if (await page.locator('.learn-task[data-met="false"]').count()) {
          await page.waitForTimeout(150);
          if ((await lit().count()) !== 1) unlit.push(`${title}: ${await heading()} (${await lit().count()})`);
          await page.locator('.learn-foot .chunky.ghost', { hasText: 'Skip' }).click();
        } else if (await page.locator('.learn-choice:not([disabled])').count() && (await tone()) === 'plain') {
          for (const tile of await page.locator('.learn-choice').all()) {
            await tile.click();
            await page.locator('.learn-foot .chunky.primary', { hasText: 'Check' }).click();
            if ((await tone()) === 'right') break;
            await proceed(); // Try again
          }
          await proceed();
        } else {
          await proceed();
        }
        await page.waitForTimeout(120);
      }
      if (!(await page.locator('.learn-finish').count())) unfinished.push(title);
      await page.locator('.learn-link', { hasText: 'All lessons' }).click();
    }
    note(unlit.length === 0 && unfinished.length === 0, `Learn: all ${lessons} lessons run to the end, every hands-on step lighting one thing`,
      [...unlit, ...unfinished.map((t) => `${t} did not finish`)].slice(0, 4).join('; '));
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(300);
    const learnOverflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    await page.setViewportSize({ width: 1400, height: 950 });
    note(learnOverflow <= 1, 'Learn: at phone width nothing runs off the side', `${learnOverflow} px`);
    await page.locator('#mode-effect').click();
    await settle();
    note((await page.locator('#device-title').textContent()) === 'My First Fuzz' && deviceBefore === 'Slap Check',
      'Learn: leaving it gives back the device that was on the page');

    // 8b. signed out: the strip offers sign-in, the menu has Google and an email, and the
    // browser holds no work (only the tour having been seen, and the theme). Nothing is sent.
    await page.waitForFunction(() => !document.getElementById('signin-banner').hidden, null, { timeout: 30000 }).catch(() => {});
    const strip = await page.locator('#signin-banner').isVisible();
    await page.locator('#banner-signin').click();
    const menuOpen = await page.locator('#account-pop').isVisible();
    const choices = (await page.locator('#account-signin').isVisible()) && (await page.locator('#account-email-in').isVisible()) && (await page.locator('#account-password').isVisible());
    await page.locator('#account-submit').click();
    const empty = await page.locator('#account-note').textContent();
    await page.locator('#account-mode').click();
    const createLabel = await page.locator('#account-submit').textContent();
    const forgotHidden = await page.locator('#account-forgot').isHidden();
    await page.locator('#account-mode').click();
    await page.keyboard.press('Escape');
    const stored = await page.evaluate(() => Object.keys(localStorage).filter((k) => !['plugin-playground-tour', 'plugin-playground-theme'].includes(k)));
    note(strip && menuOpen && choices && empty === 'Type your email.' && createLabel === 'Create account' && forgotHidden && stored.length === 0,
      'signed out: the strip opens a menu with Google and an email, and nothing made is kept in the browser',
      `${empty}; ${createLabel}; kept ${stored.join(', ') || 'nothing'}`);

    // 9. dark mode, and a phone-sized window
    await page.locator('#btn-settings').click();
    await page.locator('#dark-mode').click();
    await page.waitForTimeout(200);
    note((await page.evaluate(() => document.documentElement.dataset.theme)) === 'dark', 'dark mode switches on');
    await page.screenshot({ path: path.join(shots, 'dark.png') });
    await page.locator('#dark-mode').click();
    await page.keyboard.press('Escape');
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(400);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    note(overflow <= 1, 'at phone width nothing runs off the side', `${overflow} px`);
    await page.screenshot({ path: path.join(shots, 'phone.png') });
    await page.setViewportSize({ width: 1400, height: 950 });

    // 10. nothing went wrong quietly
    const quiet = [...new Set(failed)].filter((f) => !/favicon/.test(f));
    note(quiet.length === 0, 'no request failed', quiet.slice(0, 4).join('; '));
    const loud = [...new Set(errors)].filter((e) => !/Failed to load resource/.test(e));
    note(loud.length === 0, 'no error was logged', loud.slice(0, 4).join(' | '));
  } catch (err) {
    note(false, 'the check itself stopped', String(err.message ?? err).split('\n')[0]);
    await page.screenshot({ path: path.join(shots, 'stopped.png') }).catch(() => {});
    if (errors.length) console.log(`        logged: ${[...new Set(errors)].slice(0, 3).join(' | ')}`);
  }
  await browser.close();
  return problems;
}

const given = flag('--url', '');
const local = given ? null : await serve();
const url = given || local.url;
await mkdir(OUT, { recursive: true });
let total = 0;
const report = {};
for (const name of browsers) {
  console.log(`\n${name}  ${url}`);
  report[name] = await check(name, url);
  total += report[name].length;
}
local?.close();
await writeFile(path.join(OUT, 'report.json'), JSON.stringify(report, null, 1));
console.log(total ? `\n${total} problem${total === 1 ? '' : 's'}` : '\nall of it works');
process.exit(total ? 1 : 0);
