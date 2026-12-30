import fs from 'node:fs';
import path from 'node:path';
import admin from 'firebase-admin';
import { env } from './env';

let initialized = false;
let initError: string | null = null;

function initFirebaseAdmin(): void {
  if (admin.apps.length > 0) {
    initialized = true;
    return;
  }

  try {
    if (env.serviceAccountPath) {
      const resolved = path.resolve(process.cwd(), env.serviceAccountPath);
      if (fs.existsSync(resolved)) {
        const serviceAccount = JSON.parse(fs.readFileSync(resolved, 'utf8'));
        admin.initializeApp({
          credential: admin.credential.cert(serviceAccount),
          databaseURL: env.firebaseDatabaseUrl || undefined,
          projectId: serviceAccount.project_id || env.firebaseProjectId,
        });
        initialized = true;
        return;
      }
    }

    if (env.firebaseClientEmail && env.firebasePrivateKey) {
      admin.initializeApp({
        credential: admin.credential.cert({
          projectId: env.firebaseProjectId,
          clientEmail: env.firebaseClientEmail,
          privateKey: env.firebasePrivateKey,
        }),
        databaseURL: env.firebaseDatabaseUrl || undefined,
      });
      initialized = true;
      return;
    }

    initError =
      'Firebase Admin credentials not configured. Add serviceAccountKey.json or FIREBASE_CLIENT_EMAIL/FIREBASE_PRIVATE_KEY in server/.env.';
    console.warn(`[firebaseAdmin] ${initError}`);
  } catch (err) {
    initError = err instanceof Error ? err.message : 'Failed to initialize Firebase Admin SDK.';
    console.error(`[firebaseAdmin] ${initError}`);
  }
}

initFirebaseAdmin();

export const isFirebaseAdminReady = (): boolean => initialized;
export const getFirebaseAdminError = (): string | null => initError;

export function getAdminAuth(): admin.auth.Auth {
  if (!initialized) {
    throw new Error(initError ?? 'Firebase Admin SDK is not initialized.');
  }
  return admin.auth();
}

export function getAdminDb(): admin.firestore.Firestore {
  if (!initialized) {
    throw new Error(initError ?? 'Firebase Admin SDK is not initialized.');
  }
  return admin.firestore();
}

export function getAdminRtdb(): admin.database.Database {
  if (!initialized) {
    throw new Error(initError ?? 'Firebase Admin SDK is not initialized.');
  }
  return admin.database();
}

export { admin };
