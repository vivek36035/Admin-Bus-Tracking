import dotenv from 'dotenv';

dotenv.config();

export const env = {
  port: Number(process.env.PORT ?? 5000),
  clientOrigin: process.env.CLIENT_ORIGIN ?? 'http://localhost:5173',
  schoolId: process.env.SCHOOL_ID ?? 'school_001',
  serviceAccountPath: process.env.FIREBASE_SERVICE_ACCOUNT_PATH?.trim() || '',
  firebaseProjectId: process.env.FIREBASE_PROJECT_ID?.trim() || 'school-bus-tracking-f0597',
  firebaseDatabaseUrl: process.env.FIREBASE_DATABASE_URL?.trim() || '',
  firebaseClientEmail: process.env.FIREBASE_CLIENT_EMAIL?.trim() || '',
  firebasePrivateKey: process.env.FIREBASE_PRIVATE_KEY?.replace(/\\n/g, '\n') || '',
  oneSignalAppId: process.env.ONESIGNAL_APP_ID?.trim() || '',
  oneSignalRestApiKey: process.env.ONESIGNAL_REST_API_KEY?.trim() || '',
};
