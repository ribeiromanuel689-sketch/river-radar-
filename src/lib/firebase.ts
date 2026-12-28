import type { Auth, User, UserCredential } from 'firebase/auth';

const FIREBASE_SESSION_HINT_KEY = 'rr_firebase_session_v1';

// In-memory opaque session token fallback when running inside cross-site preview iframes
let memorySessionToken: string | null = null;
type FirebaseAuthModule = typeof import('firebase/auth');

let authInstance: Auth | null = null;
let authModuleCache: FirebaseAuthModule | null = null;
let authInitPromise: Promise<Auth> | null = null;
const authListeners = new Set<(user: User | null) => void>();

export function hasFirebaseSessionHint(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return localStorage.getItem(FIREBASE_SESSION_HINT_KEY) === '1';
  } catch {
    return false;
  }
}

export function setFirebaseSessionHint(active: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    if (active) {
      localStorage.setItem(FIREBASE_SESSION_HINT_KEY, '1');
    } else {
      localStorage.removeItem(FIREBASE_SESSION_HINT_KEY);
    }
  } catch {
    // Ignore storage quota errors
  }
}

async function ensureFirebaseAuth(): Promise<Auth> {
  if (authInstance && authModuleCache) return authInstance;
  if (!authInitPromise) {
    authInitPromise = (async () => {
      const [{ initializeApp, getApps, getApp }, authMod, configModule] =
        await Promise.all([
          import('firebase/app'),
          import('firebase/auth'),
          import('../../firebase-applet-config.json'),
        ]);
      const firebaseConfig = configModule.default;
      const app = getApps().length ? getApp() : initializeApp(firebaseConfig);
      const auth = authMod.getAuth(app);
      authModuleCache = authMod;
      authInstance = auth;
      authMod.onAuthStateChanged(auth, (user) => {
        setFirebaseSessionHint(Boolean(user));
        for (const listener of authListeners) {
          listener(user);
        }
      });
      return auth;
    })().catch((err) => {
      authInitPromise = null;
      throw err;
    });
  }
  return authInitPromise;
}

export function preloadFirebaseAuth(): void {
  if (typeof window === 'undefined') return;
  if (authInstance && authModuleCache) return;
  void ensureFirebaseAuth().catch(() => {
    // Ignore speculative preload errors; real click handler will retry and report
  });
}

export function subscribeFirebaseAuthState(listener: (user: User | null) => void): () => void {
  authListeners.add(listener);

  if (authInstance) {
    void authInstance.authStateReady().then(() => {
      if (authListeners.has(listener) && authInstance) {
        listener(authInstance.currentUser);
      }
    });
  } else if (hasFirebaseSessionHint()) {
    void ensureFirebaseAuth().catch(() => {
      if (authListeners.has(listener) && !authInstance) {
        listener(null);
      }
    });
  } else {
    queueMicrotask(() => {
      if (authListeners.has(listener) && !authInstance) {
        listener(null);
      }
    });
  }

  return () => {
    authListeners.delete(listener);
  };
}

export async function signInWithGoogle(): Promise<UserCredential> {
  try {
    // Fast synchronous path when preloaded so mobile/desktop browsers preserve the popup user gesture
    if (authInstance && authModuleCache) {
      const provider = new authModuleCache.GoogleAuthProvider();
      provider.setCustomParameters({ prompt: 'select_account' });
      const credential = await authModuleCache.signInWithPopup(authInstance, provider);
      setFirebaseSessionHint(true);
      return credential;
    }

    const auth = await ensureFirebaseAuth();
    const authMod = authModuleCache ?? (await import('firebase/auth'));
    authModuleCache = authMod;
    const provider = new authMod.GoogleAuthProvider();
    provider.setCustomParameters({ prompt: 'select_account' });
    const credential = await authMod.signInWithPopup(auth, provider);
    setFirebaseSessionHint(true);
    return credential;
  } catch (err) {
    setFirebaseSessionHint(false);
    throw err;
  }
}

export function setInMemorySessionToken(token: string | null) {
  memorySessionToken = token;
}

export function getInMemorySessionToken(): string | null {
  return memorySessionToken;
}

export async function getActiveAuthToken(skipInitIfNoHint = false): Promise<string | null> {
  if (authInstance) {
    await authInstance.authStateReady();
    if (authInstance.currentUser) {
      return authInstance.currentUser.getIdToken();
    }
  } else if (!skipInitIfNoHint && hasFirebaseSessionHint()) {
    const auth = await ensureFirebaseAuth();
    await auth.authStateReady();
    if (auth.currentUser) {
      return auth.currentUser.getIdToken();
    }
  }
  return memorySessionToken;
}

export async function logOut(): Promise<void> {
  const hadFirebase = Boolean(authInstance) || hasFirebaseSessionHint();
  memorySessionToken = null;
  setFirebaseSessionHint(false);
  try {
    await fetch('/api/auth/logout', {
      method: 'POST',
      credentials: 'include',
      headers: { 'X-Requested-With': 'RiverRadar' },
    });
  } catch {
    // Best-effort server session revocation
  }
  if (hadFirebase) {
    try {
      const [auth, { signOut }] = await Promise.all([
        ensureFirebaseAuth(),
        import('firebase/auth'),
      ]);
      await signOut(auth);
    } catch {
      // Ignore Firebase sign-out cleanup errors
    }
  }
}

export async function authFetch(input: string, init: RequestInit = {}): Promise<Response> {
  const token = await getActiveAuthToken(false);
  const headers = new Headers(init.headers);
  headers.set('X-Requested-With', 'RiverRadar');

  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }

  if (typeof init.body === 'string' && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  return fetch(input, { ...init, headers, credentials: 'include' });
}

export async function optionalAuthFetch(
  input: string,
  init: RequestInit = {},
  skipAuthWait = false,
): Promise<Response> {
  const token = await getActiveAuthToken(skipAuthWait);
  const headers = new Headers(init.headers);
  headers.set('X-Requested-With', 'RiverRadar');

  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }

  if (typeof init.body === 'string' && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  return fetch(input, { ...init, headers, credentials: 'include' });
}
