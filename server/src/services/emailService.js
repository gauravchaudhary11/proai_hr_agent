import { config } from '../config.js';

// Email goes through Brevo's HTTPS API, not SMTP. Render's free plan blocks the SMTP ports 25, 465 and 587.
const BREVO_URL = 'https://api.brevo.com/v3/smtp/email';

export const isEmailConnected = () => Boolean(config.email.apiKey && config.email.from);

// Never throws. Returns { status: 'sent' | 'failed' | 'off', error }.
// "sent" means Brevo accepted the email. It does not prove that the person received it.
export async function sendEmail({ to, name, subject, text }) {
  if (!to) return { status: 'off', error: 'This employee has no email address.' };
  if (!isEmailConnected()) return { status: 'off', error: 'Email is not connected.' };
  if (to.endsWith('.example')) return { status: 'off', error: 'Demo address, so no email was sent.' };

  try {
    const response = await fetch(BREVO_URL, {
      method: 'POST',
      headers: { 'api-key': config.email.apiKey, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        sender: { email: config.email.from, name: config.email.fromName },
        to: [{ email: to, name }],
        subject: subject.replace(/\s+/g, ' '),
        htmlContent: `<div style="font-family:Arial,sans-serif;font-size:15px;line-height:1.5;white-space:pre-line">${escapeHtml(text)}</div>`
      }),
      signal: AbortSignal.timeout(10_000)
    });
    if (response.ok) return { status: 'sent' };
    console.error('Brevo error:', response.status);
    return { status: 'failed', error: errorMessage(response.status) };
  } catch {
    return { status: 'failed', error: 'The email service did not answer, so the email may not have been sent.' };
  }
}

function errorMessage(status) {
  if (status === 401 || status === 403) return 'Brevo refused the request. Check BREVO_API_KEY and the authorised IP addresses in Brevo.';
  if (status === 400) return 'Brevo rejected the email. Check that EMAIL_FROM is a verified sender.';
  if (status === 402 || status === 429) return 'The Brevo sending limit was reached. Try again later.';
  return 'The email service is unavailable right now.';
}

// Text written by people or AI must never become HTML.
function escapeHtml(text) {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}
