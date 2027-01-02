import cors from 'cors';
import express, { type NextFunction, type Request, type Response } from 'express';
import { env } from './config/env';
import announcementRoutes from './routes/announcements';
import authRoutes from './routes/auth';
import dashboardRoutes from './routes/dashboard';
import healthRoutes from './routes/health';
import liveRoutes from './routes/live';
import operationsRoutes from './routes/operations';
import usersRoutes from './routes/users';

const app = express();

// Basic security headers (zero-dependency equivalent for core helmet defaults)
app.disable('x-powered-by');
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'geolocation=(), microphone=(), camera=()');
  next();
});

// Lightweight in-memory rate limiter for sensitive write endpoints
function createRateLimiter(maxRequests: number, windowMs: number) {
  const hits = new Map<string, { count: number; resetAt: number }>();
  return (req: Request, res: Response, next: NextFunction): void => {
    const now = Date.now();
    const key = `${req.ip || req.socket.remoteAddress || 'unknown'}:${req.baseUrl}`;
    const entry = hits.get(key);
    if (!entry || now >= entry.resetAt) {
      hits.set(key, { count: 1, resetAt: now + windowMs });
      if (hits.size > 5000) {
        hits.forEach((v, k) => {
          if (now >= v.resetAt) hits.delete(k);
        });
      }
      next();
      return;
    }
    entry.count += 1;
    if (entry.count > maxRequests) {
      res.status(429).json({ error: 'Too many requests. Please wait a moment and try again.' });
      return;
    }
    next();
  };
}

const allowedOrigins = env.clientOrigin
  .split(',')
  .map((o) => o.trim())
  .filter((o) => o.length > 0 && o !== '*');

app.use(
  cors({
    origin: allowedOrigins.length > 0 ? allowedOrigins : ['http://localhost:5173'],
    credentials: true,
  }),
);
app.use(express.json({ limit: '2mb' }));

const sensitiveWriteLimiter = createRateLimiter(30, 60_000);

app.use('/api/health', healthRoutes);
app.use('/api/announcements', sensitiveWriteLimiter, announcementRoutes);
app.use('/api/auth', authRoutes);
app.use('/api/dashboard', dashboardRoutes);
app.use('/api/live', liveRoutes);
app.use('/api/operations', operationsRoutes);
app.use('/api/users', sensitiveWriteLimiter, usersRoutes);

app.use((_req, res) => {
  res.status(404).json({ error: 'API route not found.' });
});

app.use((err: Error & { type?: string; status?: number }, _req: Request, res: Response, _next: NextFunction) => {
  if (err.type === 'entity.parse.failed' || (err instanceof SyntaxError && err.status === 400)) {
    res.status(400).json({ error: 'Invalid JSON request body.' });
    return;
  }
  console.error('[server error]', err);
  res.status(500).json({ error: 'Internal server error.' });
});

app.listen(env.port, () => {
  console.log(`BusTrack Admin API listening on http://localhost:${env.port}`);
});
