/**
 * The screens the door has.
 *
 * Plain HTML rendered on the server, one stylesheet compiled from Tailwind and
 * inlined here, and one inline script per page allowed by a per-request nonce.
 * Nothing loads from another origin: the page carries its own type, its own
 * colour and its own behaviour.
 *
 * The look is the product's, not a generic admin panel: the same ink ground, the
 * same hairline rules and the same single green ink the app uses.
 */
const fs = require('fs');
const path = require('path');

const escapeHtml = (value) =>
  String(value == null ? '' : value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

/*
 * Compiled once at load: `npm run admin:css` writes this file.
 *
 * The file is served as its own same-origin response, licence banner intact.
 * Tailwind is MIT and that banner is the notice its licence expects to travel
 * with the output; it names tailwindcss.com, so the stylesheet cannot be
 * inlined into a page that must reference no other origin. The pages carry a
 * link to it instead, and the link is same-origin like everything else here.
 */
const ADMIN_CSS = fs.readFileSync(path.join(__dirname, 'admin.css'), 'utf8').trim();

const ar = (value) => Number(value).toLocaleString('ar-EG');

const oneDecimal = (value) =>
  Number(value).toLocaleString('ar-EG', { minimumFractionDigits: 1, maximumFractionDigits: 1 });

const megabytes = (bytes) => oneDecimal(Number(bytes) / (1024 * 1024));

const sizeLabel = (bytes) => (Number(bytes) >= 1024 * 1024
  ? `${megabytes(bytes)} ميجابايت`
  : `${ar(Math.round(Number(bytes) / 1024))} كيلوبايت`);

const duration = (seconds) => {
  const total = Math.max(0, Math.round(Number(seconds) || 0));
  const days = Math.floor(total / 86400);
  const hours = Math.floor((total % 86400) / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  if (days) return `${ar(days)} يوم و${ar(hours)} ساعة`;
  if (hours) return `${ar(hours)} ساعة و${ar(minutes)} دقيقة`;
  if (minutes) return `${ar(minutes)} دقيقة`;
  return `${ar(total)} ثانية`;
};

/**
 * A date and a time as two isolated runs. In a right-to-left page the bidi
 * algorithm reorders a mixed string, so the time ends up in front of the date;
 * two <bdi> runs keep each part intact and in reading order.
 */
const stamp = (value) => {
  if (!value) return '—';
  const date = new Date(value);
  const day = date.toLocaleDateString('ar-EG', { day: '2-digit', month: '2-digit', year: 'numeric' });
  const time = date.toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit', hour12: false });
  return `<bdi>${escapeHtml(day)}</bdi> · <bdi>${escapeHtml(time)}</bdi>`;
};

const day = (value) => {
  if (!value) return '—';
  return `<bdi>${escapeHtml(new Date(value).toLocaleDateString('ar-EG', { day: 'numeric', month: 'long', year: 'numeric' }))}</bdi>`;
};

/* A YYYY-MM-DD expiry day, rendered as a date without shifting across zones. */
const dayOf = (ymd) => {
  if (!ymd) return '—';
  const date = new Date(`${ymd}T12:00:00Z`);
  if (Number.isNaN(date.getTime())) return '—';
  return `<bdi>${escapeHtml(date.toLocaleDateString('ar-EG', {
    day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC',
  }))}</bdi>`;
};

const navLink = (href, label, active, badge = 0) => `<a href="${escapeHtml(href)}" class="whitespace-nowrap rounded-full px-2.5 py-1.5 text-xs transition-colors sm:px-3.5 sm:text-sm ${active
  ? 'bg-raised font-semibold text-text'
  : 'text-muted hover:bg-raised hover:text-text'}">${escapeHtml(label)}${badge
  ? `<span class="ms-1.5 inline-flex min-w-4 items-center justify-center rounded-full bg-accentink px-1.5 py-0.5 text-[0.65rem] font-bold leading-none text-text">${escapeHtml(ar(badge))}</span>`
  : ''}</a>`;

const shell = ({
  title, nonce, body, base, active, preview, assetBase, unread = 0,
}) => {
  const href = assetBase == null ? base : assetBase;
  return `<!doctype html>
<html lang="ar" dir="rtl">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<title>${escapeHtml(title)}</title>
<link rel="stylesheet" href="${escapeHtml(href)}/assets/admin.css">
</head>
<body>
<div class="mx-auto flex min-h-screen w-full max-w-5xl flex-col px-4 pb-12 pt-6 sm:px-6 sm:pt-8">
  ${preview ? `<p class="mb-5 flex flex-wrap items-center gap-2.5 rounded-2xl border border-accent/40 bg-raised px-4 py-3 text-sm">
    <span class="rounded-full bg-accentink px-2.5 py-0.5 text-xs font-bold text-text">معاينة</span>
    <span class="text-soft">بيانات وهمية للتجربة فقط. لا حساب حقيقي على هذه الشاشة.</span>
  </p>` : ''}
  ${base ? `<header class="mb-7 flex flex-wrap items-center gap-x-4 gap-y-3">
    <div class="flex items-baseline gap-2.5">
      <span class="text-lg font-bold tracking-tight">ثبات</span>
      <span class="text-sm text-muted">لوحة الإدارة</span>
    </div>
    <nav aria-label="الأقسام" class="ms-auto flex flex-wrap items-center justify-center gap-1 rounded-2xl border border-line bg-surface p-1 sm:rounded-full">
      ${navLink(`${base}/`, 'نظرة عامة', active === 'overview')}
      ${navLink(`${base}/accounts`, 'الحسابات', active === 'accounts')}
      ${navLink(`${base}/announcements`, 'الإعلانات', active === 'announcements')}
      ${navLink(`${base}/suggestions`, 'الاقتراحات', active === 'suggestions', unread)}
      ${navLink(`${base}/changes`, 'السجل', active === 'changes')}
    </nav>
  </header>` : ''}
  <main class="flex-1">
${body}
  </main>
  ${base ? `<footer class="mt-10 border-t border-line pt-4 text-xs leading-6 text-muted">
    جلسة واحدة في كل مرة. الباب لا يعرض شيئًا عن تقدّم أحد.
  </footer>` : ''}
</div>
</body>
</html>`;
};

const loginPage = ({ base, nonce }) => shell({
  title: 'دخول',
  nonce,
  base: '',
  assetBase: base,
  body: `
<div class="mx-auto mt-10 w-full max-w-sm rounded-2xl border border-line bg-surface p-6 shadow-[0_12px_32px_rgba(2,6,23,0.4)]">
  <h1 class="text-xl font-bold">دخول</h1>
  <p class="mt-1 mb-6 text-sm text-muted" id="step">الخطوة الأولى من اثنتين: العبارة السرية</p>

  <form id="s1" autocomplete="on" class="flex flex-col gap-4">
    <label class="flex flex-col gap-1.5 text-sm text-soft">اسم المستخدم
      <input name="username" autocomplete="username" autocapitalize="none" spellcheck="false" required
        class="h-12 w-full rounded-xl border border-line bg-ink px-3.5 text-base text-text placeholder:text-muted focus:border-line-strong">
    </label>
    <label class="flex flex-col gap-1.5 text-sm text-soft">العبارة السرية
      <input name="password" type="password" autocomplete="current-password" required
        class="h-12 w-full rounded-xl border border-line bg-ink px-3.5 text-base text-text focus:border-line-strong">
    </label>
    <button type="submit" class="mt-1 h-12 rounded-xl bg-accentink text-sm font-bold text-text transition-colors hover:brightness-110 disabled:opacity-60">التالي</button>
  </form>

  <form id="s2" hidden class="flex flex-col gap-4">
    <label class="flex flex-col gap-1.5 text-sm text-soft">كود التطبيق أو كود استرجاع
      <input name="code" inputmode="text" autocomplete="one-time-code" autocapitalize="characters" spellcheck="false" required
        class="h-12 w-full rounded-xl border border-line bg-ink px-3.5 text-center text-lg tracking-[0.2em] text-text focus:border-line-strong">
    </label>
    <button type="submit" class="mt-1 h-12 rounded-xl bg-accentink text-sm font-bold text-text transition-colors hover:brightness-110 disabled:opacity-60">دخول</button>
  </form>

  <p class="mt-4 min-h-5 text-sm text-rose" id="msg" role="status"></p>
</div>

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
    msg.className = good ? 'mt-4 min-h-5 text-sm text-accent' : 'mt-4 min-h-5 text-sm text-rose';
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
        step.textContent = 'الخطوة الثانية من اثنتين: كود التطبيق';
        s2.code.focus();
      } else {
        say(out.data.message || 'تعذّر الدخول بهذه البيانات.', false);
      }
    } catch (error) {
      say('لا يوجد اتصال. أعد المحاولة.', false);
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
        say(out.data.message || 'الرمز غير صحيح.', false);
      }
    } catch (error) {
      say('لا يوجد اتصال. أعد المحاولة.', false);
    } finally {
      button.disabled = false;
    }
  });
})();
</script>`,
});

/* ------------------------------------------------------------------ */
/* Overview: the service, the newest signups, and the owner's session.  */
/* ------------------------------------------------------------------ */

const card = 'rounded-2xl border border-line bg-surface';

const check = (ok, label) => `<li class="flex items-center justify-between gap-3 rounded-xl bg-raised px-3.5 py-2.5 text-sm">
  <span class="text-soft">${escapeHtml(label)}</span>
  <span class="inline-flex items-center gap-2 ${ok ? 'text-text' : 'text-rose'}">
    <i class="h-1.5 w-1.5 rounded-full ${ok ? 'bg-accent' : 'bg-rose'}"></i>${ok ? 'تعمل' : 'لا تستجيب'}
  </span>
</li>`;

const line = (label, value) => `<div class="flex items-center justify-between gap-4 border-t border-line py-3 text-sm first:border-t-0">
  <span class="text-muted">${escapeHtml(label)}</span>
  <span class="text-text">${value}</span>
</div>`;

const dashboardPage = ({
  base,
  nonce,
  username,
  sessionEndsAt,
  lastLoginAt,
  recoveryCodesLeft,
  data,
  dataError,
  preview = false,
  csrf = '',
  signups = null,
  notice = '',
  error = '',
  recent = { rows: [] },
  unread = 0,
}) => {
  const health = data && data.health ? data.health : null;
  const healthy = Boolean(health && health.dbOk);

  const signupRows = recent.rows.length
    ? recent.rows.map((row) => `<li class="grid grid-cols-1 gap-0.5 border-t border-line px-4 py-3 first:border-t-0 sm:grid-cols-[1.2fr_1.6fr_auto] sm:items-center sm:gap-4">
        <span class="truncate font-medium">${escapeHtml(row.name)}</span>
        <span dir="ltr" class="truncate text-sm text-muted text-right">${escapeHtml(row.email)}</span>
        <span class="text-sm text-muted sm:justify-self-end">${day(row.createdAt)}</span>
      </li>`).join('')
    : '<li class="px-4 py-10 text-center text-sm text-muted">لا توجد تسجيلات بعد.</li>';

  return shell({
    title: 'نظرة عامة',
    nonce,
    base,
    preview,
    unread,
    active: 'overview',
    body: `
<h1 class="sr-only">نظرة عامة</h1>
${noticeBar(notice)}
${error ? `<p class="mb-4 rounded-2xl border border-rose/40 bg-raised px-4 py-3 text-sm text-rose" role="alert">${escapeHtml(error)}</p>` : ''}
<div class="grid gap-4">
  <section class="${card} p-5">
    <div class="flex flex-wrap items-center justify-between gap-3">
      <h2 class="text-sm font-semibold text-muted">حالة الخدمة</h2>
      ${preview ? '<span class="shrink-0 whitespace-nowrap rounded-full border border-accent/40 px-3 py-1 text-xs text-soft">أرقام تجريبية</span>' : ''}
      <span class="inline-flex items-center gap-2 rounded-full border border-line px-3 py-1 text-xs text-soft">
        <i class="h-1.5 w-1.5 rounded-full ${healthy ? 'bg-accent' : 'bg-rose'}"></i>${healthy ? 'الخدمة تعمل' : 'تحتاج انتباهك'}
      </span>
    </div>
    <p class="mt-2 text-xl font-bold">${healthy ? 'كل شيء يعمل كما ينبغي' : 'هناك ما يحتاج انتباهك الآن'}</p>
    ${dataError ? '<p class="mt-2 text-sm text-rose">تعذّر قراءة حالة الخدمة الآن. حدّث الصفحة بعد قليل.</p>' : ''}
    <ul class="mt-4 grid gap-2.5 sm:grid-cols-2">
      ${check(true, 'الواجهة البرمجية')}
      ${check(healthy, 'قاعدة البيانات')}
    </ul>
    ${health ? `<dl class="mt-4 grid gap-x-8 sm:grid-cols-2">
      ${line('سرعة الاستجابة', `${escapeHtml(oneDecimal(health.dbLatencyMs || 0))} مللي ثانية`)}
      ${line('المساحة المستخدمة', health.storageBytes === null ? '—' : escapeHtml(sizeLabel(health.storageBytes)))}
      ${line('الذاكرة', `${escapeHtml(ar(health.memoryMb))} ميجابايت`)}
      ${line('مدة التشغيل', escapeHtml(duration(health.uptimeSeconds)))}
      ${line('إصدار Node', escapeHtml(health.nodeVersion))}
      ${line('آخر فحص', data && data.checkedAt ? stamp(data.checkedAt) : '—')}
    </dl>` : ''}
  </section>

  <section class="${card} p-5">
    <div class="flex flex-wrap items-center justify-between gap-3">
      <h2 class="text-sm font-semibold text-muted">التسجيل</h2>
      <span class="shrink-0 whitespace-nowrap rounded-full border px-2.5 py-0.5 text-xs ${signups && signups.signupsPaused ? 'border-rose/40 text-rose' : 'border-accent/50 text-accent'}">${signups && signups.signupsPaused ? 'متوقف' : 'مفتوح'}</span>
    </div>
    ${signups && signups.signupsPaused
    ? `<p class="mt-2 text-sm text-soft">${escapeHtml(signups.signupsPausedReason)}</p>
      <p class="mt-1 text-xs text-muted">أُوقف ${stamp(signups.signupsPausedAt)}</p>
      <form method="post" action="${escapeHtml(base)}/signups/resume" class="mt-3">
        <input type="hidden" name="_csrf" value="${escapeHtml(csrf)}">
        <button type="submit" class="h-11 rounded-xl border border-line px-5 text-sm text-soft transition-colors hover:bg-raised hover:text-text">فتح التسجيل</button>
      </form>
      <p class="mt-2 text-xs leading-6 text-muted">من يحاول التسجيل الآن يرى رسالة أن التسجيل متوقف، ولا يُنشأ له حساب.</p>`
    : `<p class="mt-2 text-sm text-muted">الحسابات الجديدة تُفتح الآن.</p>
      <form method="post" action="${escapeHtml(base)}/signups/pause" class="mt-3 grid gap-2.5">
        <input type="hidden" name="_csrf" value="${escapeHtml(csrf)}">
        <label class="flex flex-col gap-1.5 text-sm text-soft">سبب الإيقاف
          <textarea name="reason" rows="2" maxlength="200" required
            class="w-full rounded-xl border border-line bg-ink px-3.5 py-3 text-base leading-7 text-text placeholder:text-muted focus:border-line-strong"></textarea>
        </label>
        <div><button type="submit" class="h-11 rounded-xl border border-rose/50 px-5 text-sm font-semibold text-rose transition-colors hover:bg-raised">إيقاف التسجيل</button></div>
      </form>
      <p class="mt-2 text-xs leading-6 text-muted">الإيقاف يمنع إنشاء حسابات جديدة فقط، ولا يمنع من له حساب من الدخول.</p>`}
  </section>

  <section class="${card} overflow-hidden">
    <div class="flex items-center justify-between gap-4 px-4 pb-3 pt-5">
      <h2 class="text-sm font-semibold text-muted">أحدث التسجيلات</h2>
      <a href="${escapeHtml(base)}/accounts" class="text-sm text-accent hover:underline">كل الحسابات ‹</a>
    </div>
    <ul>${signupRows}</ul>
  </section>

  <section class="${card} p-5">
    <h2 class="text-sm font-semibold text-muted">جلستك</h2>
    <dl class="mt-2">
      ${line('المستخدم', escapeHtml(username))}
      ${line('آخر دخول', stamp(lastLoginAt))}
      ${line('تنتهي الجلسة', stamp(sessionEndsAt))}
      ${line('أكواد الاسترجاع المتبقية', escapeHtml(ar(recoveryCodesLeft)))}
    </dl>
    <div class="mt-4 flex flex-wrap gap-2.5">
      <form id="out" method="post" class="contents"><button type="submit" class="h-11 rounded-xl border border-line px-4 text-sm text-soft transition-colors hover:bg-raised hover:text-text">خروج</button></form>
      <button id="all" type="button" class="h-11 rounded-xl border border-line px-4 text-sm text-soft transition-colors hover:bg-raised hover:text-text">خروج من كل الأجهزة</button>
      <button id="refresh" type="button" class="h-11 rounded-xl bg-accentink px-4 text-sm font-semibold text-text transition-colors hover:brightness-110">تحديث</button>
    </div>
    <p class="mt-3 min-h-5 text-sm text-accent" id="msg" role="status"></p>
  </section>
</div>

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
    msg.textContent = ok ? 'تم الخروج من كل الأجهزة.' : 'تعذّر تنفيذ الطلب. أعد المحاولة.';
    msg.className = ok ? 'mt-3 min-h-5 text-sm text-accent' : 'mt-3 min-h-5 text-sm text-rose';
    if (ok) setTimeout(function () { window.location.reload(); }, 1200);
  });

  document.getElementById('refresh').addEventListener('click', function () {
    window.location.reload();
  });
})();
</script>`,
  });
};

/* ------------------------------------------------------------------ */
/* Accounts: a read-only list of name, email and registration date.     */
/* ------------------------------------------------------------------ */

const accountsPage = ({
  base, nonce, rows, page, pages, q = '', from = '', to = '', csrf = '', preview = false,
}) => {
  const rowsHtml = rows.length
    ? rows.map((row) => `<li class="grid grid-cols-1 gap-0.5 border-t border-line px-4 py-3.5 first:border-t-0 sm:grid-cols-[1.1fr_1.7fr_auto_auto] sm:items-center sm:gap-4">
        <a href="${escapeHtml(base)}/accounts/${escapeHtml(String(row._id))}" class="truncate font-medium hover:text-accent">${escapeHtml(row.name)}</a>
        <span dir="ltr" class="truncate text-sm text-muted text-right">${escapeHtml(row.email)}</span>
        <span class="text-sm text-muted sm:justify-self-end">${day(row.createdAt)}</span>
        <span class="sm:justify-self-end">${row.suspendedAt ? '<span class="whitespace-nowrap rounded-full border border-rose/40 px-2.5 py-0.5 text-xs text-rose">موقوف</span>' : ''}</span>
      </li>`).join('')
    : `<li class="px-4 py-14 text-center text-sm text-muted">${q || from || to ? 'لا توجد حسابات مطابقة لهذه التصفية.' : 'لا توجد حسابات بعد.'}</li>`;

  const fields = { q, from, to };
  const filtered = Boolean(q || from || to);

  const pager = pages > 1
    ? `<nav class="mt-4 flex items-center justify-between gap-3 text-sm" aria-label="التنقل بين الصفحات">
        ${page > 1 ? pagerButton(base, '/accounts', fields, page - 1, 'الأحدث ‹', csrf) : '<span></span>'}
        <span class="text-muted">صفحة ${escapeHtml(ar(page))} من ${escapeHtml(ar(pages))}</span>
        ${page < pages ? pagerButton(base, '/accounts', fields, page + 1, 'الأقدم ›', csrf) : '<span></span>'}
      </nav>`
    : '';

  return shell({
    title: 'الحسابات',
    nonce,
    base,
    preview,
    active: 'accounts',
    body: `
<h1 class="sr-only">الحسابات</h1>
<form method="post" action="${escapeHtml(base)}/accounts" class="mb-4 grid gap-2.5 sm:grid-cols-[1.6fr_auto_auto_auto] sm:items-end">
  <input type="hidden" name="_csrf" value="${escapeHtml(csrf)}">
  <label class="flex flex-col gap-1.5 text-sm text-soft">الاسم أو البريد الإلكتروني
    <input id="q" name="q" value="${escapeHtml(q)}" type="search" placeholder="ابحث بالاسم أو البريد"
      class="h-12 w-full rounded-xl border border-line bg-surface px-4 text-base text-text placeholder:text-muted focus:border-line-strong sm:h-11">
  </label>
  <label class="flex flex-col gap-1.5 text-sm text-soft">من تاريخ
    <input name="from" type="date" value="${escapeHtml(from)}"
      class="h-12 w-full rounded-xl border border-line bg-surface px-3.5 text-base text-text focus:border-line-strong sm:h-11 sm:w-44">
  </label>
  <label class="flex flex-col gap-1.5 text-sm text-soft">إلى تاريخ
    <input name="to" type="date" value="${escapeHtml(to)}"
      class="h-12 w-full rounded-xl border border-line bg-surface px-3.5 text-base text-text focus:border-line-strong sm:h-11 sm:w-44">
  </label>
  <button type="submit" class="h-12 rounded-xl bg-accentink px-6 text-sm font-semibold text-text transition-colors hover:brightness-110 sm:h-11">تصفية</button>
</form>

<div class="mb-3 flex flex-wrap items-center justify-between gap-2 text-sm text-muted">
  <p>${filtered
    ? `نتائج التصفية${q ? ` عن «${escapeHtml(q)}»` : ''}${from ? ` من ${dayOf(from)}` : ''}${to ? ` إلى ${dayOf(to)}` : ''}`
    : 'أحدث التسجيلات أولًا'}</p>
  ${filtered ? `<form method="post" action="${escapeHtml(base)}/accounts" class="contents">
    <input type="hidden" name="_csrf" value="${escapeHtml(csrf)}">
    <button type="submit" class="text-sm text-accent hover:underline">إلغاء التصفية</button>
  </form>` : '<p>الاسم والبريد وتاريخ التسجيل فقط</p>'}
</div>

<ul class="overflow-hidden rounded-2xl border border-line bg-surface">${rowsHtml}</ul>
${pager}`,
  });
};

/* ------------------------------------------------------------------ */
/* One account: the same three fields, its state, and the two actions.  */
/* ------------------------------------------------------------------ */

const accountPage = ({
  base, nonce, preview = false, csrf = '', account, notice = '', error = '', reason = '',
}) => {
  const suspended = Boolean(account.suspendedAt);
  const locked = Boolean(account.protected);

  return shell({
    title: 'حساب',
    nonce,
    base,
    preview,
    active: 'accounts',
    body: `
<h1 class="sr-only">حساب</h1>
${noticeBar(notice)}
${error ? `<p class="mb-4 rounded-2xl border border-rose/40 bg-raised px-4 py-3 text-sm text-rose" role="alert">${escapeHtml(error)}</p>` : ''}

<section class="${card} p-5">
  <div class="flex flex-wrap items-center justify-between gap-3">
    <h2 class="text-sm font-semibold text-muted">الحساب</h2>
    <span class="flex shrink-0 items-center gap-2">
      ${locked ? '<span class="whitespace-nowrap rounded-full border border-line-strong px-2.5 py-0.5 text-xs text-muted">محمي</span>' : ''}
      <span class="whitespace-nowrap rounded-full border px-2.5 py-0.5 text-xs ${suspended ? 'border-rose/40 text-rose' : 'border-accent/50 text-accent'}">${suspended ? 'موقوف' : 'نشط'}</span>
    </span>
  </div>
  <dl class="mt-3">
    ${line('الاسم', escapeHtml(account.name))}
    ${line('البريد الإلكتروني', `<span dir="ltr">${escapeHtml(account.email)}</span>`)}
    ${line('تاريخ التسجيل', day(account.createdAt))}
    ${suspended ? line('أُوقف في', stamp(account.suspendedAt)) : ''}
    ${suspended && account.suspensionReason ? line('سبب الإيقاف', escapeHtml(account.suspensionReason)) : ''}
    ${suspended && account.suspendedBy ? line('أوقفه', escapeHtml(account.suspendedBy)) : ''}
  </dl>

  ${suspended
    ? `<form method="post" action="${escapeHtml(base)}/accounts/${escapeHtml(String(account._id))}/reactivate" class="mt-5">
        <input type="hidden" name="_csrf" value="${escapeHtml(csrf)}">
        <input type="hidden" name="id" value="${escapeHtml(String(account._id))}">
        <button type="submit" class="h-11 rounded-xl bg-accentink px-5 text-sm font-semibold text-text transition-colors hover:brightness-110">إعادة الحساب</button>
      </form>
      <p class="mt-2 text-xs leading-6 text-muted">يعود الحساب كما كان تمامًا: لم يُحذف شيء ولم تتغيّر بياناته. يُسجَّل الإجراء في السجل.</p>`
    : locked
    ? `<p class="mt-5 rounded-2xl border border-line bg-ink px-4 py-3 text-sm leading-7 text-soft">هذا حساب محمي: لا يمكن إيقافه من هنا.</p>
      <p class="mt-2 text-xs leading-6 text-muted">الحماية تشمل حساب صاحب التطبيق وكل من يدخل من باب الإدارة، ولا تعتمد على إعدادات البيئة.</p>`
    : `<form method="post" action="${escapeHtml(base)}/accounts/${escapeHtml(String(account._id))}/suspend" class="mt-5 grid gap-3">
        <input type="hidden" name="_csrf" value="${escapeHtml(csrf)}">
        <input type="hidden" name="id" value="${escapeHtml(String(account._id))}">
        <label class="flex flex-col gap-1.5 text-sm text-soft">سبب الإيقاف
          <textarea name="reason" rows="3" maxlength="200" required
            class="w-full rounded-xl border border-line bg-ink px-3.5 py-3 text-base leading-7 text-text placeholder:text-muted focus:border-line-strong">${escapeHtml(reason)}</textarea>
          <span class="text-xs leading-6 text-muted">مطلوب، ويُحفظ في السجل. لا يراه صاحب الحساب.</span>
        </label>
        <div>
          <button type="submit" class="h-11 rounded-xl border border-rose/50 px-5 text-sm font-semibold text-rose transition-colors hover:bg-raised">إيقاف الحساب</button>
        </div>
      </form>
      <p class="mt-3 text-xs leading-6 text-muted">الإيقاف يمنع الدخول فورًا وينهي الجلسات المفتوحة، ولا يحذف الحساب ولا يمسّ بيانات الحفظ. قابل للعكس.</p>`}
</section>

<a href="${escapeHtml(base)}/accounts" class="mt-4 inline-flex h-11 items-center rounded-xl border border-line px-5 text-sm text-soft transition-colors hover:bg-raised hover:text-text">رجوع إلى الحسابات</a>`,
  });
};

const pagerButton = (base, path, fields, target, label, csrf = '') => `<form method="post" action="${escapeHtml(base)}${escapeHtml(path)}" class="contents">
  <input type="hidden" name="_csrf" value="${escapeHtml(csrf)}">
  ${Object.entries({ ...fields, page: target })
    .map(([name, value]) => `<input type="hidden" name="${escapeHtml(name)}" value="${escapeHtml(String(value == null ? '' : value))}">`)
    .join('')}
  <button type="submit" class="rounded-xl border border-line px-4 py-2.5 text-soft hover:bg-raised hover:text-text">${escapeHtml(label)}</button>
</form>`;

const noticeBar = (notice) => (notice
  ? `<p class="mb-4 rounded-2xl border border-accent/40 bg-raised px-4 py-3 text-sm text-soft" role="status">${escapeHtml(notice)}</p>`
  : '');

const bannerPreview = (announcement) => `<div class="rounded-2xl border border-accent/30 bg-raised p-4">
  <div class="flex items-start justify-between gap-3">
    <div class="min-w-0">
      <p class="font-semibold">${escapeHtml(announcement.title)}</p>
      <p class="mt-1.5 text-sm leading-6 text-soft">${escapeHtml(announcement.body)}</p>
    </div>
    <span aria-hidden="true" class="shrink-0 text-muted">✕</span>
  </div>
</div>`;

const stateChip = (state) => {
  const map = {
    draft: ['مسودة', 'border-line text-muted'],
    live: ['منشور', 'border-accent/50 text-accent'],
    over: ['انتهى', 'border-line text-soft'],
    archived: ['مؤرشف', 'border-line text-muted'],
  };
  const [label, tone] = map[state] || map.draft;
  return `<span class="shrink-0 whitespace-nowrap rounded-full border px-2.5 py-0.5 text-xs ${tone}">${label}</span>`;
};

/*
 * The announcement itself, as content rather than as a notification.
 *
 * The banner rendering above carries a dismiss glyph, which is right on the
 * preview panel where the point is how it will look in the app. On the screen
 * where the owner is about to publish, a dismissible-looking card reads as a
 * toast that happens to be on the page, so this block says plainly what it is:
 * the announcement, its exact text, and when that text was last edited.
 */
const announcementBlock = (announcement, label) => `<div class="rounded-2xl border border-line bg-ink p-4">
  <p class="text-xs text-muted">${escapeHtml(label)}</p>
  <p class="mt-2 text-base font-semibold leading-7">${escapeHtml(announcement.title)}</p>
  <p class="mt-1.5 text-sm leading-7 text-soft">${escapeHtml(announcement.body)}</p>
  <p class="mt-2 text-xs text-muted">${announcement.expiresOn
  ? `ينتهي في ${dayOf(announcement.expiresOn)}`
  : 'بلا تاريخ انتهاء.'}</p>
  <p class="mt-1 text-xs text-muted">آخر تعديل في هذا النص: ${stamp(announcement.updatedAt)}</p>
</div>`;

const ACTION_LABEL = {
  'announcement.draft': 'مسودة محفوظة',
  'announcement.publish': 'نشر إعلان',
  'announcement.remove': 'إزالة إعلان',
  'account.suspend': 'إيقاف حساب',
  'account.reactivate': 'إعادة حساب',
  'signups.pause': 'إيقاف التسجيل',
  'signups.resume': 'فتح التسجيل',
  'suggestion.archive': 'أرشفة اقتراح',
  'suggestion.restore': 'استرجاع اقتراح',
};

const announcementsPage = ({
  base, nonce, preview = false, draft = null, live = null, archived = [], over = false,
  notice = '', error = '', values = null, csrf = '', version = '',
}) => {
  const title = values ? values.title : (draft ? draft.title : '');
  const body = values ? values.body : (draft ? draft.body : '');
  const expiry = values ? (values.expiresOn || '') : ((draft && draft.expiresOn) || '');
  const remaining = 400 - String(body || '').length;

  const archivedList = archived.length
    ? `<ul class="mt-3 grid gap-2">
      ${archived.map((row) => `<li class="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line px-3.5 py-2.5 text-sm">
        <span class="min-w-0 truncate text-soft">${escapeHtml(row.title)}</span>
        <span class="text-xs text-muted">${stamp(row.archivedAt)}</span>
      </li>`).join('')}
    </ul>`
    : '<p class="mt-3 text-sm text-muted">لا يوجد إعلان مؤرشف بعد.</p>';

  return shell({
    title: 'الإعلانات',
    nonce,
    base,
    preview,
    active: 'announcements',
    body: `
<h1 class="sr-only">الإعلانات</h1>
${noticeBar(notice)}
${error ? `<p class="mb-4 rounded-2xl border border-rose/40 bg-raised px-4 py-3 text-sm text-rose" role="alert">${escapeHtml(error)}</p>` : ''}

<div class="grid gap-4 lg:grid-cols-2">
  <section class="${card} p-5">
    <div class="flex flex-wrap items-center justify-between gap-3">
      <h2 class="text-sm font-semibold text-muted">إعلان جديد</h2>
      ${draft ? stateChip('draft') : '<span class="text-xs text-muted">لم تُحفظ مسودة بعد</span>'}
    </div>
    <form method="post" action="${escapeHtml(base)}/announcements/draft" class="mt-4 grid gap-3">
      <input type="hidden" name="_csrf" value="${escapeHtml(csrf)}">
      <input type="hidden" name="version" value="${escapeHtml(version)}">
      <label class="flex flex-col gap-1.5 text-sm text-soft">العنوان
        <input name="title" value="${escapeHtml(title)}" maxlength="80" required
          class="h-12 w-full rounded-xl border border-line bg-ink px-3.5 text-base text-text placeholder:text-muted focus:border-line-strong">
      </label>
      <label class="flex flex-col gap-1.5 text-sm text-soft">النص
        <textarea name="body" rows="4" maxlength="400" required
          class="w-full rounded-xl border border-line bg-ink px-3.5 py-3 text-base leading-7 text-text placeholder:text-muted focus:border-line-strong">${escapeHtml(body)}</textarea>
      </label>
      <label class="flex flex-col gap-1.5 text-sm text-soft">ينتهي في
        <input id="expiresOn" name="expiresOn" type="date" value="${escapeHtml(expiry)}"
          class="h-12 w-full rounded-xl border border-line bg-ink px-3.5 text-base text-text focus:border-line-strong sm:max-w-56">
        <span id="expiryWords" class="text-xs leading-6 text-muted" aria-live="polite">${expiry
    ? `ينتهي في ${dayOf(expiry)}`
    : 'آخر يوم يظهر فيه. اتركه فارغًا فقط إن كان بلا نهاية.'}</span>
      </label>
      <div class="flex flex-wrap items-center gap-3">
        <button type="submit" class="h-11 rounded-xl bg-accentink px-5 text-sm font-semibold text-text transition-colors hover:brightness-110">حفظ المسودة</button>
        <span class="text-xs text-muted">${escapeHtml(ar(Math.max(0, remaining)))} حرفًا متبقيًا</span>
      </div>
    </form>
  </section>

  <section class="${card} p-5">
    <h2 class="text-sm font-semibold text-muted">كما يظهر داخل التطبيق</h2>
    <div class="mt-3">
      ${title || body
    ? bannerPreview({ title: title || 'بلا عنوان', body: body || '…' })
    : '<p class="rounded-2xl border border-dashed border-line px-4 py-8 text-center text-sm text-muted">اكتب عنوانًا ونصًا لتراه هنا.</p>'}
    </div>
    <p class="mt-2 text-xs text-muted">${expiry ? `ينتهي في ${dayOf(expiry)}` : 'بلا تاريخ انتهاء'}</p>
    <p class="mt-3 text-xs leading-6 text-muted">هذه معاينة داخل اللوحة فقط. التطبيق العام لا يقرأ الإعلانات بعد، فلا يراه أحد هناك.</p>
    ${draft ? `<form method="post" action="${escapeHtml(base)}/announcements/publish" class="mt-3">
      <input type="hidden" name="id" value="${escapeHtml(String(draft._id))}">
      <button type="submit"
        class="h-11 rounded-xl border border-accent/50 px-5 text-sm font-semibold text-accent transition-colors hover:bg-raised">نشر الآن</button>
    </form>` : ''}
  </section>
</div>

<section class="${card} mt-4 p-5">
  <div class="flex flex-wrap items-center justify-between gap-3">
    <h2 class="text-sm font-semibold text-muted">المنشور الآن</h2>
    ${live ? stateChip(over ? 'over' : 'live') : ''}
  </div>
  ${live
    ? `<div class="mt-3">${bannerPreview(live)}</div>
      <div class="mt-3 flex flex-wrap items-center gap-3">
        <form method="post" action="${escapeHtml(base)}/announcements/remove">
          <input type="hidden" name="_csrf" value="${escapeHtml(csrf)}">
          <input type="hidden" name="id" value="${escapeHtml(String(live._id))}">
          <button type="submit"
            class="h-11 rounded-xl border border-line px-5 text-sm text-soft transition-colors hover:bg-raised hover:text-text">إزالة الآن</button>
        </form>
        <span class="text-xs text-muted">نُشر ${stamp(live.publishedAt)}</span>
      </div>
      <p class="mt-2 text-xs leading-6 ${over ? 'text-rose' : 'text-muted'}">${over
    ? `انتهى في ${dayOf(live.expiresOn)}، ولم يعد يُعرض. أزله ليتحرر مكانه.`
    : (live.expiresOn ? `ينتهي في ${dayOf(live.expiresOn)}.` : 'بلا تاريخ انتهاء.')}</p>
      <p class="mt-1 text-xs leading-6 text-muted">الإزالة لا تمحو شيئًا: النص يبقى في السجل وفي الأرشيف.</p>`
    : '<p class="mt-3 text-sm text-muted">لا يوجد إعلان منشور في اللوحة الآن.</p>'}
  <div class="mt-5 border-t border-line pt-4">
    <h3 class="text-sm font-semibold text-muted">آخر ما أُزيل</h3>
    ${archivedList}
  </div>
</section>

<script nonce="${nonce}">
(function () {
  // The picker speaks the browser's format. The words beside it are the ones he
  // can check, and they are the same words the published card uses.
  var field = document.getElementById('expiresOn');
  var words = document.getElementById('expiryWords');
  if (!field || !words) return;

  var show = function () {
    var value = field.value;
    if (!value) {
      words.textContent = 'آخر يوم يظهر فيه. اتركه فارغًا فقط إن كان بلا نهاية.';
      return;
    }
    var day = new Date(value + 'T12:00:00Z');
    if (isNaN(day.getTime())) {
      words.textContent = 'تاريخ غير صحيح.';
      return;
    }
    words.textContent = 'ينتهي في ' + day.toLocaleDateString('ar-EG', {
      day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC'
    });
  };

  field.addEventListener('input', show);
  field.addEventListener('change', show);
})();
</script>
`,
  });
};

/*
 * The step between a click and a write.
 *
 * Publishing or removing changes what every person using the app sees, so it is
 * never one click: the screen shows exactly what would change, names what would
 * be replaced, and only the confirm button carries the flag the server acts on.
 * It is a page, not a browser dialog, so it works with scripts off.
 */
const confirmPage = ({
  base, nonce, preview = false, id, announcement, replaces = null, csrf = '', ticket = '', version = '',
}) => {
  const publishing = true;
  return shell({
    title: 'تأكيد النشر',
    nonce,
    base,
    preview,
    active: 'announcements',
    body: `
<h1 class="sr-only">${publishing ? 'تأكيد النشر' : 'تأكيد الإزالة'}</h1>
<section class="${card} mx-auto max-w-xl p-6">
  <h2 class="text-lg font-bold">${publishing ? 'انشر هذا الإعلان؟' : 'أزل هذا الإعلان؟'}</h2>
  <p class="mt-1.5 text-sm leading-6 text-muted">${publishing
    ? 'سيُسجَّل هذا الإعلان كمنشور في لوحة الإدارة.'
    : 'سيتوقف تسجيله كمنشور في اللوحة، ويبقى في السجل.'}</p>
  <p class="mt-1 text-sm leading-6 text-muted">التطبيق العام لا يقرأ الإعلانات بعد، فلن يراه أحد هناك حتى يُربط.</p>
  ${preview ? '<p class="mt-3 rounded-xl border border-accent/40 bg-raised px-3.5 py-2.5 text-xs leading-6 text-soft">نسخة معاينة محلية: البيانات وهمية، ولا يظهر هذا الإعلان لأي شخص.</p>' : ''}

  <div class="mt-4">${announcementBlock(
    announcement,
    publishing ? 'الإعلان الذي سيُنشر' : 'الإعلان المنشور الآن',
  )}</div>
  ${publishing && replaces ? `<p class="mt-3 text-sm text-muted">سيُستبدل بالإعلان الحالي «${escapeHtml(replaces)}».</p>` : ''}

  <div class="mt-5 flex flex-wrap items-center gap-2.5">
    <form method="post" action="${escapeHtml(base)}/announcements/${publishing ? 'publish' : 'remove'}">
      <input type="hidden" name="_csrf" value="${escapeHtml(csrf)}">
      <input type="hidden" name="id" value="${escapeHtml(String(id))}">
      <input type="hidden" name="ticket" value="${escapeHtml(ticket)}">
      <input type="hidden" name="version" value="${escapeHtml(version)}">
      <button type="submit" class="h-11 rounded-xl bg-accentink px-5 text-sm font-semibold text-text transition-colors hover:brightness-110">${publishing ? 'نعم، انشر' : 'نعم، أزل'}</button>
    </form>
    <a href="${escapeHtml(base)}/announcements" class="inline-flex h-11 items-center rounded-xl border border-line px-5 text-sm text-soft transition-colors hover:bg-raised hover:text-text">إلغاء</a>
  </div>
</section>`,
  });
};

const staleFormPage = ({ base, nonce, preview = false }) => shell({
  title: 'أعد المحاولة',
  nonce,
  base,
  preview,
  active: 'announcements',
  body: `
<h1 class="sr-only">أعد المحاولة</h1>
<section class="${card} mx-auto max-w-xl p-6">
  <h2 class="text-lg font-bold">انتهت صلاحية الصفحة</h2>
  <p class="mt-2 text-sm leading-6 text-muted">لم يُنفَّذ شيء. أعد تحميل الصفحة وحاول مرة أخرى.</p>
  <a href="${escapeHtml(base)}/announcements" class="mt-5 inline-flex h-11 items-center rounded-xl border border-line px-5 text-sm text-soft hover:bg-raised hover:text-text">رجوع</a>
</section>`,
});

/*
 * The step between a click and a write, for anything that is not an
 * announcement. Same rules: a page, not a browser dialog; the exact subject on
 * screen; and only the confirm button carries the ticket the server acts on.
 */
const confirmWritePage = ({
  base, nonce, preview = false, csrf = '', ticket = '', actionPath, fields = {},
  active, title, question, lead, subjectHtml, note, confirmLabel, backHref,
}) => shell({
  title,
  nonce,
  base,
  preview,
  active,
  body: `
<h1 class="sr-only">${escapeHtml(question)}</h1>
<section class="${card} mx-auto max-w-xl p-6">
  <h2 class="text-lg font-bold">${escapeHtml(question)}</h2>
  <p class="mt-1.5 text-sm leading-6 text-muted">${escapeHtml(lead)}</p>
  ${preview ? '<p class="mt-3 rounded-xl border border-accent/40 bg-raised px-3.5 py-2.5 text-xs leading-6 text-soft">نسخة معاينة محلية: البيانات وهمية، ولا يتأثر أي شخص.</p>' : ''}
  <div class="mt-4">${subjectHtml}</div>
  ${note ? `<p class="mt-3 text-sm leading-6 text-muted">${escapeHtml(note)}</p>` : ''}
  <div class="mt-5 flex flex-wrap items-center gap-2.5">
    <form method="post" action="${escapeHtml(base)}${escapeHtml(actionPath)}">
      <input type="hidden" name="_csrf" value="${escapeHtml(csrf)}">
      <input type="hidden" name="ticket" value="${escapeHtml(ticket)}">
      ${Object.entries(fields)
    .map(([name, value]) => `<input type="hidden" name="${escapeHtml(name)}" value="${escapeHtml(String(value == null ? '' : value))}">`)
    .join('')}
      <button type="submit" class="h-11 rounded-xl bg-accentink px-5 text-sm font-semibold text-text transition-colors hover:brightness-110">${escapeHtml(confirmLabel)}</button>
    </form>
    <a href="${escapeHtml(base)}${escapeHtml(backHref)}" class="inline-flex h-11 items-center rounded-xl border border-line px-5 text-sm text-soft transition-colors hover:bg-raised hover:text-text">إلغاء</a>
  </div>
</section>`,
});

/* ------------------------------------------------------------------ */
/* The change log: what the owner did, newest first, never edited.      */
/* ------------------------------------------------------------------ */

const changesPage = ({ base, nonce, preview = false, rows = [], page = 1, pages = 1 }) => {
  const rowsHtml = rows.length
    ? rows.map((row) => {
      const label = ACTION_LABEL[row.action] || row.action;
      const tone = row.action === 'announcement.publish' ? 'text-accent' : 'text-soft';
      return `<li class="grid grid-cols-1 gap-1 border-t border-line px-4 py-3.5 first:border-t-0 sm:grid-cols-[1fr_auto] sm:items-center sm:gap-4">
        <span class="min-w-0">
          <span class="text-sm font-medium ${tone}">${escapeHtml(label)}</span>
          ${row.summary ? `<span class="ms-2 truncate text-sm text-muted">${escapeHtml(row.summary)}</span>` : ''}
          ${row.detail ? `<span class="block text-xs text-muted">استُبدل: ${escapeHtml(row.detail)}</span>` : ''}
          ${row.body ? `<details class="mt-1.5">
            <summary class="cursor-pointer text-xs text-muted">النص كما نُشر</summary>
            <p class="mt-1.5 whitespace-pre-line text-xs leading-6 text-soft">${escapeHtml(row.body)}</p>
            ${row.expiresOn ? `<p class="mt-1 text-xs text-muted">ينتهي في ${dayOf(row.expiresOn)}</p>` : ''}
          </details>` : ''}
        </span>
        <span class="text-xs text-muted sm:justify-self-end">${stamp(row.at)}</span>
      </li>`;
    }).join('')
    : '<li class="px-4 py-14 text-center text-sm text-muted">لا توجد تغييرات بعد.</li>';

  const pager = pages > 1
    ? `<nav class="mt-4 flex items-center justify-between gap-3 text-sm" aria-label="التنقل بين الصفحات">
        ${page > 1
    ? `<a href="${escapeHtml(base)}/changes?page=${page - 1}" class="rounded-xl border border-line px-4 py-2.5 text-soft hover:bg-raised hover:text-text">الأحدث ‹</a>`
    : '<span></span>'}
        <span class="text-muted">صفحة ${escapeHtml(ar(page))} من ${escapeHtml(ar(pages))}</span>
        ${page < pages
    ? `<a href="${escapeHtml(base)}/changes?page=${page + 1}" class="rounded-xl border border-line px-4 py-2.5 text-soft hover:bg-raised hover:text-text">الأقدم ›</a>`
    : '<span></span>'}
      </nav>`
    : '';

  return shell({
    title: 'السجل',
    nonce,
    base,
    preview,
    active: 'changes',
    body: `
<h1 class="sr-only">سجل التغييرات</h1>
<p class="mb-4 text-sm leading-6 text-muted">كل إجراء إداري، بالترتيب. السجل يُضاف إليه فقط، ولا يُعدَّل ولا يُحذف منه.</p>
<ul class="overflow-hidden rounded-2xl border border-line bg-surface">${rowsHtml}</ul>
${pager}`,
  });
};


/* ------------------------------------------------------------------ */
/* Suggestions: what the box on the site collected, as it was written.  */
/* ------------------------------------------------------------------ */

/*
 * The rule names the filter stores, in words. The words themselves are never
 * shown: the visitor's text is already on the screen once, and the list of what
 * the filter looks for is not something this page needs to publish, even to the
 * one person who can open it.
 */
const RULE_LABEL = {
  'ar.sexual': 'ألفاظ عربية',
  'ar.insult': 'إساءة عربية',
  'en.sexual': 'ألفاظ إنجليزية',
  'en.insult': 'إساءة إنجليزية',
  'translit.sexual': 'ألفاظ بالحروف اللاتينية',
};

const SUGGESTION_VIEWS = [
  ['all', 'الوارد', 'waiting'],
  ['held', 'تحتاج مراجعة', 'held'],
  ['new', 'غير مقروءة', 'unread'],
  ['archived', 'المؤرشفة', 'archived'],
];

const suggestionState = (row) => {
  if (row.state === 'archived') {
    return '<span class="shrink-0 whitespace-nowrap rounded-full border border-line px-2.5 py-0.5 text-xs text-muted">مؤرشف</span>';
  }
  if (row.verdict === 'held') {
    return '<span class="shrink-0 whitespace-nowrap rounded-full border border-rose/50 px-2.5 py-0.5 text-xs text-rose">تحتاج مراجعة</span>';
  }
  if (row.state === 'new') {
    return '<span class="shrink-0 whitespace-nowrap rounded-full border border-accent/50 px-2.5 py-0.5 text-xs text-accent">جديد</span>';
  }
  return '<span class="shrink-0 whitespace-nowrap rounded-full border border-line px-2.5 py-0.5 text-xs text-muted">تم الاطلاع</span>';
};

const suggestionAction = ({ base, id, action, label, csrf, view, page, tone = '' }) => `<form method="post" action="${escapeHtml(base)}/suggestions/${escapeHtml(action)}" class="contents">
  <input type="hidden" name="_csrf" value="${escapeHtml(csrf)}">
  <input type="hidden" name="id" value="${escapeHtml(String(id))}">
  <input type="hidden" name="view" value="${escapeHtml(view)}">
  <input type="hidden" name="page" value="${escapeHtml(String(page))}">
  <button type="submit" class="h-9 rounded-xl border px-3.5 text-xs transition-colors ${tone || 'border-line text-soft hover:bg-raised hover:text-text'}">${escapeHtml(label)}</button>
</form>`;

const suggestionsPage = ({
  base, nonce, preview = false, rows = [], view = 'all', page = 1, pages = 1,
  counts = {}, notice = '', error = '', csrf = '',
}) => {
  const chips = SUGGESTION_VIEWS.map(([key, label, countKey]) => {
    const active = key === view;
    return `<a href="${escapeHtml(base)}/suggestions?view=${escapeHtml(key)}" class="rounded-full border px-3 py-1.5 text-xs transition-colors ${active
      ? 'border-accent/50 bg-raised font-semibold text-accent'
      : 'border-line text-soft hover:bg-raised hover:text-text'}">${escapeHtml(label)}${counts[countKey]
      ? ` <span class="text-muted">${escapeHtml(ar(counts[countKey]))}</span>`
      : ''}</a>`;
  }).join('');

  const list = rows.length
    ? rows.map((row) => {
      const rules = row.verdict === 'held'
        ? (row.matches || []).map((rule) => RULE_LABEL[rule] || rule).join(' · ')
        : '';

      return `<li class="border-t border-line px-4 py-4 first:border-t-0">
        <div class="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs">
          ${suggestionState(row)}
          <span class="text-soft">${row.userName
    ? `من: ${escapeHtml(row.userName)}`
    : '<span class="text-muted">بدون اسم</span>'}</span>
          <span class="ms-auto text-muted">${stamp(row.createdAt)}</span>
        </div>
        <p class="mt-2.5 whitespace-pre-line break-words text-sm leading-7 text-soft">${escapeHtml(row.body)}</p>
        ${rules ? `<p class="mt-2 text-xs text-muted">الفلتر لقى: ${escapeHtml(rules)}</p>` : ''}
        <div class="mt-3 flex flex-wrap items-center gap-2">
          ${row.state === 'new' ? suggestionAction({
    base, id: row._id, action: 'read', label: 'تم الاطلاع', csrf, view, page,
  }) : ''}
          ${row.state !== 'archived' ? suggestionAction({
    base, id: row._id, action: 'archive', label: 'أرشفة', csrf, view, page,
  }) : ''}
          ${row.state === 'archived' ? suggestionAction({
    base, id: row._id, action: 'restore', label: 'استرجاع', csrf, view, page,
  }) : ''}
          ${row.readAt && row.state !== 'new' ? `<span class="text-xs text-muted">قُرئ ${stamp(row.readAt)}</span>` : ''}
        </div>
      </li>`;
    }).join('')
    : `<li class="px-4 py-14 text-center text-sm text-muted">${view === 'archived'
      ? 'لا يوجد اقتراح مؤرشف.'
      : (view === 'held' ? 'لا شيء محتاج مراجعة الآن.' : 'لا يوجد اقتراح جديد.')}</li>`;

  const pager = pages > 1
    ? `<nav class="mt-4 flex items-center justify-between gap-3 text-sm" aria-label="التنقل بين الصفحات">
        ${page > 1
    ? `<a href="${escapeHtml(base)}/suggestions?view=${escapeHtml(view)}&page=${page - 1}" class="rounded-xl border border-line px-4 py-2.5 text-soft hover:bg-raised hover:text-text">الأحدث ‹</a>`
    : '<span></span>'}
        <span class="text-muted">صفحة ${escapeHtml(ar(page))} من ${escapeHtml(ar(pages))}</span>
        ${page < pages
    ? `<a href="${escapeHtml(base)}/suggestions?view=${escapeHtml(view)}&page=${page + 1}" class="rounded-xl border border-line px-4 py-2.5 text-soft hover:bg-raised hover:text-text">الأقدم ›</a>`
    : '<span></span>'}
      </nav>`
    : '';

  return shell({
    title: 'الاقتراحات',
    nonce,
    base,
    preview,
    active: 'suggestions',
    unread: counts.unread || 0,
    body: `
<h1 class="sr-only">الاقتراحات</h1>
${noticeBar(notice)}
${error ? `<p class="mb-4 rounded-2xl border border-rose/40 bg-raised px-4 py-3 text-sm text-rose" role="alert">${escapeHtml(error)}</p>` : ''}

<p class="mb-4 text-sm leading-6 text-muted">كل اقتراح وصلك من الصندوق، بنصه كما كتبه صاحبه. ما ينفعش يتعدّل ولا يتمسح: اللي مش عايزه بيتأرشف ويفضل موجود.</p>

<nav class="mb-4 flex flex-wrap items-center gap-2" aria-label="تصفية الاقتراحات">${chips}</nav>

<ul class="overflow-hidden rounded-2xl border border-line bg-surface">${list}</ul>
${pager}`,
  });
};

module.exports = {
  loginPage,
  dashboardPage,
  accountsPage,
  announcementsPage,
  changesPage,
  suggestionsPage,
  confirmPage,
  confirmWritePage,
  accountPage,
  staleFormPage,
  escapeHtml,
  day,
  ADMIN_CSS,
};
