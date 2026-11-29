// Learn: the course home and the lesson player.
//
// With no lesson open, Learn takes the whole page: the course as a path of lessons, unit
// by unit, with the next one opened up to start. A lesson then sits in the side panel
// beside the device it is about, one step at a time: a progress bar along the top, the
// step, and an action bar along the bottom that turns green or red with the feedback.
// The lesson works on the real device: the page builds the lesson's device, and this
// panel watches what the learner does to it through LearnHost, ticks off each step's
// goal, and lights up the dial or button the step is about. Progress lasts as long as the tab, or is kept in the visitor's account if they are signed in.

import {
  LESSONS, goalMet, isFinish, kindOfLesson, nextLesson, spotOf, units,
  type Goal, type Lesson, type Progress, type Step,
} from './lessons';
import { dialIndex, type Settings } from './model';

export interface LearnHost {
  /** Open a lesson's device on the page, with its sound. */
  start(lesson: Lesson): Promise<void>;
  /** Stop the sound: back on the course home, nothing is being listened to. */
  stop(): void;
  settings(): Settings;
  playing(): boolean;
  bypassed(): boolean;
  setSample(id: string): void;
  /** Open the Download menu. */
  download(): void;
  /** Leave Learn and keep working on this device in the editor. */
  keep(): void;
  editing(): boolean;
  /** A lesson was finished: the page keeps the new list, if there is an account to keep it in. */
  progressed(progress: Progress): void;
  device: HTMLElement;
}

export interface Learn {
  /** Something on the page changed: a dial, the chain, play. */
  changed(): void;
  /** The device was drawn again: light up the step's dial on the new one. */
  redrawn(): void;
  bypassPressed(): void;
  showMap(): void;
  /** The lesson under way, if any. */
  current(): Lesson | undefined;
  progress(): Progress;
  /** Progress from the visitor's account, or none on signing out. */
  setProgress(progress: Progress): void;
}

// ── small builders ──────────────────────────────────────────────────────────────

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, className = '', text = ''): HTMLElementTagNameMap[K] => {
  const e = document.createElement(tag);
  if (className) e.className = className;
  if (text) e.textContent = text;
  return e;
};

const button = (className: string, text: string, act: () => void): HTMLButtonElement => {
  const b = el('button', className, text);
  b.type = 'button';
  b.addEventListener('click', act);
  return b;
};

const SVG = 'http://www.w3.org/2000/svg';
/** A line drawing on a 24-unit grid, in the current colour. */
function icon(d: string, size = 24): SVGSVGElement {
  const svg = document.createElementNS(SVG, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', String(size));
  svg.setAttribute('height', String(size));
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS(SVG, 'path');
  path.setAttribute('d', d);
  path.setAttribute('fill', 'none');
  path.setAttribute('stroke', 'currentColor');
  path.setAttribute('stroke-width', '2.2');
  path.setAttribute('stroke-linecap', 'round');
  path.setAttribute('stroke-linejoin', 'round');
  svg.append(path);
  return svg;
}

/** Each lesson's mark: a sketch of what its effect does to a sound. */
const GLYPH: Record<string, string> = {
  gain: 'M4 14v-4M8 17V7M12 20V4M16 17V7M20 14v-4',
  distortion: 'M3 12l3-7h5l2 7 2 7h5l1-7',
  filter: 'M3 8h9c3 0 4 0 5 3l4 10',
  eq: 'M3 15c3 0 4-7 7-7s3 9 6 9c2 0 3-5 5-5',
  delay: 'M4 5v14M9.5 8v8M14.5 10v4M19 11v2',
  reverb: 'M4 12h.01M8 7v10M12 5v14M16 8v8M20 10.5v3',
  compressor: 'M3 3v18h18M3 21l9-9 9-4',
  chain: 'M2 9.5h5v5H2zM9.5 9.5h5v5h-5zM17 9.5h5v5h-5zM7 12h2.5M14.5 12H17',
  oscillator: 'M2 12c2.5-7 5-7 7.5 0s5 7 7.5 0 3-5 5-4',
  shaping: 'M3 19L7 5l4 6h5l5 8',
};
const CHECK = 'M5 12.5l4.5 4.5L19 7';
const CROSS = 'M6 6l12 12M18 6L6 18';
const CLOSE = 'M6 6l12 12M18 6L6 18';
const HAND = 'M8 13V5.5a1.5 1.5 0 013 0V11m0-1.5a1.5 1.5 0 013 0V11m0-1a1.5 1.5 0 013 0v1.5m0 0a1.5 1.5 0 013 0V15a6 6 0 01-6 6h-1.5a6 6 0 01-4.8-2.4L5.2 15.5a1.6 1.6 0 012.5-2';

/** A step's text: paragraphs on blank lines, **bold**. Built as nodes, never as HTML. */
function prose(text: string, className = 'learn-prose'): HTMLElement {
  const wrap = el('div', className);
  for (const para of text.split(/\n\s*\n/)) {
    const p = el('p');
    para.split(/\*\*(.+?)\*\*/g).forEach((part, i) => p.append(i % 2 ? el('b', '', part) : document.createTextNode(part)));
    wrap.append(p);
  }
  return wrap;
}

/** What the learner is waiting to do, said as an instruction, for the "Your turn" box. */
function todo(goal: Goal, host: LearnHost, lesson: Lesson): string {
  switch (goal.kind) {
    case 'play': return kindOfLesson(lesson) === 'instrument' ? 'Play a key, or press play to loop a phrase' : 'Press play below the device';
    case 'compare': return host.bypassed() ? 'Now press Bypass again to bring the effect back' : 'Press Bypass, next to the play button';
    case 'turn': return 'Turn the highlighted dial on the device';
    case 'option': return 'Pick the highlighted type on the device';
    case 'chain': return host.editing() ? 'Press + Effect on the device and pick it' : 'Press Edit, above the device';
    default: return '';
  }
}

/** The order a question's options are shown in: fixed per question, so it is not always the first. */
function order(step: Step, n: number): number[] {
  let seed = [...step.title].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7);
  const idx = [...Array(n).keys()];
  for (let i = n - 1; i > 0; i--) {
    seed = (seed * 1103515245 + 12345) >>> 0;
    const j = seed % (i + 1);
    [idx[i], idx[j]] = [idx[j], idx[i]];
  }
  return idx;
}

const PRAISE = ['Nice!', 'Great work!', 'You got it!', 'Spot on!', 'Exactly!'];

// ── the panel ──────────────────────────────────────────────────────────────────

export function mountLearn(root: HTMLElement, host: LearnHost): Learn {
  let progress: Progress = { done: [] };
  let lesson: Lesson | undefined;
  let at = 0;
  let met = false;
  let bypassPresses = 0;
  /** The option picked and not yet checked, and the one that was checked. */
  let picked: number | undefined;
  let chosen: number | undefined;
  /** Questions in this lesson, and how many were right the first time. */
  let asked = 0;
  let firstTry = 0;
  let missed = false;
  let skipped = 0;
  let settle = 0;
  /** What Enter does in the lesson: the action bar's main button. */
  let primary: HTMLButtonElement | undefined;

  const step = (): Step | undefined => lesson?.steps[at];
  const home = (on: boolean): void => { document.body.classList.toggle('learn-home', on); };

  function check(): boolean {
    const s = step();
    if (!s) return false;
    return goalMet(s.goal, { settings: host.settings(), playing: host.playing(), bypassPresses, bypassed: host.bypassed(), chosen });
  }

  // ── course home ─────────────────────────────────────────────────────────────

  function showMap(): void {
    lesson = undefined;
    primary = undefined;
    clearTimeout(settle);
    spot();
    home(true);
    host.stop();
    root.replaceChildren();
    const page = el('div', 'learn-home-page');

    const done = progress.done.length;
    const hero = el('header', 'learn-hero');
    hero.append(el('h1', '', 'Learn to build plugins'));
    hero.append(el('p', '', 'Short, hands-on lessons on how effects and synths work. You learn on a real device, and every lesson ends with a plugin you made, ready for your DAW.'));
    const stats = el('div', 'learn-stats');
    const stat = (glyph: string, value: string, label: string): HTMLElement => {
      const s = el('div', 'learn-stat');
      const i = el('span', 'learn-stat-icon');
      i.append(icon(glyph, 18));
      const t = el('span');
      t.append(el('b', '', value), el('small', '', label));
      s.append(i, t);
      return s;
    };
    stats.append(
      stat(CHECK, `${done} / ${LESSONS.length}`, 'lessons done'),
      stat(GLYPH.chain, String(done), done === 1 ? 'plugin built' : 'plugins built'),
    );
    hero.append(stats);
    const bar = el('div', 'learn-bar is-big');
    bar.append(el('i'));
    bar.style.setProperty('--done', String(done / LESSONS.length));
    bar.setAttribute('role', 'progressbar');
    bar.setAttribute('aria-label', 'Course progress');
    bar.setAttribute('aria-valuemin', '0');
    bar.setAttribute('aria-valuemax', String(LESSONS.length));
    bar.setAttribute('aria-valuenow', String(done));
    hero.append(bar);
    page.append(hero);

    const next = nextLesson(progress);
    units().forEach((unit, u) => {
      const section = el('section', 'learn-unit');
      section.style.setProperty('--unit', `var(--unit-${u % 5})`);
      const banner = el('div', 'learn-banner');
      const inUnit = LESSONS.filter((x) => x.unit === unit);
      const doneIn = inUnit.filter((l) => progress.done.includes(l.id)).length;
      banner.append(el('small', '', `Unit ${u + 1}`), el('h2', '', unit));
      banner.append(el('span', 'learn-banner-count', `${doneIn} of ${inUnit.length}`));
      section.append(banner);

      const path = el('ol', 'learn-path');
      for (const l of inUnit) {
        const state = progress.done.includes(l.id) ? 'done' : l === next ? 'next' : 'todo';
        const li = el('li', 'learn-node');
        li.dataset.state = state;
        const node = button('learn-node-btn', '', () => void open(l));
        node.append(icon(GLYPH[l.id] ?? GLYPH.gain, 26));
        if (state === 'done') {
          const tick = el('span', 'learn-node-tick');
          tick.append(icon(CHECK, 12));
          node.append(tick);
        }
        node.setAttribute('aria-label', `Lesson ${LESSONS.indexOf(l) + 1}: ${l.title}${state === 'done' ? ', done' : ''}`);
        const text = el('div', 'learn-node-text');
        const title = button('learn-node-title', l.title, () => void open(l));
        title.tabIndex = -1;
        text.append(title, el('span', '', l.blurb));
        if (state === 'next') {
          const card = el('div', 'learn-next');
          card.append(el('span', 'learn-next-makes', `You’ll build ${l.makes}`));
          card.append(button('chunky primary', done ? 'Continue' : 'Start', () => void open(l)));
          text.append(card);
        } else if (state === 'done') {
          text.append(el('span', 'learn-node-made', `Built ${l.makes}`));
        }
        li.append(node, text);
        path.append(li);
      }
      section.append(path);
      page.append(section);
    });
    if (!next) page.append(el('p', 'learn-allDone', 'You have finished the course. Every lesson stays open to do again.'));
    root.append(page);
    root.scrollTop = 0;
  }

  // ── a lesson ────────────────────────────────────────────────────────────────

  async function open(l: Lesson): Promise<void> {
    lesson = l;
    at = 0;
    asked = 0;
    firstTry = 0;
    skipped = 0;
    home(false);
    root.replaceChildren(el('div', 'learn-loading', 'Opening the lesson…'));
    await host.start(l);
    enter();
  }

  function enter(): void {
    met = false;
    bypassPresses = 0;
    picked = undefined;
    chosen = undefined;
    missed = false;
    const s = step();
    if (s?.sample) host.setSample(s.sample);
    if (s?.goal.kind === 'choose') asked++;
    render();
    // A step can already be met when it opens (the sound was left on, say).
    if (s && s.goal.kind !== 'choose' && s.goal.kind !== 'read' && check()) pass();
  }

  function pass(): void {
    if (met) return;
    met = true;
    render();
  }

  function advance(): void {
    if (!lesson) return;
    if (at < lesson.steps.length - 1) { at++; enter(); }
  }

  function complete(): void {
    if (!lesson) return;
    if (!progress.done.includes(lesson.id)) progress = { done: [...progress.done, lesson.id] };
    host.progressed(progress);
  }

  /** The question's Check: right moves on with the reason; wrong says so, and lets them try again. */
  function checkAnswer(): void {
    const s = step();
    if (!s || s.goal.kind !== 'choose' || picked === undefined) return;
    chosen = picked;
    if (check()) {
      if (!missed) firstTry++;
      pass();
    } else {
      missed = true;
      render();
    }
  }

  function render(): void {
    if (!lesson) return;
    const s = step()!;
    primary = undefined;
    root.replaceChildren();
    const player = el('div', 'learn-player');

    // Top: leave, and how far through.
    const top = el('div', 'learn-top');
    const close = button('learn-close', '', showMap);
    close.append(icon(CLOSE, 18));
    close.setAttribute('aria-label', 'Back to all lessons');
    close.title = 'All lessons';
    const bar = el('div', 'learn-bar');
    bar.append(el('i'));
    const through = (at + (met || isFinish(s) ? 1 : 0)) / lesson.steps.length;
    bar.style.setProperty('--done', String(through));
    bar.setAttribute('role', 'progressbar');
    bar.setAttribute('aria-label', `${lesson.title}: step ${at + 1} of ${lesson.steps.length}`);
    bar.setAttribute('aria-valuemin', '0');
    bar.setAttribute('aria-valuemax', String(lesson.steps.length));
    bar.setAttribute('aria-valuenow', String(at + 1));
    top.append(close, bar);
    player.append(top);

    const body = el('div', 'learn-body');
    const foot = el('div', 'learn-foot');

    if (isFinish(s)) {
      complete();
      body.append(finishScreen(lesson, s));
      foot.dataset.tone = 'plain';
      const next = LESSONS[LESSONS.indexOf(lesson) + 1];
      const row = el('div', 'learn-foot-row');
      const dl = button('chunky primary', 'Download your plugin', host.download);
      row.append(button('chunky', 'Keep editing', host.keep), dl);
      primary = dl;
      foot.append(row);
      const after = el('div', 'learn-foot-links');
      if (next) after.append(button('learn-link', `Next lesson: ${next.title} ›`, () => void open(next)));
      after.append(button('learn-link', 'All lessons', showMap));
      foot.append(after);
    } else {
      body.append(el('small', 'learn-kicker', `${lesson.title} · ${at + 1} of ${lesson.steps.length - 1}`));
      body.append(el('h2', 'learn-title', s.title));
      body.append(prose(s.body));
      if (s.goal.kind === 'choose') body.append(choices(s, s.goal));
      else if (s.goal.kind !== 'read') body.append(task(s.goal));
      feedback(s, foot);
    }

    player.append(body, foot);
    root.append(player);
    spot();
    if (met) primary?.focus({ preventScroll: true });
  }

  /** The answer tiles, with the number key each one answers to. */
  function choices(s: Step, goal: Extract<Goal, { kind: 'choose' }>): HTMLElement {
    const list = el('div', 'learn-choices');
    list.setAttribute('role', 'radiogroup');
    list.setAttribute('aria-label', s.title);
    order(s, goal.options.length).forEach((i, n) => {
      const b = button('learn-choice', '', () => {
        if (met) return;
        picked = i;
        chosen = undefined;
        render();
      });
      b.setAttribute('role', 'radio');
      b.setAttribute('aria-checked', String(picked === i));
      b.dataset.key = String(n + 1);
      const key = el('kbd', '', String(n + 1));
      b.append(key, el('span', '', goal.options[i]));
      if (picked === i) b.dataset.state = 'picked';
      if (chosen === i) b.dataset.state = i === goal.answer ? 'right' : 'wrong';
      if (met && i === goal.answer) b.dataset.state = 'right';
      b.disabled = met;
      list.append(b);
    });
    return list;
  }

  /** The "Your turn" box: what to do on the device, and whether it has been done. */
  function task(goal: Goal): HTMLElement {
    const box = el('div', 'learn-task');
    box.dataset.met = String(met);
    const glyph = el('span', 'learn-task-icon');
    glyph.append(icon(met ? CHECK : HAND, 20));
    const text = el('div');
    text.append(el('small', '', met ? 'Done' : 'Your turn'), el('span', '', met ? 'That’s it.' : todo(goal, host, lesson!)));
    text.setAttribute('role', 'status');
    box.append(glyph, text);
    return box;
  }

  /** The action bar: Continue, Check, or the verdict, green or red, with what to do next. */
  function feedback(s: Step, foot: HTMLElement): void {
    const goal = s.goal;
    const verdict = (tone: 'right' | 'wrong', title: string, why?: string): void => {
      foot.dataset.tone = tone;
      const v = el('div', 'learn-verdict');
      const badge = el('span', 'learn-verdict-icon');
      badge.append(icon(tone === 'right' ? CHECK : CROSS, 22));
      const text = el('div');
      text.append(el('b', '', title));
      if (why) text.append(prose(why, 'learn-why'));
      v.append(badge, text);
      v.setAttribute('role', 'alert');
      foot.append(v);
    };
    const row = el('div', 'learn-foot-row');

    if (goal.kind === 'read') {
      foot.dataset.tone = 'plain';
      primary = button('chunky primary wide', 'Continue', advance);
      row.append(primary);
    } else if (goal.kind === 'choose') {
      if (met) {
        verdict('right', PRAISE[(at + asked) % PRAISE.length], goal.why);
        primary = button('chunky good wide', 'Continue', advance);
        row.append(primary);
      } else if (chosen !== undefined) {
        verdict('wrong', 'Not quite', 'Listen again if it helps, then have another go.');
        primary = button('chunky bad wide', 'Try again', () => { picked = undefined; chosen = undefined; render(); });
        row.append(primary);
      } else {
        foot.dataset.tone = 'plain';
        primary = button('chunky primary wide', 'Check', checkAnswer);
        primary.disabled = picked === undefined;
        row.append(primary);
      }
    } else if (met) {
      verdict('right', PRAISE[at % PRAISE.length]);
      primary = button('chunky good wide', 'Continue', advance);
      row.append(primary);
    } else {
      foot.dataset.tone = 'plain';
      row.append(button('chunky ghost', 'Skip', () => { skipped++; met = true; advance(); }));
      const waiting = button('chunky primary wide', 'Continue', () => undefined);
      waiting.disabled = true;
      waiting.title = 'Do the step on the device first';
      row.append(waiting);
    }
    foot.append(row);
  }

  /** The end of a lesson: what was built, and how it went. */
  function finishScreen(l: Lesson, s: Step): HTMLElement {
    const wrap = el('div', 'learn-finish');
    const medal = el('div', 'learn-medal');
    medal.append(icon(GLYPH[l.id] ?? GLYPH.gain, 44));
    for (let i = 0; i < 8; i++) {
      const spark = el('i', 'learn-spark');
      spark.style.setProperty('--a', `${i * 45}deg`);
      medal.append(spark);
    }
    wrap.append(medal);
    wrap.append(el('small', 'learn-kicker', 'Lesson complete'));
    wrap.append(el('h2', 'learn-title', `You built ${l.makes}`));
    wrap.append(prose(s.body));
    const tiles = el('div', 'learn-tiles');
    const tile = (label: string, value: string, tone: string): HTMLElement => {
      const t = el('div', 'learn-tile');
      t.dataset.tone = tone;
      t.append(el('small', '', label), el('b', '', value));
      return t;
    };
    const doing = l.steps.filter((x) => x.goal.kind !== 'read' && x.goal.kind !== 'choose').length;
    tiles.append(
      tile('First try', asked ? `${firstTry} / ${asked}` : '–', 'good'),
      tile('Hands-on', `${doing - skipped} / ${doing}`, 'accent'),
      tile('Plugin', host.settings().name, 'ink'),
    );
    wrap.append(tiles);
    return wrap;
  }

  // ── pointing at things ──────────────────────────────────────────────────────

  /** Light up what the step is about: a dial, a row of type buttons, play, Bypass or Edit. */
  function spot(): void {
    for (const lit of document.querySelectorAll('.learn-spot')) lit.classList.remove('learn-spot');
    const s = step();
    if (!s || met) return;
    const targets: Element[] = [];
    const g = s.goal;
    const where = spotOf(g);
    if (where?.param) {
      const index = dialIndex(host.settings().motion);
      for (const dial of host.device.querySelectorAll<HTMLElement>('.live-dial[data-param]')) {
        const it = index.get((dial.dataset.param ?? '').toLowerCase().replace(/ /g, '_'));
        if (it?.module === where.module && it.param === where.param) targets.push(dial.closest('.dv-widget') ?? dial);
      }
    } else if (where) {
      targets.push(...host.device.querySelectorAll(`.dv-graph[data-kind="${where.module}"] .dv-types, .dv-typeslot[data-kind="${where.module}"]`));
    } else if (g.kind === 'play') {
      const play = document.getElementById(kindOfLesson(lesson!) === 'instrument' ? 'piano' : 'btn-play');
      if (play) targets.push(play);
    } else if (g.kind === 'compare') {
      const b = document.getElementById('btn-bypass');
      if (b) targets.push(b);
    } else if (g.kind === 'chain') {
      const add = host.editing() ? host.device.querySelector('.edit-add') : document.getElementById('btn-edit');
      if (add) targets.push(add);
    }
    for (const t of targets) t.classList.add('learn-spot');
  }

  // Keys, as in a lesson on a phone app: 1 to 4 pick an answer, Enter presses the main button.
  window.addEventListener('keydown', (e) => {
    if (!lesson || !document.body.classList.contains('is-learning') || e.metaKey || e.ctrlKey || e.altKey) return;
    const t = e.target as HTMLElement;
    if (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable) return;
    if (/^[1-4]$/.test(e.key)) {
      const tile = root.querySelector<HTMLButtonElement>(`.learn-choice[data-key="${e.key}"]`);
      if (tile && !tile.disabled) { e.preventDefault(); tile.click(); }
    } else if (e.key === 'Enter' && primary && !primary.disabled && !t.closest('button')) {
      e.preventDefault();
      primary.click();
    }
  });

  return {
    changed() {
      const s = step();
      if (!s || met || s.goal.kind === 'choose' || s.goal.kind === 'read') return;
      // A dial is checked once it comes to rest, so sweeping through the range is not enough.
      clearTimeout(settle);
      const wait = s.goal.kind === 'turn' ? 400 : 0;
      settle = window.setTimeout(() => {
        if (check()) pass();
        else if (s.goal.kind === 'compare' || s.goal.kind === 'chain') render();
      }, wait);
    },
    redrawn() { spot(); },
    bypassPressed() { bypassPresses++; this.changed(); },
    showMap,
    current: () => lesson,
    progress: () => progress,
    setProgress(next) {
      progress = next;
      // the course home counts lessons done: draw it again if it is what is on screen
      if (!lesson && document.body.classList.contains('is-learning')) showMap();
    },
  };
}
