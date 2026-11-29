// Learn: the panel that takes the place of Presets and Customize while a lesson is on.
//
// It shows the course (lessons.ts) as a map, then one lesson a step at a time. The lesson
// works on the real device: the page builds the lesson's device, and this panel watches
// what the learner does to it through LearnHost, ticks off each step's goal, and lights
// up the dial or button the step is about. Progress is kept in this browser.

import {
  LESSONS, goalMet, isFinish, kindOfLesson, loadProgress, nextLesson, saveProgress, spotOf, units,
  type Goal, type Lesson, type Progress, type Step,
} from './lessons';
import { dialIndex, type Settings } from './model';

export interface LearnHost {
  /** Open a lesson's device on the page, with its sound. */
  start(lesson: Lesson): Promise<void>;
  settings(): Settings;
  playing(): boolean;
  bypassed(): boolean;
  setSample(id: string): void;
  /** Open the Download menu. */
  download(): void;
  /** Leave Learn and keep working on this device in the editor. */
  keep(): void;
  editing(): boolean;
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
}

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

/** A step's text: paragraphs on blank lines, **bold**. Built as nodes, never as HTML. */
function prose(text: string): HTMLElement {
  const wrap = el('div', 'learn-prose');
  for (const para of text.split(/\n\s*\n/)) {
    const p = el('p');
    para.split(/\*\*(.+?)\*\*/g).forEach((part, i) => p.append(i % 2 ? el('b', '', part) : document.createTextNode(part)));
    wrap.append(p);
  }
  return wrap;
}

/** What the learner is waiting to do, said as an instruction, for the line under a step. */
function todo(goal: Goal, host: LearnHost): string {
  switch (goal.kind) {
    case 'play': return 'Waiting for sound';
    case 'compare': return host.bypassed() ? 'Now press Bypass again' : 'Press Bypass, then again';
    case 'turn': return 'Turn the lit dial';
    case 'option': return 'Pick the lit type';
    case 'chain': return host.editing() ? 'Use + Effect on the device' : 'Press Edit above the device';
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

export function mountLearn(root: HTMLElement, host: LearnHost): Learn {
  let progress: Progress = loadProgress();
  let lesson: Lesson | undefined;
  let at = 0;
  let met = false;
  let bypassPresses = 0;
  let chosen: number | undefined;
  let settle = 0;

  const step = (): Step | undefined => lesson?.steps[at];

  function check(): boolean {
    const s = step();
    if (!s) return false;
    return goalMet(s.goal, { settings: host.settings(), playing: host.playing(), bypassPresses, bypassed: host.bypassed(), chosen });
  }

  // ── the map ─────────────────────────────────────────────────────────────────

  function showMap(): void {
    lesson = undefined;
    spot();
    root.replaceChildren();
    const head = el('div', 'learn-head');
    head.append(el('h2', '', 'Learn'));
    const count = progress.done.length;
    head.append(el('p', 'muted small', count
      ? `${count} of ${LESSONS.length} lessons done. Each one ends with a plugin you made.`
      : 'Short lessons on how effects and synths work. Each one ends with a plugin you made, ready for your DAW.'));
    const bar = el('div', 'learn-meter');
    bar.style.setProperty('--done', String(count / LESSONS.length));
    head.append(bar);
    root.append(head);

    const next = nextLesson(progress);
    for (const unit of units()) {
      const group = el('section', 'learn-unit');
      group.append(el('h3', '', unit));
      const list = el('ol', 'learn-lessons');
      for (const l of LESSONS.filter((x) => x.unit === unit)) {
        const done = progress.done.includes(l.id);
        const row = button('learn-lesson', '', () => void open(l));
        row.dataset.state = done ? 'done' : l === next ? 'next' : 'todo';
        const mark = el('i', 'learn-mark', done ? '✓' : String(LESSONS.indexOf(l) + 1));
        mark.setAttribute('aria-hidden', 'true');
        const text = el('span');
        text.append(el('b', '', l.title), el('span', '', l.blurb));
        const kind = el('small', 'learn-kind', kindOfLesson(l) === 'instrument' ? 'Synth' : 'Effect');
        row.append(mark, text, kind);
        row.setAttribute('aria-label', `${l.title}: ${l.blurb}${done ? ', done' : ''}`);
        const li = el('li');
        li.append(row);
        list.append(li);
      }
      group.append(list);
      root.append(group);
    }
  }

  // ── a lesson ────────────────────────────────────────────────────────────────

  async function open(l: Lesson): Promise<void> {
    lesson = l;
    at = 0;
    await host.start(l);
    enter();
  }

  function enter(): void {
    met = false;
    bypassPresses = 0;
    chosen = undefined;
    const s = step();
    if (s?.sample) host.setSample(s.sample);
    render();
    // A step can already be met when it opens (the sound was left on, say).
    if (s && s.goal.kind !== 'choose' && check()) pass();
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
    saveProgress(progress);
  }

  function render(): void {
    if (!lesson) return;
    const s = step()!;
    root.replaceChildren();

    const top = el('div', 'learn-top');
    top.append(button('learn-back', '‹ All lessons', showMap));
    root.append(top);

    const head = el('div', 'learn-head');
    head.append(el('small', 'learn-unitname', lesson.unit), el('h2', '', lesson.title));
    const dots = el('div', 'learn-steps');
    dots.setAttribute('role', 'progressbar');
    dots.setAttribute('aria-valuemin', '1');
    dots.setAttribute('aria-valuemax', String(lesson.steps.length));
    dots.setAttribute('aria-valuenow', String(at + 1));
    dots.setAttribute('aria-label', 'Steps');
    lesson.steps.forEach((_, i) => {
      const d = el('i');
      d.dataset.state = i < at || (i === at && met) ? 'done' : i === at ? 'now' : 'todo';
      dots.append(d);
    });
    head.append(dots);
    root.append(head);

    const card = el('section', 'learn-card');
    card.dataset.met = String(met);
    card.append(el('h3', '', s.title), prose(s.body));
    const actions = el('div', 'learn-actions');

    if (isFinish(s)) {
      complete();
      card.classList.add('is-finish');
      card.prepend(el('div', 'learn-badge', `You built ${lesson.makes}`));
      const next = LESSONS[LESSONS.indexOf(lesson) + 1];
      actions.append(button('btn primary', 'Download it', host.download));
      actions.append(button('btn', 'Keep editing it', host.keep));
      if (next) actions.append(button('btn ghost', `Next: ${next.title}`, () => void open(next)));
      else actions.append(button('btn ghost', 'All lessons', showMap));
    } else if (s.goal.kind === 'choose') {
      const goal = s.goal;
      const list = el('div', 'learn-choices');
      list.setAttribute('role', 'group');
      for (const i of order(s, goal.options.length)) {
        const b = button('learn-choice', goal.options[i], () => {
          if (met) return;
          chosen = i;
          if (check()) pass();
          else render();
        });
        if (chosen === i) b.dataset.state = i === goal.answer ? 'right' : 'wrong';
        if (met && i === goal.answer) b.dataset.state = 'right';
        b.disabled = met;
        list.append(b);
      }
      card.append(list);
      if (chosen !== undefined && !met) card.append(el('p', 'learn-try small', 'Not quite. Have another go.'));
      if (met) card.append(prose(goal.why));
      if (met) actions.append(button('btn primary', 'Continue', advance));
    } else if (s.goal.kind === 'read') {
      actions.append(button('btn primary', 'Continue', advance));
    } else {
      const status = el('p', 'learn-status small');
      status.setAttribute('role', 'status');
      status.textContent = met ? 'Done' : todo(s.goal, host);
      card.append(status);
      if (met) actions.append(button('btn primary', 'Continue', advance));
      else actions.append(button('btn ghost learn-skip', 'Skip', () => { met = true; advance(); }));
    }
    card.append(actions);
    root.append(card);
    spot();
    if (met) actions.querySelector<HTMLButtonElement>('.btn.primary')?.focus({ preventScroll: true });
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
  };
}
