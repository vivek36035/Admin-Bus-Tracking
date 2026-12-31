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

app.use(
  cors({
    origin: env.clientOrigin.split(',').map((o) => o.trim()),
    credentials: true,
  }),
);
app.use(express.json({ limit: '2mb' }));

app.use('/api/health', healthRoutes);
app.use('/api/announcements', announcementRoutes);
app.use('/api/auth', authRoutes);
app.use('/api/dashboard', dashboardRoutes);
app.use('/api/live', liveRoutes);
app.use('/api/operations', operationsRoutes);
app.use('/api/users', usersRoutes);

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
