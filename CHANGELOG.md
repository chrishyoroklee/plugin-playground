# Changelog

## Unreleased

- **New**: an About tab beside Learn, Effect and Instrument: what we believe and who we
  are, with a button back to making a plugin. On a phone it is under Help, as About us.
- **Changed**: the site is at <https://pluginsplayground.com/>. The old address sends you there.
- **Changed**: the name is now Plugins Playground: the site, the installers, the app (Plugins
  Playground.app or .exe), the runtime, and the maker a DAW lists the plugins under. On
  macOS the installer takes out an older Plugin Playground.app, if it is ours. What a DAW
  knows a plugin by is unchanged (its id, the Audio Unit code), so plugins installed
  before are the same plugins.
- **New**: optional accounts. Everything works signed out, and nothing is kept between
  visits. Signed in with Google, the plugins you save are listed under My plugins, the
  device you were editing is picked up on your next visit, and your Learn progress follows
  you to any browser. Sign in with Google, or with an email and a password (with a new
  account and a forgotten password from the same menu). A strip under the top bar says so
  until you sign in or close it. Kept in Firebase (Auth and Firestore), under the
  visitor's own account only: see `firestore.rules`, published with
  `firebase deploy --only firestore:rules`.
- **Changed**: the address no longer carries the device while you work, so signed out a
  reload starts over. Copy link (Settings) still makes a link that opens the exact device,
  and a link you opened stays in the address until you change the device.
- **Changed**: the chosen preset is a plain filled row, without a coloured bar down its
  left side or a line down the left of an open plugin's presets.
- **Changed**: Learn progress is no longer written to the browser. Signed out it lasts for
  the visit; what a browser held from before is added to the account at the first sign-in.
- **Tests**: the site check (`scripts/sitecheck.mjs`) uses Learn as a learner would: a
  lesson start to end (play, dials dragged, Bypass, a wrong answer then the right one by
  its key, a type picked, the finish, progress kept, Keep editing), the chain lesson
  through Edit, every lesson run to its end with one thing lit per step, phone width, and
  the device given back on leaving. It now runs in CI (`sitecheck.yml`), in Chromium with
  `--quick`, on every push to main and every pull request.
- **Changed**: Help is three numbered steps, the quick tour, and two sections that open
  (how close it is to Max, and privacy), with a card to report a problem. The Edit menus
  have larger names and a line of help each. The stage is a dotted canvas. The tour's
  headings are larger. On a phone, Edit and the view sit on one row under the name, the
  stage is shorter, and the transport fits on one line.
- **Fixed**: while Python was starting, the words saying so were hidden behind the empty
  device frame; only a spinner showed. They are shown now, and the frame waits for a device.
- **Changed**: the page's look. Words are in the sans and in sentence case, with the mono
  kept for numbers, code and the device itself; tabs show the chosen one raised, not filled
  black; buttons stand on an edge they press down onto, and Download is in the accent; the
  effect filters are one row that scrolls; preset lists, chain cards and the download menu
  have bolder names and more room. The device is drawn as before.
- **Fixed**: in Edit, a menu for a module's type lay over the type buttons on its card. The
  buttons are the way to pick it; the synth's other menus now sit below them.
- **New**: Learn, a third tab beside Effect and Instrument. Ten short lessons, from gain to
  a synth's envelope, each on a real device: the step lights up the dial or button it is
  about and ticks itself off when you have done it, with a question now and then. Every
  lesson ends with the plugin you made, to download or keep editing. Progress stays in
  this browser.
- **Fixed**: an effect plugin was offered only on stereo tracks, so Logic Pro did not list it
  on an audio track, which is mono when it is made. Effects now take mono in and out, and
  mono in with stereo out, as well as stereo. Instruments are unchanged.

## 0.1.0 beta 1

The first public beta. Everything below is new.

### Making a device

- **Effects**: twelve plugins in categories (filter; Three Band, Parametric, Graphic and
  Tilt EQ; compressor; distortion; bitcrusher; chorus and flanger; tremolo; delay; and a
  reverb that is a room, a hall or a plate), racks of several in a row, and 100 presets.
  Each plugin holds its presets; pick one from its list or the menu on its header.
- **Instrument**: a polyphonic synth with 41 presets, played from the on-screen keyboard,
  the computer keyboard, a MIDI keyboard or a looping phrase.
- **Edit**: add, remove and reorder effects, pick each one's type, add knobs of your own
  that turn several dials at once, and make any dial turn by itself (an LFO, or the
  input's level).
- **Describe it**: a device from a sentence, with your own Anthropic key, or free with
  any chatbot by copying a prompt and pasting the answer back.
- **Listen** on a library of sounds, including dry electric guitar for distortion and
  fuzz, or on your own audio file. Pictures above the dials show EQ curves, filters, the
  compressor and the synth's waves as they sound.
- A **link** opens exactly the device you had.
- A **quick tour** greets a first visit: four short cards, each with a small animation,
  that can be skipped. Help shows it again.

### Taking it away

- **Max for Live**: an `.amxd` for Ableton Live, with every dial a Live parameter.
- **Plugin**: one installer, named after your device, for macOS (`.pkg`: Audio Unit,
  VST3 and CLAP), Windows (setup `.exe`: VST3 and CLAP) or Linux (`.tar.gz`: VST3 and
  CLAP). It installs Plugin Playground and makes your device into a plugin with its
  presets. On macOS the plugin opens with the same face as the page, and a preset menu.
- **Build it yourself**: the settings as JSON, and the command that compiles them into a
  plugin of its own.

### Checked

- Every preset builds in Chromium, Firefox and WebKit, and its sound is measured.
- The effects match a Max 9 render to the last bit for the filter, the distortions, the
  delay, the flanger and the reverb.
- On Linux, macOS and Windows, CI makes every preset into a plugin, loads it, compares
  it with the device it came from, installs the page's installer with no window, and
  runs clap-validator, pluginval and (macOS) auval.
- A crafted device file or a name shared by another maker's plugin cannot crash a DAW or
  replace that plugin.

### Known limits

- The installers are not signed, so macOS asks you to choose Open Anyway and Windows to
  choose Run anyway, for each download.
- The plugin's own window and preset menu are on macOS only. On Windows and Linux the
  DAW shows its own sliders.
- Nobody has yet loaded the plugins in a DAW by hand, or clicked through the Windows and
  Linux installers. Please tell us how it goes.
