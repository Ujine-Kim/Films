import { Request, Response, NextFunction } from 'express';

/**
 * Minimal in-memory fixed-window rate limiter.
 * Good enough for a single app instance; counters reset on restart.
 */
export function rateLimit(opts: {
  windowMs: number;
  max: number;
  key: (req: Request) => string | undefined;
}) {
  const hits = new Map<string, { count: number; resetAt: number }>();

  // Drop expired entries periodically so the map doesn't grow forever.
  setInterval(() => {
    const now = Date.now();
    for (const [k, v] of hits) if (v.resetAt <= now) hits.delete(k);
  }, opts.windowMs).unref();

  return (req: Request, res: Response, next: NextFunction) => {
    const key = opts.key(req);
    if (!key) return next();

    const now = Date.now();
    let entry = hits.get(key);
    if (!entry || entry.resetAt <= now) {
      entry = { count: 0, resetAt: now + opts.windowMs };
      hits.set(key, entry);
    }
    entry.count++;

    if (entry.count > opts.max) {
      const retryAfter = Math.ceil((entry.resetAt - now) / 1000);
      res.setHeader('Retry-After', String(retryAfter));
      res.status(429).json({ error: 'Too many requests. Try again later.' });
      return;
    }
    next();
  };
}

const MINUTE = 60 * 1000;

const ipKey = (req: Request) => req.ip;
const emailKey = (req: Request) =>
  typeof req.body?.email === 'string' ? req.body.email.toLowerCase().trim() : undefined;

// Sending codes: limits both per visitor and per target mailbox,
// so the site can't be used to spam someone's inbox.
export const sendCodeLimits = [
  rateLimit({ windowMs: 15 * MINUTE, max: 5, key: req => `send-ip:${ipKey(req)}` }),
  rateLimit({ windowMs: 15 * MINUTE, max: 3, key: req => {
    const e = emailKey(req);
    return e && `send-email:${e}`;
  } }),
];

// Verifying codes: per-code attempt limit lives in the DB; this caps
// how fast one visitor can guess across many emails.
export const verifyLimits = [
  rateLimit({ windowMs: 15 * MINUTE, max: 20, key: req => `verify-ip:${ipKey(req)}` }),
];
