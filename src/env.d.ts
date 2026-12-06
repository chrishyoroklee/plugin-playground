// Set by vite.config.ts from package.json.
declare const __APP_VERSION__: string;

interface ImportMetaEnv {
  /** The Firebase web API key, from .env locally and a repository secret in CI. */
  readonly VITE_FIREBASE_API_KEY?: string;
}
