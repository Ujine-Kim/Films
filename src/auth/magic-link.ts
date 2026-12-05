import { randomInt } from 'crypto';
import nodemailer, { Transporter } from 'nodemailer';
import { Resend } from 'resend';
import { findOrCreateUser, saveCode, verifyCode as dbVerifyCode } from '../db';

// Mail goes out through SMTP (Yandex 360 mailbox) if SMTP_USER/SMTP_PASS are set,
// otherwise through Resend if RESEND_API_KEY is set, otherwise the code is only logged.
let smtp: Transporter | null | undefined;
let resend: Resend | null | undefined;

function getSmtp() {
  if (smtp === undefined) {
    const { SMTP_USER: user, SMTP_PASS: pass } = process.env;
    const port = Number(process.env.SMTP_PORT || 465);
    smtp = user && pass
      ? nodemailer.createTransport({
          host: process.env.SMTP_HOST || 'smtp.yandex.ru',
          port,
          secure: port === 465,
          auth: { user, pass },
          connectionTimeout: 10_000,
          greetingTimeout: 10_000,
          socketTimeout: 20_000,
        })
      : null;
  }
  return smtp;
}

function getResend() {
  if (resend === undefined) resend = process.env.RESEND_API_KEY ? new Resend(process.env.RESEND_API_KEY) : null;
  return resend;
}

function generateCode(): string {
  return String(randomInt(100000, 1000000));
}

function codeEmail(code: string) {
  const subject = `Код входа: ${code} · Login code`;
  const text = [
    'Phenomenon Films',
    '',
    `Ваш код входа: ${code}`,
    'Код действует 10 минут. Если вы не запрашивали вход, просто проигнорируйте это письмо.',
    '',
    `Your login code: ${code}`,
    'It expires in 10 minutes. If you did not request it, ignore this email.',
  ].join('\n');
  const html = `
    <div style="font-family: Georgia, serif; max-width: 420px; margin: 0 auto; padding: 40px 20px; color: #1a1a1a;">
      <h2 style="font-weight: normal; margin: 0 0 24px;">Phenomenon Films</h2>
      <p style="color: #555; margin: 0 0 16px;">Ваш код входа<br><span style="color:#999">Your login code</span></p>
      <div style="font-size: 32px; letter-spacing: 8px; font-weight: bold; text-align: center; padding: 20px; background: #f5f5f0; border-radius: 8px;">
        ${code}
      </div>
      <p style="color: #999; font-size: 13px; margin-top: 24px; line-height: 1.5;">
        Код действует 10 минут. Если вы не запрашивали вход, просто проигнорируйте это письмо.<br>
        The code expires in 10 minutes. If you did not request it, ignore this email.
      </p>
    </div>
  `;
  return { subject, text, html };
}

export async function sendMagicCode(email: string): Promise<string> {
  const code = generateCode();
  await saveCode(email, code);
  const msg = codeEmail(code);

  const s = getSmtp();
  const r = s ? null : getResend();
  if (s) {
    const from = process.env.MAIL_FROM || `Phenomenon Films <${process.env.SMTP_USER}>`;
    await s.sendMail({ from, to: email, ...msg });
  } else if (r) {
    const { error } = await r.emails.send({
      from: process.env.MAIL_FROM || 'Phenomenon Films <noreply@phenomenonfilms.art>',
      to: email,
      ...msg,
    });
    if (error) throw new Error(`Resend: ${error.message}`);
  } else {
    console.log(`[DEV] Magic code for ${email}: ${code}`);
  }
  return code;
}

export async function verifyMagicCode(email: string, code: string) {
  const valid = await dbVerifyCode(email, code);
  if (!valid) return null;
  return findOrCreateUser(email);
}
