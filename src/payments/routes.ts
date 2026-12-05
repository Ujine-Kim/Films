import { Router, Request, Response } from 'express';
import { requireAuth } from '../auth/middleware';
import { rateLimit } from '../auth/rate-limit';
import {
  createOrder, getOrder, setOrderPaymentId, markOrderPaid, markOrderCanceled, markOrderRefunded,
  getUserAccess, Order,
} from '../db';
import { films } from '../data/films';
import { publicBaseUrl } from '../seo';
import { createPayment, getPayment, getRefund, isYooKassaConfigured, YooKassaPayment } from './yookassa';

const router = Router();


/**
 * Applies a payment's state (always fetched from the YooKassa API, never taken
 * from an incoming request) to our order. Safe to call any number of times.
 */
async function applyPayment(payment: YooKassaPayment): Promise<Order | null> {
  const orderId = Number(payment.metadata?.order_id);
  const order = Number.isInteger(orderId) ? await getOrder(orderId) : null;
  if (!order) {
    console.warn(`YooKassa payment ${payment.id}: no matching order (metadata ${JSON.stringify(payment.metadata)})`);
    return null;
  }
  if (order.provider_payment_id && order.provider_payment_id !== payment.id) {
    console.warn(`YooKassa payment ${payment.id} does not belong to order ${order.id}`);
    return order;
  }

  if (payment.status === 'succeeded') {
    const amountMatches =
      payment.amount.currency === order.currency &&
      Number(payment.amount.value) === Number(order.amount);
    if (!amountMatches) {
      console.error(`Order ${order.id}: paid ${payment.amount.value} ${payment.amount.currency}, expected ${order.amount} ${order.currency} — access NOT granted`);
      return order;
    }
    const refunded = Number(payment.refunded_amount?.value ?? 0);
    if (refunded > 0) {
      // Full refund → take access away. Partial refund (e.g. a goodwill discount) → keep it.
      if (refunded >= Number(order.amount)) {
        if (await markOrderRefunded(order.id)) {
          console.log(`Order ${order.id} refunded (${order.type} ${order.film_slug}) — access revoked`);
        }
      } else {
        console.log(`Order ${order.id}: partial refund ${refunded} of ${order.amount} ${order.currency} — access kept`);
      }
      return getOrder(order.id);
    }
    const film = films.find(f => f.slug === order.film_slug);
    const granted = await markOrderPaid(order.id, film?.rentHours ?? 48);
    if (granted) console.log(`Order ${order.id} paid (${order.type} ${order.film_slug})`);
  } else if (payment.status === 'canceled') {
    await markOrderCanceled(order.id);
  }
  return getOrder(order.id);
}

// ── Start checkout: create an order and a YooKassa payment, return the payment page URL ──
const checkoutLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  key: req => req.user && `checkout:${req.user.userId}`,
});

router.post('/checkout', requireAuth, checkoutLimit, async (req: Request, res: Response) => {
  const { filmSlug, type } = req.body ?? {};
  if (typeof filmSlug !== 'string' || !['rent', 'buy'].includes(type)) {
    res.status(400).json({ error: 'filmSlug and type (rent/buy) required' });
    return;
  }
  const film = films.find(f => f.slug === filmSlug);
  if (!film) {
    res.status(404).json({ error: 'Film not found' });
    return;
  }
  if (film.comingSoon) {
    res.status(409).json({ error: 'This film is not available yet' });
    return;
  }
  if (!isYooKassaConfigured()) {
    res.status(503).json({ error: 'Payments are not configured' });
    return;
  }

  try {
    const access = await getUserAccess(req.user!.userId, film.slug);
    if (access?.type === 'buy' || (access && type === 'rent')) {
      res.status(409).json({ error: 'You already have access to this film' });
      return;
    }

    const amount = type === 'buy' ? film.buyPriceRub : film.rentPriceRub;
    const order = await createOrder(req.user!.userId, film.slug, type, amount);

    let payment: YooKassaPayment;
    try {
      payment = await createPayment({
        amount,
        description: `${type === 'buy' ? 'Покупка' : 'Аренда'} фильма «${film.titleRu}» — Phenomenon Films`,
        returnUrl: `${publicBaseUrl(req)}/film/${film.slug}?order=${order.id}`,
        orderId: order.id,
        customerEmail: req.user!.email,
      });
    } catch (err) {
      await markOrderCanceled(order.id);
      throw err;
    }

    await setOrderPaymentId(order.id, payment.id);
    const confirmationUrl = payment.confirmation?.confirmation_url;
    if (!confirmationUrl) throw new Error(`No confirmation_url for payment ${payment.id}`);

    res.json({ orderId: order.id, confirmationUrl });
  } catch (err) {
    console.error('Checkout failed:', err);
    res.status(502).json({ error: 'Could not start payment' });
  }
});

// ── Order status: the film page polls this after the buyer returns from YooKassa ──
router.get('/checkout/orders/:id', requireAuth, async (req: Request, res: Response) => {
  try {
    let order = await getOrder(Number(req.params.id));
    if (!order || order.user_id !== req.user!.userId) {
      res.status(404).json({ error: 'Order not found' });
      return;
    }
    // If the webhook hasn't arrived yet, ask YooKassa directly.
    if (order.status === 'pending' && order.provider_payment_id && isYooKassaConfigured()) {
      order = (await applyPayment(await getPayment(order.provider_payment_id))) ?? order;
    }
    res.json({ id: order.id, status: order.status, filmSlug: order.film_slug, type: order.type });
  } catch (err) {
    console.error('Order status check failed:', err);
    res.status(500).json({ error: 'Order status check failed' });
  }
});

// ── YooKassa webhook (set this URL in the shop settings → HTTP notifications) ──
// YooKassa doesn't sign notifications, so the body is only used as a hint:
// the payment is re-read from the API with our secret key before anything changes.
router.post('/payments/yookassa/webhook', async (req: Request, res: Response) => {
  const event = req.body?.event;
  const objectId = req.body?.object?.id;
  if (typeof event !== 'string' || typeof objectId !== 'string') {
    res.status(400).json({ error: 'Bad notification' });
    return;
  }
  const isPayment = event.startsWith('payment.');
  const isRefund = event === 'refund.succeeded';
  if (!isPayment && !isRefund) {
    res.json({ ok: true }); // other events (payouts, deals) aren't used
    return;
  }
  if (!isYooKassaConfigured()) {
    res.status(503).json({ error: 'Payments are not configured' });
    return;
  }
  try {
    let paymentId = objectId;
    if (isRefund) {
      const refund = await getRefund(objectId);
      if (refund.status !== 'succeeded') {
        res.json({ ok: true });
        return;
      }
      paymentId = refund.payment_id;
    }
    // Either way, the payment (with its refunded_amount) is the source of truth.
    await applyPayment(await getPayment(paymentId));
    res.json({ ok: true });
  } catch (err) {
    console.error(`Webhook ${event} for ${objectId} failed:`, err);
    res.status(500).json({ error: 'Webhook processing failed' }); // YooKassa will retry
  }
});

export default router;
