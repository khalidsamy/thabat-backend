/**
 * The page the box lives on, served from the API so the box exists without a
 * deploy of the site.
 *
 * It is plain HTML with one small script, so it works with scripts off (the form
 * posts, the server answers), on a slow phone, and behind the sleep that the free
 * host takes after fifteen idle minutes. Nothing loads from another origin: the
 * page carries its own type, its own colour and its own behaviour, and the
 * nonce on the inline style and script is the only thing the browser is told to
 * trust.
 *
 * The wording is the owner's: an Egyptian visitor reading a Quran app, being
 * asked for a suggestion. It is deliberately shorter than the app's screens.
 */
const escapeHtml = (value) => String(value == null ? '' : value)
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;');

const MAX = 600;

const MESSAGE = {
  sent: 'وصل اقتراحك. شكرًا إنك بتساعد نخلي ثبات أحسن.',
  empty: 'اكتب اقتراحك الأول.',
  short: 'الاقتراح قصير أوي. اكتب جملة على الأقل.',
  long: 'الاقتراح أطول من ٦٠٠ حرف. اختصره شوية.',
  throttled: 'وصلتنا اقتراحات كتير من هنا في وقت قصير. جرّب تاني بعد شوية.',
  failed: 'حصلت مشكلة وإحنا بنبعت. جرّب تاني.',
};

const CSS = `
:root{
  color-scheme: dark;
  --ink:#071018; --surface:#0d1a24; --raised:#132230; --line:#1e2d3a;
  --line-strong:#2b3f4f; --text:#eef4f1; --soft:#c3d2cc; --muted:#94a8a2;
  --accent:#34d399; --accentink:#067a58; --rose:#fb7185;
}
*{box-sizing:border-box}
html,body{margin:0;padding:0}
body{
  min-height:100vh; background:var(--ink); color:var(--text);
  font-family:"Tajawal",ui-sans-serif,system-ui,"Segoe UI","Noto Naskh Arabic",Tahoma,sans-serif;
  -webkit-font-smoothing:antialiased; line-height:1.7;
}
main{width:100%; max-width:34rem; margin:0 auto; padding:1.5rem 1rem 3rem}
header{display:flex; align-items:baseline; gap:.6rem; margin-bottom:1.6rem}
.brand{font-size:1.15rem; font-weight:700; letter-spacing:-.01em}
.muted{color:var(--muted)}
h1{font-size:1.6rem; line-height:1.4; margin:0 0 .4rem; font-weight:700}
.lead{margin:0 0 1.4rem; color:var(--soft); font-size:.98rem}
.card{
  background:var(--surface); border:1px solid var(--line); border-radius:1rem;
  padding:1.15rem;
}
label{display:block; font-size:.9rem; color:var(--soft); margin-bottom:.5rem}
textarea{
  width:100%; min-height:9.5rem; resize:vertical; display:block;
  background:var(--ink); color:var(--text); border:1px solid var(--line);
  border-radius:.75rem; padding:.8rem .9rem; font:inherit; line-height:1.8;
}
textarea::placeholder{color:var(--muted)}
textarea:focus,button:focus-visible,a:focus-visible{
  outline:2px solid var(--accent); outline-offset:2px; border-color:var(--line-strong);
}
.row{display:flex; align-items:center; justify-content:space-between; gap:.75rem; margin-top:.9rem}
.count{font-size:.8rem; color:var(--muted); font-variant-numeric:tabular-nums}
button{
  font:inherit; font-weight:700; font-size:.95rem; color:var(--text);
  background:var(--accentink); border:0; border-radius:.75rem;
  padding:.75rem 1.4rem; cursor:pointer; min-height:2.9rem;
}
button:hover{filter:brightness(1.1)}
button:disabled{opacity:.6; cursor:default}
.note{margin:1rem 0 0; font-size:.8rem; line-height:1.8; color:var(--muted)}
.msg{margin:0 0 1.1rem; border-radius:.9rem; padding:.85rem 1rem; font-size:.92rem}
.msg.ok{border:1px solid rgba(52,211,153,.45); background:var(--raised); color:var(--soft)}
.msg.bad{border:1px solid rgba(251,113,133,.45); background:var(--raised); color:var(--rose)}
footer{margin-top:2rem; padding-top:1rem; border-top:1px solid var(--line); font-size:.78rem; color:var(--muted)}
@media (max-width:380px){ h1{font-size:1.4rem} main{padding:1.1rem .8rem 2.4rem} }
`;

/**
 * `state` is the key of the message to show, if any; `text` is what the visitor
 * had typed, so a refusal does not throw their words away.
 */
const suggestionPage = ({ nonce, state = '', text = '', status = 200 }) => {
  const message = state && MESSAGE[state] ? MESSAGE[state] : '';
  const good = state === 'sent';

  return {
    status,
    html: `<!doctype html>
<html lang="ar" dir="rtl">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>اقتراح لثبات</title>
<meta name="description" content="صندوق اقتراحات موقع ثبات: اكتب فكرتك أو تعديلك ويوصل لخالد مباشرة.">
<style nonce="${escapeHtml(nonce)}">${CSS}</style>
</head>
<body>
<main>
  <header>
    <span class="brand">ثبات</span>
    <span class="muted">صندوق الاقتراحات</span>
  </header>

  <h1>عندك اقتراح؟</h1>
  <p class="lead">فكرة، تعديل، أو حاجة نفسك تشوفها في ثبات؟ اكتبها هنا وبتوصل لخالد على طول.</p>

  ${message ? `<p class="msg ${good ? 'ok' : 'bad'}" role="status">${escapeHtml(message)}</p>` : ''}

  <form class="card" method="post" action="/suggestions" novalidate>
    <label for="body">اقتراحك</label>
    <textarea id="body" name="body" maxlength="${MAX}" minlength="4" rows="6" required
      placeholder="مثال: ياريت يبقى فيه تنبيه يومي لورد المراجعة">${escapeHtml(text)}</textarea>
    <div class="row">
      <button type="submit">ابعت الاقتراح</button>
      <span class="count" id="count" aria-live="off"></span>
    </div>
  </form>

  <p class="note">الاقتراح اللي تكتبه هنا بيوصل من غير اسم، لأن الصفحة دي مش مربوطة بحساب. لو كتبته من جوه التطبيق وإنت مسجل دخول، بيوصل باسم حسابك. محدش بيشوفه غير خالد، فمتكتبش فيه حاجة شخصية زي رقم تليفون أو عنوان.</p>

  <footer>
    <p>الصندوق ده للاقتراحات بس. لو عندك مشكلة في حسابك، كلّمنا من جوه التطبيق.</p>
  </footer>
</main>

<script nonce="${escapeHtml(nonce)}">
(function () {
  var box = document.getElementById('body');
  var out = document.getElementById('count');
  var max = ${MAX};

  function say() {
    var left = max - box.value.length;
    out.textContent = left.toLocaleString('ar-EG') + ' حرف متبقي';
  }

  box.addEventListener('input', say);
  say();

  box.form.addEventListener('submit', function (event) {
    if (!box.value.trim()) {
      event.preventDefault();
      box.focus();
    }
  });
})();
</script>
</body>
</html>`,
  };
};

module.exports = { suggestionPage, escapeHtml, MESSAGE, MAX };
