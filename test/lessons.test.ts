import { describe, expect, it } from 'vitest';
import {
  LESSONS, anyModule, cleanProgress, goalMet, isFinish, lessonDevice, mergeProgress, nextLesson, referencesOf, takeLocalProgress,
  type Goal, type LearnState,
} from '../src/plugin/lessons';
import { normalize, valuesOf, type Settings } from '../src/plugin/model';

const state = (settings: Settings, more: Partial<LearnState> = {}): LearnState => ({
  settings, playing: false, bypassPresses: 0, bypassed: false, ...more,
});

describe('the course', () => {
  it('has unique lesson ids, and every lesson ends on its finish step', () => {
    expect(new Set(LESSONS.map((l) => l.id)).size).toBe(LESSONS.length);
    for (const l of LESSONS) {
      expect(isFinish(l.steps[l.steps.length - 1]), l.id).toBe(true);
      expect(l.steps.filter(isFinish).length, l.id).toBe(1);
    }
  });

  it('names only modules, dials and choices the schema has', () => {
    for (const l of LESSONS) {
      for (const ref of referencesOf(l)) {
        const mod = anyModule(ref.module);
        expect(mod, `${l.id}: ${ref.module}`).toBeDefined();
        if (ref.param) expect(mod!.params.some((p) => p.id === ref.param), `${l.id}: ${ref.module}.${ref.param}`).toBe(true);
        if (ref.option) {
          const opt = mod!.options.find((o) => o.id === ref.option);
          expect(opt, `${l.id}: ${ref.module}.${ref.option}`).toBeDefined();
          expect(opt!.choices.some((c) => c.id === ref.choice), `${l.id}: ${ref.choice}`).toBe(true);
        }
      }
    }
  });

  it('starts each device as written: normalizing changes none of its dials', () => {
    for (const l of LESSONS) {
      const s = lessonDevice(l);
      for (const entry of l.device.chain ?? []) {
        for (const [k, v] of Object.entries(entry.values)) expect(valuesOf(s, entry.module)?.[k], `${l.id}: ${entry.module}.${k}`).toBe(v);
      }
      for (const [mod, sec] of Object.entries(l.device.instrument ?? {})) {
        for (const [k, v] of Object.entries(sec.values)) expect(s.instrument?.[mod]?.values[k], `${l.id}: ${mod}.${k}`).toBe(v);
        for (const [k, v] of Object.entries(sec.options)) expect(s.instrument?.[mod]?.options[k], `${l.id}: ${mod}.${k}`).toBe(v);
      }
    }
  });

  it('asks for dial ranges the dial can reach, and that the device does not already meet', () => {
    for (const l of LESSONS) {
      const start = lessonDevice(l);
      const touched = new Set<string>();
      for (const step of l.steps) {
        const g = step.goal;
        if (g.kind === 'turn') {
          const p = anyModule(g.module)!.params.find((x) => x.id === g.param)!;
          const lo = Math.max(p.min, g.min ?? -Infinity);
          const hi = Math.min(p.max, g.max ?? Infinity);
          expect(lo <= hi, `${l.id}: ${g.module}.${g.param} [${g.min}, ${g.max}] outside [${p.min}, ${p.max}]`).toBe(true);
        }
        if (g.kind === 'turn' || g.kind === 'option') {
          const key = `${g.module}.${g.kind === 'turn' ? g.param : g.option}`;
          // A goal on something an earlier step already moved may start met; one on the
          // untouched device must not, or the step would tick itself off unseen.
          if (!touched.has(key)) expect(goalMet(g, state(start)), `${l.id}: "${step.title}" is met before anything is done`).toBe(false);
          touched.add(key);
        }
        if (g.kind === 'chain') expect(goalMet(g, state(start)), `${l.id}: "${step.title}"`).toBe(false);
        if (g.kind === 'choose') {
          expect(g.answer, `${l.id}: "${step.title}"`).toBeGreaterThanOrEqual(0);
          expect(g.answer).toBeLessThan(g.options.length);
          expect(g.why.length).toBeGreaterThan(0);
        }
      }
    }
  });
});

describe('goals', () => {
  const fuzz = normalize({ chain: [{ module: 'drive', options: { character: 'fuzz' }, values: { amount: 8 } }] });

  it('turn: inside the range, at either edge, and not outside', () => {
    const g: Goal = { kind: 'turn', module: 'drive', param: 'amount', min: 7 };
    expect(goalMet(g, state(fuzz))).toBe(true);
    expect(goalMet({ ...g, min: 8 }, state(fuzz))).toBe(true);
    expect(goalMet({ ...g, min: 8.5 }, state(fuzz))).toBe(false);
    expect(goalMet({ kind: 'turn', module: 'drive', param: 'amount', min: 1, max: 7.9 }, state(fuzz))).toBe(false);
    expect(goalMet({ kind: 'turn', module: 'delay', param: 'time', min: 1 }, state(fuzz))).toBe(false); // not on the device
  });

  it('option: the chosen type, on a module that is on', () => {
    expect(goalMet({ kind: 'option', module: 'drive', option: 'character', choice: 'fuzz' }, state(fuzz))).toBe(true);
    expect(goalMet({ kind: 'option', module: 'drive', option: 'character', choice: 'tube' }, state(fuzz))).toBe(false);
    const off = normalize({ chain: [{ module: 'drive', on: false, options: { character: 'fuzz' } }] });
    expect(goalMet({ kind: 'option', module: 'drive', option: 'character', choice: 'fuzz' }, state(off))).toBe(false);
  });

  it('chain: in order, with others allowed between, and only modules that are on', () => {
    const g: Goal = { kind: 'chain', modules: ['drive', 'delay', 'reverb'] };
    const chain = (...mods: string[]) => normalize({ chain: mods.map((m) => ({ module: m })) });
    expect(goalMet(g, state(chain('drive', 'delay', 'reverb')))).toBe(true);
    expect(goalMet(g, state(chain('drive', 'filter', 'delay', 'chorus', 'reverb')))).toBe(true);
    expect(goalMet(g, state(chain('delay', 'drive', 'reverb')))).toBe(false);
    expect(goalMet(g, state(chain('drive', 'delay')))).toBe(false);
    const off = normalize({ chain: [{ module: 'drive' }, { module: 'delay', on: false }, { module: 'reverb' }] });
    expect(goalMet(g, state(off))).toBe(false);
  });

  it('play, compare, choose and read', () => {
    expect(goalMet({ kind: 'play' }, state(fuzz, { playing: true }))).toBe(true);
    expect(goalMet({ kind: 'play' }, state(fuzz))).toBe(false);
    // Bypass on and off again: heard both, and ended with the effect back on.
    expect(goalMet({ kind: 'compare' }, state(fuzz, { bypassPresses: 2 }))).toBe(true);
    expect(goalMet({ kind: 'compare' }, state(fuzz, { bypassPresses: 1, bypassed: true }))).toBe(false);
    expect(goalMet({ kind: 'compare' }, state(fuzz, { bypassPresses: 3, bypassed: true }))).toBe(false);
    const q: Goal = { kind: 'choose', options: ['a', 'b'], answer: 1, why: 'b' };
    expect(goalMet(q, state(fuzz, { chosen: 1 }))).toBe(true);
    expect(goalMet(q, state(fuzz, { chosen: 0 }))).toBe(false);
    expect(goalMet({ kind: 'read' }, state(fuzz))).toBe(false);
  });

  it('suggests the first lesson not done, and nothing once all are', () => {
    expect(nextLesson({ done: [] })).toBe(LESSONS[0]);
    expect(nextLesson({ done: [LESSONS[0].id] })).toBe(LESSONS[1]);
    expect(nextLesson({ done: LESSONS.map((l) => l.id) })).toBeUndefined();
  });

  it('reads progress from an account: real lessons only, once each', () => {
    const [a, b] = LESSONS.map((l) => l.id);
    expect(cleanProgress([a, 'no-such-lesson', a, 7, b]).done).toEqual([a, b]);
    expect(cleanProgress(undefined).done).toEqual([]);
    expect(cleanProgress('gain').done).toEqual([]);
  });

  it('adds one list of finished lessons to another', () => {
    const [a, b, c] = LESSONS.map((l) => l.id);
    expect(mergeProgress({ done: [b] }, { done: [a, b, c] }).done).toEqual([b, a, c]);
    expect(mergeProgress({ done: [] }, { done: [] }).done).toEqual([]);
  });

  it('takes what an old browser kept once, and leaves nothing behind', () => {
    const held = new Map<string, string>([['plugin-playground-learn', JSON.stringify({ done: [LESSONS[0].id, 'gone'] })]]);
    const storage = { getItem: (k: string) => held.get(k) ?? null, removeItem: (k: string) => void held.delete(k) };
    Object.assign(globalThis, { localStorage: storage });
    try {
      expect(takeLocalProgress().done).toEqual([LESSONS[0].id]);
      expect(held.size).toBe(0);
      expect(takeLocalProgress().done).toEqual([]);
    } finally {
      delete (globalThis as { localStorage?: unknown }).localStorage;
    }
  });
});
