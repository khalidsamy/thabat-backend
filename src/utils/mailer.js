/**
 * Where a reset message leaves the building.
 *
 * The free host blocks outbound SMTP on 25, 465 and 587, so the transport is the
 * Gmail API over HTTPS. The credential comes from environment variables: the
 * host's filesystem is wiped on every deploy, and its environment is the only
 * durable place this app can read.
 *
 * Nothing is wired until all three of GMAIL_CLIENT_ID, GMAIL_CLIENT_SECRET and
 * GMAIL_REFRESH_TOKEN are set. canSend() is false until then, and every caller
 * must treat that as "cannot send" and say so, never as "sent".
 */
const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const SEND_URL = 'https://gmail.googleapis.com/gmail/v1/users/me/messages/send';

class MailNotConfigured extends Error {}

const env = (name) => String(process.env[name] || '').trim();

function canSend() {
  return Boolean(env('GMAIL_CLIENT_ID') && env('GMAIL_CLIENT_SECRET') && env('GMAIL_REFRESH_TOKEN'));
}

/** The address the message is sent as. Never a secret. */
function fromAddress() {
  return env('MAIL_FROM') || 'no-reply@thabat.app';
}

/**
 * Where a reply goes. He wants reset mail to point at his own mailbox, and a
 * Reply-To header does that without anyone signing in to it.
 */
function replyToAddress() {
  return env('MAIL_REPLY_TO');
}

async function accessToken() {
  const body = new URLSearchParams({
    client_id: env('GMAIL_CLIENT_ID'),
    client_secret: env('GMAIL_CLIENT_SECRET'),
    refresh_token: env('GMAIL_REFRESH_TOKEN'),
    grant_type: 'refresh_token',
  });
  const response = await fetch(TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body,
  });
  if (!response.ok) {
    throw new MailNotConfigured(`the mail provider refused the refresh (${response.status})`);
  }
  const payload = await response.json();
  if (!payload.access_token) throw new MailNotConfigured('no access token in the refresh');
  return payload.access_token;
}

/** RFC 822 text, base64url encoded the way the Gmail API wants it. */
function encodeMessage({ to, subject, text }) {
  const headers = [
    `To: ${to}`,
    `From: ${fromAddress()}`,
    `Subject: ${subject}`,
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset=UTF-8',
    'Content-Transfer-Encoding: 8bit',
  ];
  const replyTo = replyToAddress();
  if (replyTo) headers.push(`Reply-To: ${replyTo}`);
  const raw = `${headers.join('\r\n')}\r\n\r\n${text}`;
  return Buffer.from(raw, 'utf8').toString('base64url');
}

async function send({ to, subject, text }) {
  if (!canSend()) throw new MailNotConfigured('no mail transport is configured');
  const token = await accessToken();
  const response = await fetch(SEND_URL, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ raw: encodeMessage({ to, subject, text }) }),
  });
  if (!response.ok) {
    throw new MailNotConfigured(`the send was refused (${response.status})`);
  }
}

/**
 * The reset message. English first, then the same thing in Arabic, so one
 * message serves both languages the site runs in.
 */
async function sendPasswordReset({ to, link, code }) {
  const text = [
    'Choose a new password for your Thabat account. The link works once, for 30 minutes:',
    link,
    '',
    `If you would rather type a code, this one works once, for 10 minutes: ${code}`,
    '',
    'If you did not ask for this, ignore this message and nothing changes.',
    '',
    'اختر كلمة سر جديدة لحسابك في ثبات. اللينك شغّال مرة واحدة، ولمدة 30 دقيقة:',
    link,
    '',
    `ولو تحب تكتب كود، ده كود شغّال مرة واحدة ولمدة 10 دقايق: ${code}`,
    '',
    'لو مطلبتهوش، اتجاهله ومش هيحصل أي حاجة.',
  ].join('\n');
  await send({ to, subject: 'Thabat password reset / استعادة كلمة السر', text });
}

module.exports = { canSend, send, sendPasswordReset, fromAddress, MailNotConfigured };
