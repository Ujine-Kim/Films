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
import promoRoutes from './promo/routes';
import { renderPage, homeMeta, filmMeta, privacyMeta, legalMeta, libraryMeta, robotsTxt, sitemapXml } from './seo';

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
// Smooth scrolling library, served from node_modules (no third-party CDN)
app.get('/vendor/lenis.min.js', (_req: Request, res: Response) => {
  res.sendFile(require.resolve('lenis/dist/lenis.min.js'), { maxAge: '7d' });
});

// Pages — <head> tags (title, description, Open Graph, JSON-LD) are filled in
// on the server so search engines and link previews see them. See src/seo.ts.
app.get('/', (req: Request, res: Response) => {
  res.type('html').send(renderPage('index', req, homeMeta(req)));
});

app.get('/privacy', (req: Request, res: Response) => {
  res.type('html').send(renderPage('privacy', req, privacyMeta(req)));
});

app.get('/legal', (req: Request, res: Response) => {
  res.type('html').send(renderPage('legal', req, legalMeta(req)));
});

// Personal page; the page itself asks the user to sign in if needed.
app.get('/library', (req: Request, res: Response) => {
  res.type('html').send(renderPage('library', req, libraryMeta(req)));
});

app.get('/film/:slug', (req: Request, res: Response) => {
  const film = films.find(f => f.slug === req.params.slug);
  if (!film) return res.status(404).send('Film not found');
  res.type('html').send(renderPage('film', req, filmMeta(req, film)));
});

app.get('/robots.txt', (req: Request, res: Response) => {
  res.type('text/plain').send(robotsTxt(req));
});

app.get('/sitemap.xml', (req: Request, res: Response) => {
  res.type('application/xml').send(sitemapXml(req));
});

// API
app.use('/api/auth', authRoutes);
app.use('/api/purchase', purchaseRoutes);
app.use('/api/video', videoRoutes);
app.use('/api/promo', promoRoutes);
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

// Set once the tables exist (initDB succeeded).
let dbReady = false;

// Used by scripts/release.sh after each deploy: 200 only if the app and the DB are up
// and the tables have been created.
app.get('/api/health', async (_req: Request, res: Response) => {
  if (!dbReady) return res.status(503).json({ ok: false, error: 'database not initialized' });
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

// The DB container may still be starting (first boot on a fresh server takes a while),
// so keep retrying instead of running without tables. Pages and trailers work meanwhile.
async function initDBWithRetry() {
  for (let attempt = 1; ; attempt++) {
    try {
      await initDB();
      dbReady = true;
      if (attempt > 1) console.log(`DB ready after ${attempt} attempts`);
      return;
    } catch (err) {
      if (attempt === 1) console.warn('DB not available yet — auth/purchases will fail until it is. Retrying…');
      if (attempt % 10 === 1) console.warn(err instanceof Error ? err.message : err);
      await new Promise(r => setTimeout(r, attempt < 30 ? 2000 : 10000));
    }
  }
}

// Start
async function start() {
  app.listen(PORT, () => {
    console.log(`Server running at http://localhost:${PORT}`);
  });
  await initDBWithRetry();
}

start().catch(err => {
  console.error('Failed to start:', err);
  process.exit(1);
});

export default app;
