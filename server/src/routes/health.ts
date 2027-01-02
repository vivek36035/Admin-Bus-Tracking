import { Router } from 'express';
import { isFirebaseAdminReady } from '../config/firebaseAdmin';

const router = Router();

router.get('/', (_req, res) => {
  res.json({
    ok: true,
    service: 'bustrack-admin-server',
    firebaseAdminReady: isFirebaseAdminReady(),
    timestamp: new Date().toISOString(),
  });
});

export default router;
