import { Router } from 'express';
import { env } from '../config/env';
import { getFirebaseAdminError, isFirebaseAdminReady } from '../config/firebaseAdmin';

const router = Router();

router.get('/', (_req, res) => {
  res.json({
    ok: true,
    service: 'bustrack-admin-server',
    schoolId: env.schoolId,
    firebaseAdminReady: isFirebaseAdminReady(),
    firebaseAdminError: isFirebaseAdminReady() ? null : getFirebaseAdminError(),
    timestamp: new Date().toISOString(),
  });
});

export default router;
