// Learn: the course. Each lesson opens a real device on the page and asks the learner to
// do something to it: press play, turn a dial into a range, pick a type, compare with the
// effect bypassed, add an effect to the chain, or answer a question about what they heard.
// The device they finish with is theirs: it downloads like any other.
//
// This file is data and pure checks only, so it is tested without a browser
// (test/lessons.test.ts holds every lesson to the schema). learn.ts draws it.

import { SCHEMA, kindOf, moduleSpec, normalize, valuesOf, type Kind, type Settings } from './model';

/** What a step asks for. A step is done when its goal is met. */
export type Goal =
  /** Nothing to do but read; the Next button finishes it. */
  | { kind: 'read' }
  /** The sound is on: the play button for an effect, a key or the loop for an instrument. */
  | { kind: 'play' }
  /** Bypass pressed on and off again: the learner heard it with and without. */
  | { kind: 'compare' }
  /** A dial brought into [min, max] and left there. */
  | { kind: 'turn'; module: string; param: string; min?: number; max?: number }
  /** A module's type set to one of its choices (a filter's mode, a reverb's space). */
  | { kind: 'option'; module: string; option: string; choice: string }
  /** These modules switched on, in this order, with anything else allowed between them. */
  | { kind: 'chain'; modules: string[] }
  /** A question. `answer` is the index of the right option. */
  | { kind: 'choose'; options: string[]; answer: number; why: string };

export interface Step {
  title: string;
  /** Plain text. A blank line starts a paragraph; **this** is bold. */
  body: string;
  goal: Goal;
  /** A sound from the library to switch to when the step opens. */
  sample?: string;
}

export interface Lesson {
  id: string;
  unit: string;
  title: string;
  blurb: string;
  /** What the lesson's device becomes when it is downloaded. */
  makes: string;
  device: Partial<Settings>;
  sample: string;
  steps: Step[];
}

const DONE = 'You made it';

/**
 * Every lesson ends on the same step: the device is theirs. learn.ts draws its buttons
 * (download it, keep working on it, next lesson); the text is the lesson's.
 */
const finish = (body: string): Step => ({ title: DONE, body, goal: { kind: 'read' } });

export const LESSONS: Lesson[] = [
  // ── Foundations ─────────────────────────────────────────────────────────────
  {
    id: 'gain',
    unit: 'Foundations',
    title: 'Gain and decibels',
    blurb: 'The one dial every plugin has',
    makes: 'a utility gain plugin',
    sample: 'piano',
    device: { name: 'My Gain', chain: [], output: { gain: 0 } },
    steps: [
      {
        title: 'Every sample, times a number',
        body: 'Digital audio is a long list of numbers, tens of thousands a second, each one how far the speaker should push at that instant.\n\n**Gain** multiplies every one of them by the same number. Bigger than one is louder, smaller is quieter. This device does nothing else.',
        goal: { kind: 'read' },
      },
      { title: 'Listen', body: 'Press play, or Space. The waveform behind the device is what is coming out.', goal: { kind: 'play' } },
      {
        title: 'Turn it down',
        body: 'Gain is counted in **decibels** (dB), because ears hear ratios, not differences. Turn **Gain** down to −12 dB or lower.',
        goal: { kind: 'turn', module: 'output', param: 'gain', max: -12 },
      },
      {
        title: 'What 6 dB means',
        body: 'Each −6 dB roughly halves the numbers. You went down at least 12 dB.',
        goal: {
          kind: 'choose',
          options: ['The wave is about a quarter as tall', 'The pitch went down', 'The sound got shorter'],
          answer: 0,
          why: 'Two halvings: ½ × ½ = ¼. Gain changes how tall the wave is, never how fast it moves, so the pitch and the length stay the same.',
        },
      },
      {
        title: 'Back to unity',
        body: 'At 0 dB the number is exactly one: what comes out is what went in. Bring **Gain** back to between −1 and +1 dB.',
        goal: { kind: 'turn', module: 'output', param: 'gain', min: -1, max: 1 },
      },
      {
        title: 'Why plugins have one',
        body: 'Most effects have an output gain, even ones that are about something else.',
        goal: {
          kind: 'choose',
          options: ['To compare with and without at the same loudness', 'Because louder is always better', 'To change the tempo'],
          answer: 0,
          why: 'Louder sounds better to everyone, for a moment. If an effect makes the sound louder, you cannot tell whether you like the effect or just the volume. Matching levels makes the comparison fair.',
        },
      },
      finish('A gain plugin is the first thing most developers build. Yours is ready: put it on a track in your DAW and it does exactly what you just did here.'),
    ],
  },
  {
    id: 'distortion',
    unit: 'Foundations',
    title: 'Distortion',
    blurb: 'Clipping, and the harmonics it adds',
    makes: 'a fuzz pedal',
    sample: 'electric',
    device: {
      name: 'My First Fuzz',
      chain: [{ module: 'drive', on: true, options: { character: 'soft' }, values: { amount: 1.5, tone: 9000 } }],
      output: { gain: -4.5 },
    },
    steps: [
      {
        title: 'Squashing the top of the wave',
        body: 'Push a signal harder than something can carry and its peaks get flattened. That is **clipping**, and it is what an overdriven amp, a fuzz pedal and a tape machine pushed too hard all do, each with its own shape of flattening.\n\nThe **Amount** dial boosts the signal into the clipper. More boost, more of the wave gets cut off.',
        goal: { kind: 'read' },
      },
      { title: 'Listen', body: 'A clean electric guitar, straight from the pickup. Press play.', goal: { kind: 'play' } },
      {
        title: 'Drive it',
        body: 'Turn **Amount** to 7× or more. The guitar gets louder and rougher, and notes hold on longer, because the quiet tail of each one is boosted up to the same flat ceiling.',
        goal: { kind: 'turn', module: 'drive', param: 'amount', min: 7 },
      },
      {
        title: 'With and without',
        body: 'Press **Bypass** (next to play) to hear the clean guitar, then press it again to bring the distortion back.',
        goal: { kind: 'compare' },
      },
      {
        title: 'What changed',
        body: 'A flattened wave is no longer a smooth curve.',
        goal: {
          kind: 'choose',
          options: ['New frequencies that were not in the guitar', 'Only more bass', 'An echo'],
          answer: 0,
          why: 'Sharp corners in a wave are made of high frequencies. Clipping adds **harmonics**, multiples of the notes being played, which is why distortion sounds brighter and fuller as well as louder.',
        },
      },
      {
        title: 'Fuzz',
        body: 'The types are different shapes of clipping. **Fuzz** clips almost square. Pick it on the card.',
        goal: { kind: 'option', module: 'drive', option: 'character', choice: 'fuzz' },
      },
      {
        title: 'Tame the fizz',
        body: 'All those harmonics reach high up and can sound like a wasp. **Tone** is a low-pass filter after the clipper. Bring it to 3 kHz or below.',
        goal: { kind: 'turn', module: 'drive', param: 'tone', max: 3000 },
      },
      finish('That is a fuzz pedal: gain into a clipper, then a tone filter. Real pedals are built the same way.'),
    ],
  },
  {
    id: 'filter',
    unit: 'Foundations',
    title: 'Filters',
    blurb: 'Keep some frequencies, lose the rest',
    makes: 'a resonant filter',
    sample: 'drums',
    device: {
      name: 'My Filter',
      chain: [{ module: 'filter', on: true, options: { mode: 'lowpass' }, values: { cutoff: 10000, res: 15 } }],
    },
    steps: [
      {
        title: 'Low and high',
        body: 'Every sound is a mix of frequencies: the kick drum low, around 60 Hz, the hi-hat high, above 8 kHz. A **filter** lets some through and turns the rest down.\n\nA **low-pass** keeps what is below its **cutoff**. The picture shows how loud each frequency comes out.',
        goal: { kind: 'read' },
      },
      { title: 'Listen', body: 'A live drum kit. Press play.', goal: { kind: 'play' } },
      {
        title: 'Close it',
        body: 'Drag **Cutoff** down to 400 Hz or below, on the dial or by dragging the dot on the picture. It sounds like the party next door.',
        goal: { kind: 'turn', module: 'filter', param: 'cutoff', max: 400 },
      },
      {
        title: 'What is left',
        body: 'Low-pass at 400 Hz.',
        goal: {
          kind: 'choose',
          options: ['The hi-hat', 'The kick drum', 'Both, equally'],
          answer: 1,
          why: 'The kick lives far below 400 Hz, so it passes. The hi-hat lives far above, so it is turned down. A wall does the same: that is why you hear the neighbours’ bass and not their singer.',
        },
      },
      {
        title: 'The other way round',
        body: 'Pick **HP**, high-pass, on the card. Now the cutoff is a floor: the kick goes thin, the hats stay.',
        goal: { kind: 'option', module: 'filter', option: 'mode', choice: 'highpass' },
      },
      {
        title: 'Resonance',
        body: '**Res** feeds a little of the filter’s output back into it, so frequencies right at the cutoff ring. Turn it to 70% or more and sweep the cutoff: that whistle is the sound of every acid bassline.',
        goal: { kind: 'turn', module: 'filter', param: 'res', min: 70 },
      },
      finish('A resonant filter, the building block of nearly every synth and half the effects you own.'),
    ],
  },
  {
    id: 'eq',
    unit: 'Foundations',
    title: 'EQ',
    blurb: 'Filters that boost and cut',
    makes: 'a three-band EQ',
    sample: 'vocals',
    device: { name: 'My EQ', chain: [{ module: 'eq', on: true, options: {}, values: { low: 0, mid: 0, freq: 1000, high: 0 } }] },
    steps: [
      {
        title: 'Tone controls',
        body: 'An **EQ** is filters that turn a band of frequencies up or down instead of off. The bass and treble knobs on a stereo are one. This one has three bands: low, mid (around **Freq**) and high.',
        goal: { kind: 'read' },
      },
      { title: 'Listen', body: 'A voice, on its own. Press play.', goal: { kind: 'play' } },
      { title: 'Weight', body: 'Boost **Low** by 6 dB or more. Chest and body.', goal: { kind: 'turn', module: 'eq', param: 'low', min: 6 } },
      { title: 'Air', body: 'Boost **High** by 4 dB or more. Breath and sparkle.', goal: { kind: 'turn', module: 'eq', param: 'high', min: 4 } },
      {
        title: 'Scoop',
        body: 'Set **Freq** near 400 Hz and cut **Mid** by 6 dB or more. Engineers call the band around there “mud”.',
        goal: { kind: 'turn', module: 'eq', param: 'mid', max: -6 },
      },
      {
        title: 'Muddy mix',
        body: 'A mix sounds thick and unclear.',
        goal: {
          kind: 'choose',
          options: ['Boost everything above 5 kHz', 'Cut a little around 200 to 500 Hz', 'Turn the whole track up'],
          answer: 1,
          why: 'Most instruments pile up in the low mids. A small cut there clears space; boosting highs only adds hiss to the mud, and turning it up makes the mud louder. Cut before you boost.',
        },
      },
      finish('Your own EQ, with your curve saved in it.'),
    ],
  },

  // ── Time ────────────────────────────────────────────────────────────────────
  {
    id: 'delay',
    unit: 'Time',
    title: 'Delay',
    blurb: 'Memory, and feeding it back',
    makes: 'a ping-pong delay',
    sample: 'clicks',
    device: {
      name: 'My Delay',
      chain: [{ module: 'delay', on: true, options: { style: 'stereo' }, values: { time: 120, feedback: 0, mix: 45 } }],
    },
    steps: [
      {
        title: 'A recording that plays back late',
        body: 'A **delay** keeps the last second or so of sound in memory and plays it back **Time** milliseconds later, mixed in with the original.',
        goal: { kind: 'read' },
      },
      { title: 'Listen', body: 'One click every half second (500 ms), so each echo is easy to hear. Press play.', goal: { kind: 'play' } },
      {
        title: 'Halfway',
        body: 'Set **Time** to about 250 ms (between 235 and 265). Now each echo lands exactly between two clicks: the rhythm doubles.',
        goal: { kind: 'turn', module: 'delay', param: 'time', min: 235, max: 265 },
      },
      {
        title: 'Feedback',
        body: 'One echo is one copy. **Feedback** sends the echo back into the delay, so it echoes again, a little quieter each time. Turn it to 60% or more and count the repeats.',
        goal: { kind: 'turn', module: 'delay', param: 'feedback', min: 60 },
      },
      {
        title: 'Why it stops at 90%',
        body: 'Feedback is how loud each echo is next to the one before.',
        goal: {
          kind: 'choose',
          options: ['At 100% the echoes would never die away, and could build up', 'Above 90% the delay would run out of memory', 'It is only a design choice'],
          answer: 0,
          why: 'Each repeat is the last one times the feedback. Below 100% that shrinks to silence; at 100% it never ends, and with new sound piling in it grows until it is too loud. Safe limits like this are part of designing a plugin.',
        },
      },
      {
        title: 'Left, right',
        body: 'Pick **Ping-pong** on the card: the echoes bounce between the speakers. Headphones help.',
        goal: { kind: 'option', module: 'delay', option: 'style', choice: 'pingpong' },
      },
      {
        title: 'On music',
        body: 'A plucked arpeggio now. Set **Mix** between 20 and 40%: echoes behind the notes, not on top of them.',
        sample: 'arpeggio',
        goal: { kind: 'turn', module: 'delay', param: 'mix', min: 20, max: 40 },
      },
      finish('A ping-pong delay with feedback and a mix: the same three dials every delay plugin starts from.'),
    ],
  },
  {
    id: 'reverb',
    unit: 'Time',
    title: 'Reverb',
    blurb: 'Thousands of echoes make a room',
    makes: 'a hall reverb',
    sample: 'clicks',
    device: {
      name: 'My Reverb',
      chain: [{ module: 'reverb', on: true, options: { space: 'room' }, values: { size: 30, damp: 8000, mix: 40 } }],
    },
    steps: [
      {
        title: 'Echoes too close to count',
        body: 'Clap in a hall and the sound bounces off every wall, again and again, thousands of times. The echoes arrive so close together that they blur into one fading tail. A **reverb** builds that tail out of short delays feeding each other.',
        goal: { kind: 'read' },
      },
      { title: 'Listen', body: 'Clicks again, so you can hear each tail on its own. Press play.', goal: { kind: 'play' } },
      { title: 'A bigger room', body: 'Turn **Size** to 80% or more. The tail gets longer.', goal: { kind: 'turn', module: 'reverb', param: 'size', min: 80 } },
      { title: 'Hall', body: 'Pick **Hall** on the card. A different arrangement of the same delays.', goal: { kind: 'option', module: 'reverb', option: 'space', choice: 'hall' } },
      {
        title: 'Soft walls',
        body: 'Curtains, people and air soak up high frequencies first, so a real tail gets darker as it fades. **Damp** is a low-pass inside the reverb. Bring it to 2.5 kHz or below.',
        goal: { kind: 'turn', module: 'reverb', param: 'damp', max: 2500 },
      },
      {
        title: 'Delay or reverb',
        body: 'You have now built both.',
        goal: {
          kind: 'choose',
          options: ['They are unrelated effects', 'Both are delayed copies; a reverb’s are too dense to hear one by one', 'A reverb is a delay with the feedback at 100%'],
          answer: 1,
          why: 'Same idea, different density. A few copies spread out you hear as echoes; thousands packed together you hear as space.',
        },
      },
      {
        title: 'In a mix',
        body: 'A voice now. Too much reverb pushes it far away. Set **Mix** between 15 and 30%.',
        sample: 'vocals',
        goal: { kind: 'turn', module: 'reverb', param: 'mix', min: 15, max: 30 },
      },
      finish('A hall reverb, with your size, your damping and your mix.'),
    ],
  },

  // ── Dynamics ────────────────────────────────────────────────────────────────
  {
    id: 'compressor',
    unit: 'Dynamics',
    title: 'Compression',
    blurb: 'Turning down the loud parts, automatically',
    makes: 'a drum compressor',
    sample: 'drums',
    device: {
      name: 'My Compressor',
      chain: [{ module: 'comp', on: true, options: {}, values: { thresh: 0, ratio: 2, attack: 10, release: 150, makeup: 0, mix: 100 } }],
    },
    steps: [
      {
        title: 'A hand on the fader',
        body: 'A **compressor** listens to how loud the sound is. When it goes over the **threshold**, it turns it down; under the threshold, it leaves it alone. The picture plots level in against level out.',
        goal: { kind: 'read' },
      },
      { title: 'Listen', body: 'Drums. Press play.', goal: { kind: 'play' } },
      { title: 'Threshold', body: 'Lower **Thresh** to −24 dB or below, so the hits cross it.', goal: { kind: 'turn', module: 'comp', param: 'thresh', max: -24 } },
      { title: 'Ratio', body: 'Raise **Ratio** to 8 or more. The line on the picture bends flatter above the threshold.', goal: { kind: 'turn', module: 'comp', param: 'ratio', min: 8 } },
      {
        title: 'Reading a ratio',
        body: 'The ratio says how much gets through above the threshold.',
        goal: {
          kind: 'choose',
          options: ['4 dB over goes in, 1 dB over comes out', 'It is 4 times louder', 'It cuts every sound by 4 dB'],
          answer: 0,
          why: '4:1 means the part above the threshold is shrunk to a quarter. Under the threshold nothing changes, which is what makes compression different from just turning it down.',
        },
      },
      {
        title: 'Make it up',
        body: 'Compression made the peaks quieter. Raise **Makeup** to 6 dB or more: the loud hits are back where they were, and the quiet ghost notes and room are louder than before. That is the punch.',
        goal: { kind: 'turn', module: 'comp', param: 'makeup', min: 6 },
      },
      finish('A compressor tuned for drums. Compare it with Bypass at the same loudness before you trust it.'),
    ],
  },

  // ── Signal flow ─────────────────────────────────────────────────────────────
  {
    id: 'chain',
    unit: 'Signal flow',
    title: 'Build a chain',
    blurb: 'Order matters',
    makes: 'a guitar rig',
    sample: 'riff',
    device: {
      name: 'My Rig',
      chain: [{ module: 'drive', on: true, options: { character: 'tube' }, values: { amount: 4, tone: 5000 } }],
      output: { gain: -4 },
    },
    steps: [
      {
        title: 'One after another',
        body: 'Real plugins are rarely one effect. They are a **chain**: the output of one is the input of the next. On this device the sound goes from the top card to the bottom.',
        goal: { kind: 'read' },
      },
      { title: 'Listen', body: 'A guitar riff through a tube drive. Press play.', goal: { kind: 'play' } },
      {
        title: 'Add a delay',
        body: 'Press **Edit** above the device, then **+ Effect**, and add a **Delay**. It goes after the drive.',
        goal: { kind: 'chain', modules: ['drive', 'delay'] },
      },
      {
        title: 'Which way round',
        body: 'Drive then delay is the classic order.',
        goal: {
          kind: 'choose',
          options: ['It does not matter', 'Drive first: each echo is a copy of the distorted note', 'Delay first is always better'],
          answer: 1,
          why: 'With drive first, the echoes are clean copies of a distorted guitar. With delay first, the echoes pile up and get distorted together, which smears into mush. Effects are not interchangeable: the order is part of the design.',
        },
      },
      {
        title: 'A room to play in',
        body: 'Add a **Reverb** at the end of the chain, after the delay.',
        goal: { kind: 'chain', modules: ['drive', 'delay', 'reverb'] },
      },
      finish('Three effects in a row, in an order you chose for a reason. That is a rig, and it downloads as one plugin.'),
    ],
  },

  // ── Synths ──────────────────────────────────────────────────────────────────
  {
    id: 'oscillator',
    unit: 'Synths',
    title: 'Oscillators',
    blurb: 'Where a synth’s sound comes from',
    makes: 'a detuned saw synth',
    sample: 'piano',
    device: {
      kind: 'instrument',
      name: 'My First Synth',
      instrument: {
        osc: { options: { wave: 'sine', second: 'unison', voices: '8' }, values: { detune: 0, blend: 0 } },
        tone: { options: {}, values: { cutoff: 10000, res: 0, env: 0 } },
        env: { options: {}, values: { attack: 5, decay: 300, sustain: 80, release: 300 } },
      },
      chain: [],
      output: { gain: -6 },
    },
    steps: [
      {
        title: 'No input',
        body: 'An effect changes sound that comes in. A synth has nothing coming in: an **oscillator** makes a wave from nothing, repeating as many times a second as the note you play.',
        goal: { kind: 'read' },
      },
      {
        title: 'Play a note',
        body: 'Click the keyboard under the device, or press the letters printed on its keys (A, S, D…). This is a **sine**: one frequency, nothing else. Pure and plain.',
        goal: { kind: 'play' },
      },
      {
        title: 'Saw',
        body: 'Pick **Saw** on the oscillator. A sawtooth wave holds every harmonic of the note at once. Bright and buzzy.',
        goal: { kind: 'option', module: 'osc', option: 'wave', choice: 'saw' },
      },
      {
        title: 'Square',
        body: 'Now **Square**. Only the odd harmonics: hollow, like a clarinet.',
        goal: { kind: 'option', module: 'osc', option: 'wave', choice: 'square' },
      },
      {
        title: 'Most harmonics',
        body: 'Sine, square, saw.',
        goal: {
          kind: 'choose',
          options: ['Sine', 'Square', 'Saw'],
          answer: 2,
          why: 'Saw has every harmonic, square every other one, sine none but the note itself. More harmonics, brighter sound, and more for a filter to carve away later.',
        },
      },
      {
        title: 'Thicker',
        body: 'Back to **Saw**, then raise **Blend** to 50% or more to bring in the second oscillator, and **Detune** to 15 or more. Two waves slightly out of tune drift against each other: the sound gets wide and alive.',
        goal: { kind: 'turn', module: 'osc', param: 'detune', min: 15 },
      },
      finish('A detuned saw synth, the start of most leads and pads you have heard.'),
    ],
  },
  {
    id: 'shaping',
    unit: 'Synths',
    title: 'Filter and envelope',
    blurb: 'Shaping a note over time',
    makes: 'a plucky pad synth',
    sample: 'piano',
    device: {
      kind: 'instrument',
      name: 'My Pad',
      instrument: {
        osc: { options: { wave: 'saw', second: 'unison', voices: '8' }, values: { detune: 12, blend: 50 } },
        tone: { options: {}, values: { cutoff: 10000, res: 10, env: 0 } },
        env: { options: {}, values: { attack: 5, decay: 300, sustain: 80, release: 200 } },
      },
      chain: [],
      output: { gain: -6 },
    },
    steps: [
      {
        title: 'Start rich, carve away',
        body: 'Most synths are **subtractive**: a bright oscillator, then a filter that takes harmonics away. Press play to loop a phrase, or play the keys.',
        goal: { kind: 'play' },
      },
      { title: 'Close the filter', body: 'Bring **Cutoff** down to 600 Hz or below. The saw goes soft and round.', goal: { kind: 'turn', module: 'tone', param: 'cutoff', max: 600 } },
      {
        title: 'Envelope on the filter',
        body: 'An **envelope** is a shape that runs once per note. **Env** lets it open the filter at the start of each note and close it again. Raise it to 60% or more: every note now plucks.',
        goal: { kind: 'turn', module: 'tone', param: 'env', min: 60 },
      },
      {
        title: 'Slow start',
        body: '**Attack** is how long a note takes to reach full volume. Raise it to 800 ms or more: the notes swell in like strings.',
        goal: { kind: 'turn', module: 'env', param: 'attack', min: 800 },
      },
      {
        title: 'Let it ring',
        body: '**Release** is how long a note fades after the key is let go. Raise it to 1.5 seconds or more.',
        goal: { kind: 'turn', module: 'env', param: 'release', min: 1500 },
      },
      {
        title: 'A, D, S, R',
        body: 'The envelope has four stages: attack, decay, sustain and release.',
        goal: {
          kind: 'choose',
          options: ['Attack', 'Sustain', 'Release'],
          answer: 2,
          why: 'Release starts when you let go. Sustain is a level, not a time: how loud the note stays while the key is held.',
        },
      },
      finish('A pad: a filtered saw that swells in and rings out. Play it from your DAW with a MIDI keyboard.'),
    ],
  },
];

export const lessonById = (id: string): Lesson | undefined => LESSONS.find((l) => l.id === id);
export const kindOfLesson = (l: Lesson): Kind => kindOf(l.device);
export const units = (): string[] => [...new Set(LESSONS.map((l) => l.unit))];
export const isFinish = (step: Step): boolean => step.title === DONE;

/** A fresh copy of a lesson's device, complete, ready to be built. */
export function lessonDevice(l: Lesson): Settings {
  return normalize(structuredClone(l.device));
}

/** What the page tells a step about itself. */
export interface LearnState {
  settings: Settings;
  /** The sound is on. */
  playing: boolean;
  /** How many times Bypass was pressed since the step opened. */
  bypassPresses: number;
  /** Bypass is on now. */
  bypassed: boolean;
  /** The option picked for a question, if one was. */
  chosen?: number;
}

/** Whether a step's goal is met. A read step never is by itself: its Next button finishes it. */
export function goalMet(goal: Goal, st: LearnState): boolean {
  switch (goal.kind) {
    case 'read':
      return false;
    case 'play':
      return st.playing;
    case 'compare':
      return st.bypassPresses >= 2 && !st.bypassed;
    case 'turn': {
      // An effect that is in the chain but switched off is not being heard.
      const entry = st.settings.chain.find((e) => e.module === goal.module);
      if (entry && !entry.on) return false;
      const v = valuesOf(st.settings, goal.module)?.[goal.param];
      if (v === undefined) return false;
      return (goal.min === undefined || v >= goal.min - 1e-6) && (goal.max === undefined || v <= goal.max + 1e-6);
    }
    case 'option': {
      const options = st.settings.instrument?.[goal.module]?.options ?? st.settings.chain.find((e) => e.module === goal.module && e.on)?.options;
      return options?.[goal.option] === goal.choice;
    }
    case 'chain': {
      const order = st.settings.chain.filter((e) => e.on).map((e) => e.module);
      let at = -1;
      for (const m of goal.modules) {
        at = order.indexOf(m, at + 1);
        if (at < 0) return false;
      }
      return true;
    }
    case 'choose':
      return st.chosen === goal.answer;
  }
}

/** A dial a step points at, as "module.param", to light up on the device. */
export function spotOf(goal: Goal): { module: string; param?: string } | undefined {
  if (goal.kind === 'turn') return { module: goal.module, param: goal.param };
  if (goal.kind === 'option') return { module: goal.module };
  return undefined;
}

/** Every module and dial a lesson names, so a test can hold the course to the schema. */
export function referencesOf(l: Lesson): { module: string; param?: string; option?: string; choice?: string }[] {
  const out: { module: string; param?: string; option?: string; choice?: string }[] = [];
  for (const s of l.steps) {
    const g = s.goal;
    if (g.kind === 'turn') out.push({ module: g.module, param: g.param });
    if (g.kind === 'option') out.push({ module: g.module, option: g.option, choice: g.choice });
    if (g.kind === 'chain') for (const m of g.modules) out.push({ module: m });
  }
  return out;
}

/** The spec of a module a lesson can name: an effect, a synth section, or the output. */
export function anyModule(id: string): { params: { id: string; min: number; max: number }[]; options: { id: string; choices: { id: string }[] }[] } | undefined {
  if (id === SCHEMA.output.id) return { params: SCHEMA.output.params, options: [] };
  return moduleSpec(id) ?? SCHEMA.instrument.modules.find((m) => m.id === id);
}

// ── progress ──────────────────────────────────────────────────────────────────

const KEY = 'plugin-playground-learn';

export interface Progress {
  /** Lesson ids finished, in the order they were. */
  done: string[];
}

/** A list of finished lessons from anywhere (an account, an old browser): only real lessons, once each. */
export function cleanProgress(done: unknown): Progress {
  const ids = Array.isArray(done) ? done.filter((id): id is string => typeof id === 'string' && !!lessonById(id)) : [];
  return { done: [...new Set(ids)] };
}

/** Two lists of finished lessons as one: the first's order, then what only the second has. */
export function mergeProgress(a: Progress, b: Progress): Progress {
  return cleanProgress([...a.done, ...b.done]);
}

/**
 * Progress this browser kept before there were accounts. Read at a sign-in, where it is
 * added to the account, and then removed: progress is saved in an account and nowhere else.
 */
export function takeLocalProgress(): Progress {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Progress>;
    localStorage.removeItem(KEY);
    return cleanProgress(raw.done);
  } catch {
    return { done: [] };
  }
}

/** The lesson to suggest: the first not yet finished, in course order. */
export function nextLesson(p: Progress): Lesson | undefined {
  return LESSONS.find((l) => !p.done.includes(l.id));
}
