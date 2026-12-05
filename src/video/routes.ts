import { Router, Request, Response } from 'express';
import path from 'path';
import fs from 'fs';
import { requireAuth } from '../auth/middleware';
import { getUserAccess } from '../db';
import { films } from '../data/films';

const router = Router();
const VIDEOS_DIR = path.join(__dirname, '../../videos');

function getContentType(filePath: string): string {
  if (filePath.endsWith('.mov')) return 'video/quicktime';
  if (filePath.endsWith('.webm')) return 'video/webm';
  return 'video/mp4';
}

/**
 * Parses a single-range "Range: bytes=..." header (RFC 9110 §14.1.2).
 * Returns null to serve the whole file (no header, unknown unit, multiple ranges),
 * 'unsatisfiable' for a range outside the file, or inclusive start/end otherwise.
 */
export function parseRange(
  header: string | undefined, fileSize: number
): { start: number; end: number } | 'unsatisfiable' | null {
  if (!header) return null;
  const m = /^bytes=(\d*)-(\d*)$/.exec(header.trim());
  if (!m) return null; // malformed or multi-range: ignoring Range is allowed
  const [, a, b] = m;
  if (a === '' && b === '') return null;

  let start: number;
  let end: number;
  if (a === '') {
    // Suffix range "bytes=-N": the last N bytes
    const suffix = Number(b);
    if (suffix === 0) return 'unsatisfiable';
    start = Math.max(0, fileSize - suffix);
    end = fileSize - 1;
  } else {
    start = Number(a);
    end = b === '' ? fileSize - 1 : Math.min(Number(b), fileSize - 1);
    if (b !== '' && Number(b) < start) return null; // invalid → ignore Range
  }
  if (!Number.isSafeInteger(start) || start >= fileSize || end < start) return 'unsatisfiable';
  return { start, end };
}

function streamVideo(filePath: string, req: Request, res: Response) {
  let fileSize: number;
  try {
    const stat = fs.statSync(filePath);
    if (!stat.isFile()) throw new Error('not a file');
    fileSize = stat.size;
  } catch {
    res.status(404).json({ error: 'Video not found' });
    return;
  }

  const contentType = getContentType(filePath);
  const range = parseRange(req.headers.range, fileSize);

  if (range === 'unsatisfiable') {
    res.writeHead(416, { 'Content-Range': `bytes */${fileSize}`, 'Accept-Ranges': 'bytes' });
    res.end();
    return;
  }

  const { start, end } = range ?? { start: 0, end: fileSize - 1 };
  res.writeHead(range ? 206 : 200, {
    ...(range ? { 'Content-Range': `bytes ${start}-${end}/${fileSize}` } : {}),
    'Accept-Ranges': 'bytes',
    'Content-Length': fileSize === 0 ? 0 : end - start + 1,
    'Content-Type': contentType,
  });
  if (fileSize === 0 || req.method === 'HEAD') {
    res.end();
    return;
  }

  const stream = fs.createReadStream(filePath, { start, end });
  stream.on('error', err => {
    console.error(`Video stream error for ${path.basename(filePath)}:`, err.message);
    res.destroy(err);
  });
  res.on('close', () => stream.destroy()); // viewer closed the tab or seeked away
  stream.pipe(res);
}

// Public: stream trailer
router.get('/:slug/trailer', (req: Request, res: Response) => {
  const film = films.find(f => f.slug === req.params.slug);
  if (!film || !film.trailerFile) {
    res.status(404).json({ error: 'Trailer not found' });
    return;
  }
  streamVideo(path.join(VIDEOS_DIR, film.trailerFile), req, res);
});

// Protected: stream full film
router.get('/:slug/film', requireAuth, async (req: Request, res: Response) => {
  const film = films.find(f => f.slug === req.params.slug);
  if (!film || !film.filmFile) {
    res.status(404).json({ error: 'Film not found' });
    return;
  }

  // Express 4 doesn't catch errors from async handlers: without this try/catch
  // a DB hiccup here becomes an unhandled rejection and kills the whole server.
  try {
    const access = await getUserAccess(req.user!.userId, req.params.slug);
    if (!access) {
      res.status(403).json({ error: 'Purchase required' });
      return;
    }
    streamVideo(path.join(VIDEOS_DIR, film.filmFile), req, res);
  } catch (err) {
    console.error('Film access check failed:', err);
    if (!res.headersSent) res.status(500).json({ error: 'Could not load film' });
  }
});

export default router;
