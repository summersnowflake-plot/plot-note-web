// Firebase初期化。設定値は import.meta.env の VITE_FIREBASE_* から読む。
// 必須値が未設定の場合は null を返し、アプリはゲストモードのみで動作する。

import { FirebaseApp, initializeApp } from 'firebase/app';
import { Auth, GoogleAuthProvider, getAuth } from 'firebase/auth';
import { Firestore, getFirestore } from 'firebase/firestore';

export interface FirebaseServices {
  app: FirebaseApp;
  auth: Auth;
  db: Firestore;
  googleProvider: GoogleAuthProvider;
}

const env = import.meta.env;

export const firebaseConfigured = Boolean(
  env.VITE_FIREBASE_API_KEY &&
    env.VITE_FIREBASE_AUTH_DOMAIN &&
    env.VITE_FIREBASE_PROJECT_ID &&
    env.VITE_FIREBASE_APP_ID &&
    env.VITE_FIREBASE_DATABASE_ID,
);

let services: FirebaseServices | null = null;

export function getFirebase(): FirebaseServices | null {
  if (!firebaseConfigured) return null;
  if (services) return services;
  const app = initializeApp({
    apiKey: env.VITE_FIREBASE_API_KEY,
    authDomain: env.VITE_FIREBASE_AUTH_DOMAIN,
    projectId: env.VITE_FIREBASE_PROJECT_ID,
    storageBucket: env.VITE_FIREBASE_STORAGE_BUCKET || undefined,
    messagingSenderId: env.VITE_FIREBASE_MESSAGING_SENDER_ID || undefined,
    appId: env.VITE_FIREBASE_APP_ID,
  });
  services = {
    app,
    auth: getAuth(app),
    // 名前付きデータベース（Android版と同じ databaseId）
    db: getFirestore(app, env.VITE_FIREBASE_DATABASE_ID as string),
    googleProvider: new GoogleAuthProvider(),
  };
  return services;
}
