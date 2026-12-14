import { initializeApp, getApps, type FirebaseApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider, type Auth } from 'firebase/auth';
import { getFirestore, type Firestore } from 'firebase/firestore';

export interface FirebaseEnvStatus {
  isConfigured: boolean;
  missingKeys: string[];
  databaseId: string | null;
}

const REQUIRED_ENV_MAP = {
  VITE_FIREBASE_API_KEY: import.meta.env.VITE_FIREBASE_API_KEY as string | undefined,
  VITE_FIREBASE_AUTH_DOMAIN: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN as string | undefined,
  VITE_FIREBASE_PROJECT_ID: import.meta.env.VITE_FIREBASE_PROJECT_ID as string | undefined,
  VITE_FIREBASE_STORAGE_BUCKET: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET as string | undefined,
  VITE_FIREBASE_MESSAGING_SENDER_ID: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID as string | undefined,
  VITE_FIREBASE_APP_ID: import.meta.env.VITE_FIREBASE_APP_ID as string | undefined,
};

export function getFirebaseEnvStatus(): FirebaseEnvStatus {
  const missingKeys = Object.entries(REQUIRED_ENV_MAP)
    .filter(([, value]) => !value || !value.trim())
    .map(([key]) => key);

  const databaseId = (import.meta.env.VITE_FIREBASE_DATABASE_ID as string | undefined)?.trim() || null;

  return {
    isConfigured: missingKeys.length === 0,
    missingKeys,
    databaseId,
  };
}

let cachedApp: FirebaseApp | null = null;
let cachedAuth: Auth | null = null;
let cachedDb: Firestore | null = null;

export function getFirebaseClients(): {
  app: FirebaseApp;
  auth: Auth;
  db: Firestore;
  googleProvider: GoogleAuthProvider;
} | null {
  const status = getFirebaseEnvStatus();
  if (!status.isConfigured) {
    return null;
  }

  if (!cachedApp) {
    const existing = getApps();
    cachedApp =
      existing.length > 0
        ? existing[0]
        : initializeApp({
            apiKey: REQUIRED_ENV_MAP.VITE_FIREBASE_API_KEY,
            authDomain: REQUIRED_ENV_MAP.VITE_FIREBASE_AUTH_DOMAIN,
            projectId: REQUIRED_ENV_MAP.VITE_FIREBASE_PROJECT_ID,
            storageBucket: REQUIRED_ENV_MAP.VITE_FIREBASE_STORAGE_BUCKET,
            messagingSenderId: REQUIRED_ENV_MAP.VITE_FIREBASE_MESSAGING_SENDER_ID,
            appId: REQUIRED_ENV_MAP.VITE_FIREBASE_APP_ID,
          });
  }

  if (!cachedAuth) {
    cachedAuth = getAuth(cachedApp);
  }

  if (!cachedDb) {
    cachedDb = status.databaseId
      ? getFirestore(cachedApp, status.databaseId)
      : getFirestore(cachedApp);
  }

  return {
    app: cachedApp,
    auth: cachedAuth,
    db: cachedDb,
    googleProvider: new GoogleAuthProvider(),
  };
}
