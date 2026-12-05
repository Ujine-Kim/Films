import jwt from 'jsonwebtoken';
import { Request, Response, NextFunction } from 'express';

const DEV_SECRET = 'dev-secret-change-in-production';

// Placeholder values that ship in this repo (code, docker-compose.yml,
// .env.example). Anyone can read them, so tokens signed with them can be forged.
const KNOWN_PLACEHOLDERS = new Set([
  DEV_SECRET,
  'change-me-to-random-string-32-chars',
  'change_me_to_random_string_32_chars',
]);

function resolveJwtSecret(): string {
  const secret = process.env.JWT_SECRET;
  if (process.env.NODE_ENV === 'production') {
    if (!secret || KNOWN_PLACEHOLDERS.has(secret)) {
      throw new Error(
        'JWT_SECRET is missing or set to a public placeholder. ' +
        'Set a random value in .env on the server, e.g.: openssl rand -hex 32'
      );
    }
    if (secret.length < 32) {
      console.warn('WARNING: JWT_SECRET is shorter than 32 characters — consider a longer random value.');
    }
    return secret;
  }
  return secret || DEV_SECRET;
}

const JWT_SECRET = resolveJwtSecret();
const COOKIE_NAME = 'token';
const MAX_AGE = 30 * 24 * 60 * 60; // 30 days in seconds

export interface AuthUser {
  userId: number;
  email: string;
}

declare global {
  namespace Express {
    interface Request {
      user?: AuthUser;
    }
  }
}

export function signToken(user: { id: number; email: string }): string {
  return jwt.sign({ userId: user.id, email: user.email }, JWT_SECRET, { expiresIn: MAX_AGE });
}

export function setAuthCookie(res: Response, token: string) {
  res.cookie(COOKIE_NAME, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'strict',
    maxAge: MAX_AGE * 1000,
    path: '/',
  });
}

export function clearAuthCookie(res: Response) {
  res.clearCookie(COOKIE_NAME, { path: '/' });
}

export function authMiddleware(req: Request, _res: Response, next: NextFunction) {
  const token = req.cookies?.[COOKIE_NAME];
  if (token) {
    try {
      req.user = jwt.verify(token, JWT_SECRET) as AuthUser;
    } catch {
      // Invalid token — continue as unauthenticated
    }
  }
  next();
}

export function requireAuth(req: Request, res: Response, next: NextFunction) {
  if (!req.user) {
    res.status(401).json({ error: 'Unauthorized' });
    return;
  }
  next();
}
