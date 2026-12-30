import nodemailer from 'nodemailer';
import { ApiError } from '../utils/helpers.js';

/** Sends through the company's own SMTP account (Settings → Email & WhatsApp). */
export async function sendMail(cfg, { to, subject, text, html }) {
  if (!cfg?.smtpHost) throw new ApiError(400, 'E-mail is not set up. Add the SMTP details in Settings → Email & WhatsApp.');
  const transport = nodemailer.createTransport({
    host: cfg.smtpHost, port: cfg.smtpPort || 587, secure: Number(cfg.smtpPort) === 465,
    auth: cfg.smtpUser ? { user: cfg.smtpUser, pass: cfg.smtpPass } : undefined,
    connectionTimeout: 10_000, greetingTimeout: 10_000, socketTimeout: 20_000,
  });
  try {
    await transport.sendMail({ from: cfg.fromEmail || cfg.smtpUser, to, subject, text, html });
  } catch (e) {
    throw new ApiError(502, `E-mail could not be sent: ${e.message}`);
  }
}

/** WhatsApp Business Cloud API (Meta). Free text only reaches people who messaged you in the last 24 hours. */
export async function sendWhatsApp(cfg, { to, text }) {
  if (!cfg?.waPhoneId || !cfg?.waToken) throw new ApiError(400, 'WhatsApp API is not set up. Add the phone number ID and token in Settings → Email & WhatsApp.');
  let phone = String(to || '').replace(/\D/g, '');
  if (phone.length === 10) phone = `91${phone}`;
  const r = await fetch(`https://graph.facebook.com/v21.0/${encodeURIComponent(cfg.waPhoneId)}/messages`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${cfg.waToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ messaging_product: 'whatsapp', to: phone, type: 'text', text: { body: text } }),
    signal: AbortSignal.timeout(15_000),
  });
  if (!r.ok) throw new ApiError(502, `WhatsApp could not send: ${(await r.json().catch(() => ({})))?.error?.message || r.status}`);
}
