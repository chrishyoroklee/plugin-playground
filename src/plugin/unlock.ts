// Sound on a phone. Two things a desktop browser never does:
//
// An iPhone with its ringer switch on silent mutes a page's Web Audio, as it mutes a
// game's sound effects, while still playing a video's sound. Saying that this page is
// "playback" puts it with the video. Safari 16.4 and later; older ones keep the mute.
//
// A browser lets audio start only inside a tap, and for a finger the tap is the lift, not
// the touch: a pointerdown from a mouse counts and one from a finger does not. A piano key
// plays on pointerdown, so a first touch on a key asked for sound too early and got none.
// The lift that follows does count, so it asks again.

type Session = { type: string };

export function soundOnPhones(ctx: AudioContext, wanted: () => boolean): void {
  const session = (navigator as Navigator & { audioSession?: Session }).audioSession;
  if (session) {
    try { session.type = 'playback'; } catch { /* a browser that will not say: nothing lost */ }
  }
  // Also what brings the sound back after a phone call or another app took it away.
  const wake = (): void => {
    if (wanted() && ctx.state !== 'running') void ctx.resume().catch(() => { /* the next tap tries again */ });
  };
  for (const type of ['pointerup', 'touchend', 'click', 'keydown']) document.addEventListener(type, wake, true);
}
