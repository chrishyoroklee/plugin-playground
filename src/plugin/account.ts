// Accounts: optional, and what saving hangs on.
//
// Everything on the page works signed out. What a visitor does not get signed out is any
// of it kept: the plugins they made, the device they were in the middle of, the lessons
// they finished. Signed in, those three are saved to their account (cloud.ts) and follow
// them to another browser. A strip under the top bar says so until they sign in or close it.
//
// This file is the page's side: the button, the strip, when to save, and what to do with
// what comes back. It never touches Firebase itself; cloud.ts does, and is loaded late.

import type { Kept, Kind, Person, Saved } from './cloud';

type Cloud = typeof import('./cloud');

export interface AccountHost {
  kind(): Kind;
  /** The device on the page, as a share link carries it. */
  encoded(): string;
  name(): string;
  /** Lessons are not the visitor's own work in progress: nothing is drafted while one is open. */
  learning(): boolean;
  /** Put a saved plugin on the page. */
  open(saved: Saved): void;
  /** The account's drafts, at the first sign-in of a visit. */
  drafts(drafts: Kept['drafts']): void;
  /** Finished lessons from the account; returns the list to keep, with any this browser held. */
  learned(done: unknown): string[];
  /** Signed out: forget what the account brought. */
  cleared(): void;
  /** The list of saved plugins changed, or who is signed in did. */
  redraw(): void;
  toast(message: string): void;
}

export interface Account {
  person(): Person | undefined;
  /** False until the browser has said whether anyone is signed in. */
  known(): boolean;
  /** The visitor's saved plugins of one kind. */
  mine(kind: Kind): Saved[];
  /** The saved plugin on the page, if the device was opened from one or saved as one. */
  active(): string | undefined;
  /** The device on the page is no longer that saved plugin: a preset, another tab, a lesson. */
  detach(): void;
  /** Sign in with Google, in a pop-up. */
  signIn(): Promise<boolean>;
  /** Open the account menu, where a visitor signs in with Google or an email. */
  ask(): void;
  signOut(): Promise<void>;
  /** Save the device on the page: over the saved plugin it came from, or as a new one. */
  save(): Promise<void>;
  open(id: string): void;
  remove(id: string): Promise<void>;
  /** The device changed: keep it as the draft, once it has been still for a moment. */
  changed(): void;
  /** A lesson was finished. */
  progressed(done: string[]): void;
}

const DRAFT_AFTER = 4000; // ms a device is still before its draft is written: a dial drag is one write
const CLOSED = 'plugin-playground-signin-closed';

const said = (err: unknown): string => {
  const code = (err as { code?: string })?.code ?? '';
  if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') return '';
  if (code === 'auth/popup-blocked') return 'The browser blocked the sign-in window. Allow pop-ups for this page and try again.';
  if (code === 'auth/unauthorized-domain') return 'Sign-in is not set up for this address yet.';
  if (code === 'permission-denied') return 'The account would not take that. Try signing out and in again.';
  // an email and a password
  if (code === 'auth/invalid-credential' || code === 'auth/wrong-password' || code === 'auth/user-not-found' || code === 'auth/invalid-login-credentials')
    return 'That email and password do not match an account.';
  if (code === 'auth/email-already-in-use') return 'There is already an account with that email. Sign in instead.';
  if (code === 'auth/invalid-email') return 'That does not look like an email address.';
  if (code === 'auth/missing-password') return 'Type a password.';
  if (code === 'auth/weak-password') return 'Use a password of at least 6 characters.';
  if (code === 'auth/too-many-requests') return 'Too many tries. Wait a few minutes and try again.';
  if (code === 'auth/user-disabled') return 'That account has been turned off.';
  return 'That did not reach your account. Check your connection and try again.';
};

export function mountAccount(host: AccountHost): Account {
  const $ = (id: string): HTMLElement => document.getElementById(id)!;
  let cloud: Cloud | undefined;
  let person: Person | undefined;
  let known = false;
  let saved: Saved[] = [];
  let active: string | undefined;
  let draftTimer = 0;
  let drafted = '';
  let firstSeen = true;

  const loading = import('./cloud').then(
    (c) => { cloud = c; c.watch((p) => void seen(p)); },
    () => { $('account').hidden = true; }, // blocked or offline: the page without accounts
  );

  function render(): void {
    const button = $('btn-account');
    button.classList.toggle('is-in', !!person);
    button.setAttribute('aria-label', person ? `Your account, ${person.name || person.email}` : 'Sign in');
    $('account-initial').textContent = person ? (person.name || person.email || '?').trim()[0].toUpperCase() : '';
    $('account-out').hidden = !!person;
    $('account-in').hidden = !person;
    if (person) {
      $('account-name').textContent = person.name || 'Signed in';
      $('account-email').textContent = person.email;
    }
    let closed = false;
    try { closed = sessionStorage.getItem(CLOSED) !== null; } catch { /* no storage: it shows */ }
    $('signin-banner').hidden = !known || !!person || closed;
    host.redraw();
  }

  async function seen(next: Person | undefined): Promise<void> {
    const before = person?.uid;
    person = next;
    known = true;
    if (!next) {
      saved = [];
      active = undefined;
      clearTimeout(draftTimer);
      if (before) host.cleared();
      firstSeen = false;
      render();
      return;
    }
    render();
    if (next.uid === before) return;
    const fresh = firstSeen;
    firstSeen = false;
    try {
      const [kept, list] = await Promise.all([cloud!.load(next.uid), cloud!.plugins(next.uid)]);
      if (person?.uid !== next.uid) return;
      // A plugin saved while this was loading is newer than the list: keep it.
      const byId = new Map(list.map((p) => [p.id, p]));
      for (const p of saved) byId.set(p.id, p);
      saved = [...byId.values()].sort((a, b) => b.updated - a.updated);
      const done = host.learned(kept.learn);
      const had = Array.isArray(kept.learn) ? kept.learn.length : 0;
      if (done.length > had) void cloud!.keepLearn(next.uid, done).catch(() => { /* kept at the next lesson */ });
      // Only a visit that began signed in picks its draft up: signing in part way through
      // must not swap out what the visitor is looking at.
      if (fresh) host.drafts(kept.drafts);
      render();
    } catch (err) {
      const message = said(err);
      if (message) host.toast(message);
    }
  }

  const unloaded = 'Sign-in could not be loaded. Check your connection, or a blocker, and reload.';

  async function signIn(): Promise<boolean> {
    await loading;
    if (!cloud) { host.toast(unloaded); return false; }
    try {
      await cloud.signIn();
      return true;
    } catch (err) {
      const message = said(err);
      if (message) host.toast(message);
      return false;
    }
  }

  function flushDraft(): void {
    clearTimeout(draftTimer);
    if (!person || !cloud || host.learning()) return;
    const s = host.encoded();
    if (s === drafted) return;
    drafted = s;
    void cloud.keepDraft(person.uid, host.kind(), s).catch(() => { drafted = ''; });
  }

  const account: Account = {
    person: () => person,
    known: () => known,
    mine: (kind) => saved.filter((p) => p.kind === kind),
    active: () => active,
    detach() { active = undefined; },
    signIn,
    ask() {
      setOpen(true);
      $('account-signin').focus();
    },
    async signOut() {
      flushDraft();
      await cloud?.signOut();
    },
    async save() {
      if (!person) { account.ask(); return; }
      if (!cloud) return;
      const over = saved.find((p) => p.id === active && p.kind === host.kind());
      try {
        const kept = await cloud.keepPlugin(person.uid, over?.id, { name: host.name().slice(0, 64), kind: host.kind(), s: host.encoded() });
        saved = [kept, ...saved.filter((p) => p.id !== kept.id)];
        active = kept.id;
        host.toast(over ? `Saved “${kept.name}”.` : `Saved “${kept.name}” to your plugins.`);
        host.redraw();
      } catch (err) {
        host.toast(said(err) || 'That was not saved.');
      }
    },
    open(id) {
      const found = saved.find((p) => p.id === id);
      if (!found) return;
      active = id;
      host.open(found);
    },
    async remove(id) {
      if (!person || !cloud) return;
      const found = saved.find((p) => p.id === id);
      try {
        await cloud.dropPlugin(person.uid, id);
        saved = saved.filter((p) => p.id !== id);
        if (active === id) active = undefined;
        if (found) host.toast(`Deleted “${found.name}”.`);
        host.redraw();
      } catch (err) {
        host.toast(said(err) || 'That was not deleted.');
      }
    },
    changed() {
      if (!person) return;
      clearTimeout(draftTimer);
      draftTimer = window.setTimeout(flushDraft, DRAFT_AFTER);
    },
    progressed(done) {
      if (person && cloud) void cloud.keepLearn(person.uid, done).catch(() => host.toast('That lesson was not saved to your account.'));
    },
  };

  // the button: signs in, or opens what a signed-in visitor can do
  const root = $('account');
  const button = $('btn-account');
  const setOpen = (open: boolean): void => {
    root.classList.toggle('open', open);
    button.setAttribute('aria-expanded', String(open));
  };
  button.addEventListener('click', () => setOpen(!root.classList.contains('open')));
  document.addEventListener('pointerdown', (e) => { if (!root.contains(e.target as Node)) setOpen(false); });
  window.addEventListener('keydown', (e) => { if (e.key === 'Escape') setOpen(false); });
  $('account-signin').addEventListener('click', () => { setOpen(false); void signIn(); });
  $('banner-signin').addEventListener('click', () => account.ask());
  $('account-save').addEventListener('click', () => { setOpen(false); void account.save(); });
  $('account-signout').addEventListener('click', () => { setOpen(false); void account.signOut(); });
  $('banner-close').addEventListener('click', () => {
    try { sessionStorage.setItem(CLOSED, '1'); } catch { /* it is closed for now either way */ }
    $('signin-banner').hidden = true;
  });
  // An email and a password: signing in, making an account, or a link to set a new password.
  const form = $('account-form') as HTMLFormElement;
  const email = $('account-email-in') as HTMLInputElement;
  const password = $('account-password') as HTMLInputElement;
  const note = $('account-note');
  const submit = $('account-submit') as HTMLButtonElement;
  let creating = false;
  const tell = (text: string, bad = true): void => {
    note.textContent = text;
    note.classList.toggle('is-bad', bad);
    note.hidden = !text;
  };
  const setCreating = (on: boolean): void => {
    creating = on;
    submit.textContent = on ? 'Create account' : 'Sign in';
    $('account-mode').textContent = on ? 'I have an account' : 'Create an account';
    $('account-forgot').hidden = on;
    password.autocomplete = on ? 'new-password' : 'current-password';
    password.placeholder = on ? 'Password, 6 characters or more' : 'Password';
    tell('');
  };
  $('account-mode').addEventListener('click', () => setCreating(!creating));
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    void (async () => {
      const address = email.value.trim();
      if (!address) { tell('Type your email.'); email.focus(); return; }
      if (!password.value) { tell('Type a password.'); password.focus(); return; }
      await loading;
      if (!cloud) { tell(unloaded); return; }
      submit.disabled = true;
      const made = creating;
      try {
        await cloud.signInWithEmail(address, password.value, made);
        password.value = '';
        setCreating(false);
        setOpen(false);
        host.toast(made ? 'Account made. What you save is kept in it.' : 'Signed in.');
      } catch (err) {
        tell(said(err) || 'That did not work. Try again.');
      } finally {
        submit.disabled = false;
      }
    })();
  });
  $('account-forgot').addEventListener('click', () => {
    void (async () => {
      const address = email.value.trim();
      if (!address) { tell('Type your email above, then choose Forgot password again.'); email.focus(); return; }
      await loading;
      if (!cloud) { tell(unloaded); return; }
      try {
        await cloud.resetPassword(address);
        tell('If that email has an account, a link to set a new password is on its way.', false);
      } catch (err) {
        tell(said(err) || 'That did not work. Try again.');
      }
    })();
  });

  // a tab being left is the last moment to keep what was being edited
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flushDraft(); });

  return account;
}
