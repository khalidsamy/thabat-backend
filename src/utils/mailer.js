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
const BREVO_URL = 'https://api.brevo.com/v3/smtp/email';
const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const SEND_URL = 'https://gmail.googleapis.com/gmail/v1/users/me/messages/send';

class MailNotConfigured extends Error {}

const env = (name) => String(process.env[name] || '').trim();

function brevoKey() {
  return env('BREVO_API_KEY');
}

function canSend() {
  if (brevoKey()) return true;
  return Boolean(env('GMAIL_CLIENT_ID') && env('GMAIL_CLIENT_SECRET') && env('GMAIL_REFRESH_TOKEN'));
}

function senderName() {
  return env('MAIL_FROM_NAME') || 'Thabat';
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

/**
 * A header value as RFC 2047 encoded-words when it is not plain ASCII.
 *
 * A raw UTF-8 subject goes out as mojibake: the mailbox decodes the bytes as
 * Latin-1, so "استعادة" arrives as "Ø§Ø³ØªØ¹Ø§Ø¯Ø©". Headers are not the body;
 * they have no charset parameter, and the only way to carry non-ASCII is the
 * encoded-word form.
 */
function encodeHeaderValue(value) {
  // eslint-disable-next-line no-control-regex
  if (/^[\x20-\x7E]*$/.test(value)) return value;
  return `=?UTF-8?B?${Buffer.from(value, 'utf8').toString('base64')}?=`;
}

/** RFC 822 text, base64url encoded the way the Gmail API wants it. */
function encodeMessage({ to, subject, text }) {
  const headers = [
    `To: ${to}`,
    `From: ${encodeHeaderValue(senderName())} <${fromAddress()}>`,
    `Subject: ${encodeHeaderValue(subject)}`,
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset=UTF-8',
    'Content-Transfer-Encoding: 8bit',
  ];
  const replyTo = replyToAddress();
  if (replyTo) headers.push(`Reply-To: ${replyTo}`);
  const raw = `${headers.join('\r\n')}\r\n\r\n${text}`;
  return Buffer.from(raw, 'utf8').toString('base64url');
}

/**
 * Brevo over HTTPS. The sender address is verified once by the mailbox owner,
 * so the shop can send as it without anyone signing in to the mailbox.
 */
async function sendViaBrevo({ to, subject, text }) {
  const body = {
    sender: { name: senderName(), email: fromAddress() },
    to: [{ email: to }],
    subject,
    textContent: text,
  };
  const replyTo = replyToAddress();
  if (replyTo) body.replyTo = { email: replyTo };
  const response = await fetch(BREVO_URL, {
    method: 'POST',
    headers: { 'api-key': brevoKey(), 'Content-Type': 'application/json', accept: 'application/json' },
    body: JSON.stringify(body),
  });
  if (!response.ok) {
    throw new MailNotConfigured(`the send was refused (${response.status})`);
  }
}

async function send({ to, subject, text }) {
  if (!canSend()) throw new MailNotConfigured('no mail transport is configured');
  if (brevoKey()) return sendViaBrevo({ to, subject, text });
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
    'اختر كلمة سر جديدة لحسابك في ثبات. الرابط صالح لمرة واحدة، ولمدة 30 دقيقة:',
    link,
    '',
    `وإن كنت تفضل كتابة كود، فهذا كود صالح لمرة واحدة ولمدة 10 دقائق: ${code}`,
    '',
    'إن لم تطلبه، تجاهل هذه الرسالة ولن يتغير أي شيء.',
  ].join('\n');
  await send({ to, subject: 'Thabat password reset / استعادة كلمة السر', text });
}

module.exports = { canSend, send, sendPasswordReset, fromAddress, MailNotConfigured };
