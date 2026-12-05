import { Router, Request, Response } from 'express';
import { requireAuth } from '../auth/middleware';
import { rateLimit } from '../auth/rate-limit';
import { redeemPromoCode } from '../db';
import { normalizePromoCode, grantableRentHours } from './codes';

const router = Router();

// Guessing guard: per signed-in user and per IP.
const MINUTE = 60 * 1000;
const redeemLimits = [
  rateLimit({ windowMs: 15 * MINUTE, max: 10, key: req => req.user && `promo-user:${req.user.userId}` }),
  rateLimit({ windowMs: 15 * MINUTE, max: 20, key: req => `promo-ip:${req.ip}` }),
];

const MESSAGES = {
  not_found: 'Code not found',
  expired: 'Code has expired',
  used_up: 'Code has been used up',
  already_redeemed: 'You have already used this code',
  already_owned: 'You already have this film',
} as const;

// POST /api/promo/redeem { code } → { filmSlug, type, expiresAt }
router.post('/redeem', requireAuth, ...redeemLimits, async (req: Request, res: Response) => {
  const raw = req.body?.code;
  const code = typeof raw === 'string' ? normalizePromoCode(raw) : '';
  if (!code) {
    res.status(400).json({ error: 'code required', reason: 'not_found' });
    return;
  }
  try {
    const result = await redeemPromoCode(req.user!.userId, code, grantableRentHours);
    if (!result.ok) {
      const status = result.reason === 'not_found' ? 404 : 409;
      res.status(status).json({ error: MESSAGES[result.reason], reason: result.reason });
      return;
    }
    console.log(`Promo ${code} redeemed by user ${req.user!.userId}: ${result.type} ${result.filmSlug}`);
    res.json({ filmSlug: result.filmSlug, type: result.type, expiresAt: result.expiresAt });
  } catch (err) {
    console.error('Promo redeem failed:', err);
    res.status(500).json({ error: 'Failed to redeem code' });
  }
});

export default router;
