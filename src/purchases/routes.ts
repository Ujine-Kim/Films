import { Router, Request, Response } from 'express';
import { requireAuth } from '../auth/middleware';
import { getUserPurchases, getUserAccess } from '../db';

// Purchases are created only by a paid order — see src/payments/routes.ts.
const router = Router();

router.get('/library', requireAuth, async (req: Request, res: Response) => {
  try {
    const purchases = await getUserPurchases(req.user!.userId);
    res.json({ purchases });
  } catch (err) {
    console.error('Failed to get library:', err);
    res.status(500).json({ error: 'Failed to get library' });
  }
});

router.get('/access/:slug', requireAuth, async (req: Request, res: Response) => {
  try {
    const access = await getUserAccess(req.user!.userId, req.params.slug);
    res.json({
      hasAccess: !!access,
      type: access?.type || null,
      expiresAt: access?.expiresAt || null,
    });
  } catch (err) {
    console.error('Access check failed:', err);
    res.status(500).json({ error: 'Access check failed' });
  }
});

export default router;
