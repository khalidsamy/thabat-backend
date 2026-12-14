/**
 * The two screens the door has. Plain HTML with no build step, no fonts or
 * scripts from anywhere else, and nothing on them that names the product: a
 * person who somehow found the path sees a login and learns nothing else.
 *
 * Every page carries a per-request nonce so the strict content policy can allow
 * exactly one inline script and nothing else.
 */

const escapeHtml = (value) =>
  String(value == null ? '' : value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

const STYLE = `
  :root { color-scheme: dark; }
  * { box-sizing: border-box; }
  body {
    margin: 0; min-height: 100vh; display: grid; place-items: center;
    background: #14100f; color: #f2ece9;
    font-family: system-ui, -apple-system, "Segoe UI", "Noto Naskh Arabic", "Noto Sans Arabic", Tahoma, sans-serif;
    padding: 24px;
  }
  .card { width: 100%; max-width: 380px; background: #1d1817; border: 1px solid #2e2726; border-radius: 18px; padding: 26px; }
  h1 { font-size: 22px; margin: 0 0 4px; font-weight: 700; }
  .hint { margin: 0 0 20px; color: #a79d99; font-size: 13px; }
  label { display: block; margin-bottom: 14px; font-size: 13px; color: #c9c0bc; }
  input {
    display: block; width: 100%; margin-top: 7px; padding: 13px 14px;
    background: #14100f; border: 1px solid #332c2b; border-radius: 11px;
    color: #f2ece9; font: inherit; font-size: 16px;
  }
  input:focus { outline: none; border-color: #73a89a; }
  button {
    width: 100%; padding: 14px; margin-top: 6px; border: 0; border-radius: 11px;
    background: #73a89a; color: #14100f; font: inherit; font-weight: 700; font-size: 15px; cursor: pointer;
  }
  button:disabled { opacity: .6; cursor: default; }
  button.quiet { background: transparent; border: 1px solid #332c2b; color: #c9c0bc; margin-top: 12px; font-weight: 500; }
  .msg { min-height: 20px; margin: 14px 0 0; font-size: 13px; color: #e5828c; }
  .ok { color: #73a89a; }
  .row { display: flex; justify-content: space-between; gap: 12px; padding: 11px 0; border-top: 1px solid #2a2423; font-size: 14px; }
  .row span:first-child { color: #a79d99; }
  .foot { margin: 18px 0 0; color: #6f6663; font-size: 12px; line-height: 1.6; }

  /* The dashboard reads on a phone and on a wide screen. */
  body.wide { place-items: start center; padding: 20px 16px 40px; }
  body.wide .card { max-width: 960px; padding: 22px; }
  .panel { border-top: 1px solid #2a2423; padding: 18px 0 6px; }
  .panel.first { border-top: 0; padding-top: 4px; }
  h2 { font-size: 13px; margin: 0 0 12px; font-weight: 600; color: #a79d99; }
  .pill { display: inline-block; padding: 2px 9px; border-radius: 99px; font-size: 11.5px; border: 1px solid #332c2b; color: #a79d99; }
  .pill.good { color: #73a89a; border-color: #2f4a43; }
  .pill.bad { color: #e5828c; border-color: #4a2f33; }
  .note { margin: 10px 0 0; font-size: 12.5px; color: #a79d99; line-height: 1.7; }
  bdi { unicode-bidi: isolate; }
`;

const shell = ({ title, nonce, body, wide }) => `<!doctype html>
<html lang="ar" dir="rtl">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<title>${escapeHtml(title)}</title>
<style>${STYLE}</style>
</head>
<body${wide ? ' class="wide"' : ''}>
<main class="card">
${body}
</main>
</body>
</html>`;

const loginPage = ({ base, nonce }) => shell({
  title: 'دخول',
  nonce,
  body: `
<h1>دخول</h1>
<p class="hint" id="step">الخطوة ١ من ٢: العبارة السرية</p>

<form id="s1" autocomplete="on">
  <label>اسم المستخدم
    <input name="username" autocomplete="username" autocapitalize="none" spellcheck="false" required>
  </label>
  <label>العبارة السرية
    <input name="password" type="password" autocomplete="current-password" required>
  </label>
  <button type="submit">التالي</button>
</form>

<form id="s2" hidden>
  <label>كود التطبيق أو كود استرجاع
    <input name="code" inputmode="text" autocomplete="one-time-code" autocapitalize="characters" spellcheck="false" required>
  </label>
  <button type="submit">دخول</button>
</form>

<p class="msg" id="msg" role="status"></p>

<script nonce="${nonce}">
(function () {
  var base = ${JSON.stringify(base)};
  var ticket = '';
  var msg = document.getElementById('msg');
  var step = document.getElementById('step');
  var s1 = document.getElementById('s1');
  var s2 = document.getElementById('s2');

  function say(text, good) {
    msg.textContent = text || '';
    msg.className = good ? 'msg ok' : 'msg';
  }

  async function post(path, body) {
    var res = await fetch(base + path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body || {}),
      credentials: 'same-origin'
    });
    var data = null;
    try { data = await res.json(); } catch (e) { data = null; }
    return { status: res.status, data: data || {} };
  }

  s1.addEventListener('submit', async function (event) {
    event.preventDefault();
    say('');
    var button = s1.querySelector('button');
    button.disabled = true;
    try {
      var out = await post('/api/login', {
        username: s1.username.value,
        password: s1.password.value
      });
      if (out.data.ok) {
        ticket = out.data.ticket;
        s1.hidden = true;
        s2.hidden = false;
        step.textContent = 'الخطوة ٢ من ٢: كود التطبيق';
        s2.code.focus();
      } else {
        say(out.data.message || 'مش قادر أدخّلك.', false);
      }
    } catch (error) {
      say('مفيش اتصال. جرّب تاني.', false);
    } finally {
      button.disabled = false;
    }
  });

  s2.addEventListener('submit', async function (event) {
    event.preventDefault();
    say('');
    var button = s2.querySelector('button');
    button.disabled = true;
    try {
      var out = await post('/api/verify', { ticket: ticket, code: s2.code.value });
      if (out.data.ok) {
        window.location.reload();
      } else {
        say(out.data.message || 'الكود مش صح.', false);
      }
    } catch (error) {
      say('مفيش اتصال. جرّب تاني.', false);
    } finally {
      button.disabled = false;
    }
  });
})();
</script>`,
});

/* ------------------------------------------------------------------ */
/* The dashboard. This preview carries service health and the owner's own */
/* session, and nothing about the people using the app.                  */
/* ------------------------------------------------------------------ */

const ar = (value) => Number(value).toLocaleString('ar-EG');

const oneDecimal = (value) =>
  Number(value).toLocaleString('ar-EG', { minimumFractionDigits: 1, maximumFractionDigits: 1 });

const megabytes = (bytes) => oneDecimal(Number(bytes) / (1024 * 1024));

const sizeLabel = (bytes) =>
  (Number(bytes) >= 1024 * 1024 ? `${megabytes(bytes)} ميجا` : `${ar(Math.round(Number(bytes) / 1024))} كيلو`);

const duration = (seconds) => {
  const total = Math.max(0, Math.round(Number(seconds) || 0));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  if (hours > 0) return `${ar(hours)} س ${ar(minutes)} د`;
  if (minutes > 0) return `${ar(minutes)} د`;
  return `${ar(total)} ث`;
};

const pill = (good, text) => `<span class="pill ${good ? 'good' : 'bad'}">${escapeHtml(text)}</span>`;

/**
 * A date and a time as two isolated runs. In a right-to-left page the bidi
 * algorithm reorders a mixed date string, so the time ends up in front of the
 * date; two <bdi> runs keep each part intact and in reading order.
 */
const stamp = (value) => {
  if (!value) return '—';
  const date = new Date(value);
  const day = date.toLocaleDateString('ar-EG', { day: '2-digit', month: '2-digit', year: 'numeric' });
  const time = date.toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit', hour12: false });
  return `<bdi>${escapeHtml(day)}</bdi> · <bdi>${escapeHtml(time)}</bdi>`;
};

const dashboardPage = ({
  base,
  nonce,
  username,
  sessionEndsAt,
  lastLoginAt,
  recoveryCodesLeft,
  data,
  dataError,
}) => {
  const health = data && data.health ? data.health : null;

  const servicePanel = `
    <section class="panel first">
      <h2>الخدمة</h2>
      <div class="row"><span>الواجهة</span><span>${health ? pill(true, 'شغّالة') : pill(false, 'مش متأكد')}</span></div>
      <div class="row"><span>قاعدة البيانات</span><span>${health && health.dbOk ? pill(true, 'متوصّلة') : pill(false, 'مش متوصّلة')}</span></div>
      ${health && health.dbLatencyMs !== null ? `<div class="row"><span>سرعة الرد</span><span>${escapeHtml(oneDecimal(health.dbLatencyMs))} مللي ثانية</span></div>` : ''}
      ${health && health.storageBytes !== null ? `<div class="row"><span>المساحة المستخدمة</span><span>${escapeHtml(sizeLabel(health.storageBytes))}</span></div>` : ''}
      ${health ? `<div class="row"><span>الذاكرة</span><span>${escapeHtml(ar(health.memoryMb))} ميجا</span></div>
      <div class="row"><span>شغّالة من</span><span>${escapeHtml(duration(health.uptimeSeconds))}</span></div>
      <div class="row"><span>إصدار Node</span><span>${escapeHtml(health.nodeVersion)}</span></div>` : ''}
    </section>`;

  const accountPanel = `
    <section class="panel">
      <h2>الحساب</h2>
      <div class="row"><span>المستخدم</span><span>${escapeHtml(username)}</span></div>
      <div class="row"><span>آخر دخول</span><span>${stamp(lastLoginAt)}</span></div>
      <div class="row"><span>الجلسة تنتهي</span><span>${stamp(sessionEndsAt)}</span></div>
      <div class="row"><span>أكواد الاسترجاع الباقية</span><span>${escapeHtml(ar(recoveryCodesLeft))}</span></div>
      <form id="out" method="post">
        <button type="submit">خروج</button>
      </form>
      <button class="quiet" id="all" type="button">خروج من كل الأجهزة</button>
    </section>`;

  return shell({
    title: 'نظرة عامة',
    nonce,
    wide: true,
    body: `
<h1>نظرة عامة</h1>
<p class="hint">حالة الخدمة وجلستك. مفيش هنا أي بيانات عن المستخدمين في النسخة دي.</p>
${dataError ? '<p class="note">حالة الخدمة مش جاهزة دلوقتي. جرّب تحديث الصفحة بعد شوية.</p>' : ''}
${servicePanel}
${accountPanel}

<p class="msg" id="msg" role="status"></p>

<button class="quiet" id="refresh" type="button">تحديث</button>

<p class="foot">
  الصفحة دي بتعرض حالة الخدمة والجلسة بس. أرقام المستخدمين مش موجودة في النسخة دي،
  ولا بتتقرأ من قاعدة البيانات أصلاً.
  ${data && data.checkedAt ? `آخر فحص: ${stamp(data.checkedAt)}.` : ''}
</p>

<script nonce="${nonce}">
(function () {
  var base = ${JSON.stringify(base)};
  var msg = document.getElementById('msg');

  async function post(path) {
    var res = await fetch(base + path, { method: 'POST', credentials: 'same-origin' });
    return res.ok;
  }

  document.getElementById('out').addEventListener('submit', async function (event) {
    event.preventDefault();
    await post('/api/logout');
    window.location.reload();
  });

  document.getElementById('all').addEventListener('click', async function () {
    var ok = await post('/api/logout-all');
    msg.textContent = ok ? 'تم الخروج من كل الأجهزة.' : 'مش قادر. جرّب تاني.';
    msg.className = ok ? 'msg ok' : 'msg';
    if (ok) setTimeout(function () { window.location.reload(); }, 1200);
  });

  document.getElementById('refresh').addEventListener('click', function () {
    window.location.reload();
  });
})();
</script>`,
  });
};

module.exports = { loginPage, dashboardPage, escapeHtml };
