// The account's side of the page: Firebase sign-in and the visitor's saved work.
//
// The only file that imports Firebase. account.ts loads it after the page is up, so a
// visitor who never signs in waits for none of it, and a browser that blocks it still
// gets the whole page. Firestore's "lite" build: plain requests, no live connection.
//
//   users/{uid}                 learn: finished lesson ids, drafts: the device being edited, per kind
//   users/{uid}/plugins/{id}    name, kind, s (the device, as a share link carries it), updated
//
// firestore.rules lets a visitor read and write under their own uid and nowhere else.
// The config below is not a secret: it names the project, and the rules guard the data.
// The API key still comes from the build's environment (VITE_FIREBASE_API_KEY, see
// .env.example) rather than the repository, so it can be rotated without a commit. A build
// without it has no accounts: this module throws, and account.ts hides the account button.

import { initializeApp } from 'firebase/app';
import {
  GoogleAuthProvider, createUserWithEmailAndPassword, getAuth, onAuthStateChanged, sendPasswordResetEmail,
  signInWithEmailAndPassword, signInWithPopup, signOut as leave,
} from 'firebase/auth';
import { collection, deleteDoc, doc, getDoc, getDocs, getFirestore, setDoc } from 'firebase/firestore/lite';

const apiKey = import.meta.env.VITE_FIREBASE_API_KEY;
if (!apiKey) throw new Error('No VITE_FIREBASE_API_KEY in this build: accounts are off');

const app = initializeApp({
  apiKey,
  authDomain: 'pluginplayground-6dd67.firebaseapp.com',
  projectId: 'pluginplayground-6dd67',
  storageBucket: 'pluginplayground-6dd67.firebasestorage.app',
  messagingSenderId: '1826259964',
  appId: '1:1826259964:web:dabc3ef331f85f0ad8a879',
});
const auth = getAuth(app);
const db = getFirestore(app);

export interface Person { uid: string; name: string; email: string }
export type Kind = 'effect' | 'instrument';
export interface Saved { id: string; name: string; kind: Kind; s: string; updated: number }
export interface Kept { learn: unknown; drafts: Partial<Record<Kind, string>> }

/** Tell `seen` who is signed in, now and whenever it changes. */
export function watch(seen: (person: Person | undefined) => void): void {
  onAuthStateChanged(auth, (u) => seen(u ? { uid: u.uid, name: u.displayName ?? '', email: u.email ?? '' } : undefined));
}

export async function signIn(): Promise<void> {
  await signInWithPopup(auth, new GoogleAuthProvider());
}

/** An email and a password: an account that has them, or (`create`) a new one. */
export async function signInWithEmail(email: string, password: string, create: boolean): Promise<void> {
  await (create ? createUserWithEmailAndPassword : signInWithEmailAndPassword)(auth, email, password);
}

/** Send a link to set a new password. Firebase says nothing of whether the account exists. */
export const resetPassword = (email: string): Promise<void> => sendPasswordResetEmail(auth, email);

export const signOut = (): Promise<void> => leave(auth);

export async function load(uid: string): Promise<Kept> {
  const data = (await getDoc(doc(db, 'users', uid))).data() ?? {};
  const drafts = (data.drafts ?? {}) as Record<string, unknown>;
  return {
    learn: data.learn,
    drafts: {
      ...(typeof drafts.effect === 'string' ? { effect: drafts.effect } : {}),
      ...(typeof drafts.instrument === 'string' ? { instrument: drafts.instrument } : {}),
    },
  };
}

export const keepLearn = (uid: string, done: string[]): Promise<void> =>
  setDoc(doc(db, 'users', uid), { learn: done, updated: Date.now() }, { merge: true });

export const keepDraft = (uid: string, kind: Kind, s: string): Promise<void> =>
  setDoc(doc(db, 'users', uid), { drafts: { [kind]: s }, updated: Date.now() }, { merge: true });

/** The visitor's saved plugins, the latest first. */
export async function plugins(uid: string): Promise<Saved[]> {
  const found = await getDocs(collection(db, 'users', uid, 'plugins'));
  const out: Saved[] = [];
  for (const d of found.docs) {
    const v = d.data();
    if (typeof v.s !== 'string' || typeof v.name !== 'string') continue;
    out.push({ id: d.id, name: v.name, kind: v.kind === 'instrument' ? 'instrument' : 'effect', s: v.s, updated: Number(v.updated) || 0 });
  }
  return out.sort((a, b) => b.updated - a.updated);
}

/** Save a plugin: over the one with `id`, or as a new one. Returns what was saved. */
export async function keepPlugin(uid: string, id: string | undefined, plugin: { name: string; kind: Kind; s: string }): Promise<Saved> {
  const ref = id ? doc(db, 'users', uid, 'plugins', id) : doc(collection(db, 'users', uid, 'plugins'));
  const saved = { ...plugin, updated: Date.now() };
  await setDoc(ref, saved);
  return { id: ref.id, ...saved };
}

export const dropPlugin = (uid: string, id: string): Promise<void> => deleteDoc(doc(db, 'users', uid, 'plugins', id));
