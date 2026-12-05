import express, { Request, Response } from 'express';
import path from 'path';
import cookieParser from 'cookie-parser';
import { films, director } from './data/films';
import { authMiddleware } from './auth/middleware';
import { initDB, pingDB } from './db';
import authRoutes from './auth/routes';
import purchaseRoutes from './purchases/routes';
import videoRoutes from './video/routes';
import paymentRoutes from './payments/routes';

const app = express();
const PORT = process.env.PORT || 3000;

// Behind nginx (one proxy hop): take the client IP from X-Forwarded-For,
// otherwise every visitor looks like the same IP to the rate limiter.
app.set('trust proxy', 1);

// Middleware
app.use(express.json());
app.use(cookieParser());
app.use(authMiddleware);
app.use(express.static(path.join(__dirname, '../public')));

// Pages
app.get('/', (_req: Request, res: Response) => {
  res.sendFile(path.join(__dirname, 'pages', 'index.html'));
});

app.get('/privacy', (_req: Request, res: Response) => {
  res.sendFile(path.join(__dirname, 'pages', 'privacy.html'));
});

app.get('/film/:slug', (req: Request, res: Response) => {
  const film = films.find(f => f.slug === req.params.slug);
  if (!film) return res.status(404).send('Film not found');
  res.sendFile(path.join(__dirname, 'pages', 'film.html'));
});

// API
app.use('/api/auth', authRoutes);
app.use('/api/purchase', purchaseRoutes);
app.use('/api/video', videoRoutes);
app.use('/api', paymentRoutes); // /api/checkout, /api/payments/yookassa/webhook

app.get('/api/films', (_req: Request, res: Response) => {
  res.json(films);
});

app.get('/api/films/:slug', (req: Request, res: Response) => {
  const film = films.find(f => f.slug === req.params.slug);
  if (!film) return res.status(404).json({ error: 'Film not found' });
  res.json(film);
});

app.get('/api/director', (_req: Request, res: Response) => {
  res.json(director);
});

// Used by scripts/release.sh after each deploy: 200 only if the app and the DB are up.
app.get('/api/health', async (_req: Request, res: Response) => {
  try {
    await pingDB();
    res.json({ ok: true });
  } catch {
    res.status(503).json({ ok: false, error: 'database unavailable' });
  }
});

// Safety net: Express 4 doesn't catch rejected promises from async handlers.
// Log them instead of letting Node kill the process (and every open video stream).
process.on('unhandledRejection', reason => {
  console.error('Unhandled promise rejection:', reason);
});

// Start
async function start() {
  try {
    await initDB();
  } catch (err) {
    console.warn('DB not available — auth/purchases will fail. Continuing anyway.');
    console.warn(err instanceof Error ? err.message : err);
  }
  app.listen(PORT, () => {
    console.log(`Server running at http://localhost:${PORT}`);
  });
}

start().catch(err => {
  console.error('Failed to start:', err);
  process.exit(1);
});

export default app;
