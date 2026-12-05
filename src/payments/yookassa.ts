/**
 * Minimal YooKassa API client (https://yookassa.ru/developers/api).
 * Uses the built-in fetch (Node 18+), no SDK needed.
 *
 * Env:
 *   YOOKASSA_SHOP_ID     — shopId from the YooKassa dashboard
 *   YOOKASSA_SECRET_KEY  — secret key (test_... for a test shop, live_... for real payments)
 *   YOOKASSA_RECEIPTS    — "true" to send 54-FZ receipt data with each payment
 *                          (needed if receipts are enabled in the shop settings)
 *   YOOKASSA_VAT_CODE    — VAT code for receipt items, default 1 (без НДС)
 */

import { randomUUID } from 'crypto';

// Overridable only for local testing against a mock server.
const API_URL = process.env.YOOKASSA_API_URL || 'https://api.yookassa.ru/v3';

export interface YooKassaPayment {
  id: string;
  status: 'pending' | 'waiting_for_capture' | 'succeeded' | 'canceled';
  paid: boolean;
  amount: { value: string; currency: string };
  metadata?: Record<string, string>;
  confirmation?: { type: string; confirmation_url?: string };
  refunded_amount?: { value: string; currency: string };
}

export interface YooKassaRefund {
  id: string;
  payment_id: string;
  status: 'pending' | 'succeeded' | 'canceled';
  amount: { value: string; currency: string };
}

export function isYooKassaConfigured(): boolean {
  return !!(process.env.YOOKASSA_SHOP_ID && process.env.YOOKASSA_SECRET_KEY);
}

function authHeader(): string {
  const creds = `${process.env.YOOKASSA_SHOP_ID}:${process.env.YOOKASSA_SECRET_KEY}`;
  return 'Basic ' + Buffer.from(creds).toString('base64');
}

async function request<T>(method: 'GET' | 'POST', path: string, body?: unknown, idempotenceKey?: string): Promise<T> {
  const headers: Record<string, string> = { Authorization: authHeader() };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (idempotenceKey) headers['Idempotence-Key'] = idempotenceKey;

  const res = await fetch(API_URL + path, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(15000),
  });
  const text = await res.text();
  if (!res.ok) {
    throw new Error(`YooKassa ${method} ${path} failed: ${res.status} ${text}`);
  }
  return JSON.parse(text) as T;
}

export async function createPayment(params: {
  amount: number;          // in rubles
  description: string;     // shown to the buyer, max 128 chars
  returnUrl: string;       // where YooKassa sends the buyer after paying
  orderId: number;
  customerEmail: string;
}): Promise<YooKassaPayment> {
  const amount = { value: params.amount.toFixed(2), currency: 'RUB' };
  const description = params.description.slice(0, 128);

  const body: Record<string, unknown> = {
    amount,
    capture: true, // charge immediately, no manual confirmation step
    confirmation: { type: 'redirect', return_url: params.returnUrl },
    description,
    metadata: { order_id: String(params.orderId) },
  };

  if (process.env.YOOKASSA_RECEIPTS === 'true') {
    body.receipt = {
      customer: { email: params.customerEmail },
      items: [{
        description,
        quantity: '1.00',
        amount,
        vat_code: Number(process.env.YOOKASSA_VAT_CODE || 1),
        payment_mode: 'full_payment',
        payment_subject: 'service',
      }],
    };
  }

  // Unique per request (not just the order id): order ids restart from 1 in every
  // database, so a dev DB and prod sharing one test shop could otherwise collide.
  return request<YooKassaPayment>('POST', '/payments', body, `order-${params.orderId}-${randomUUID()}`);
}

export async function getPayment(paymentId: string): Promise<YooKassaPayment> {
  return request<YooKassaPayment>('GET', `/payments/${encodeURIComponent(paymentId)}`);
}

export async function getRefund(refundId: string): Promise<YooKassaRefund> {
  return request<YooKassaRefund>('GET', `/refunds/${encodeURIComponent(refundId)}`);
}
