const test = require('node:test');
const assert = require('node:assert');
const {
  deriveTitle, stripContext, appendTurns, summarise, toMessages, MAX_MESSAGES, MAX_TITLE,
} = require('../src/utils/chatHistory');

test('title comes from the first question and is bounded', () => {
  assert.strictEqual(deriveTitle('ليه أنا في سورة العصر؟'), 'ليه أنا في سورة العصر؟');
  const title = deriveTitle('ا'.repeat(200));
  assert.strictEqual(title.length, MAX_TITLE);
  assert.ok(title.endsWith('…'));
  assert.strictEqual(deriveTitle('   '), 'محادثة');
});

test('a conversation keeps its newest turns and drops the oldest', () => {
  let messages = [];
  for (let i = 0; i < MAX_MESSAGES + 10; i++) {
    messages = appendTurns(messages, [{ role: i % 2 ? 'model' : 'user', text: `t${i}` }]);
  }
  assert.strictEqual(messages.length, MAX_MESSAGES);
  assert.strictEqual(messages[messages.length - 1].text, `t${MAX_MESSAGES + 9}`);
});

test('roles are normalised and text is clipped', () => {
  const [m] = appendTurns([], [{ role: 'ai', text: 'x'.repeat(9000) }]);
  assert.strictEqual(m.role, 'user');
  assert.strictEqual(m.text.length, 4000);
});

test('the list carries a summary, never the messages', () => {
  const doc = {
    _id: 'abc',
    title: 'خطة اليوم',
    lastMessageAt: new Date('2026-12-10T10:00:00Z'),
    messages: [
      { role: 'user', text: 'سؤال' },
      { role: 'model', text: 'جواب' },
    ],
  };
  const row = summarise(doc);
  assert.deepStrictEqual(Object.keys(row).sort(), ['id', 'lastMessageAt', 'messageCount', 'preview', 'title']);
  assert.strictEqual(row.messageCount, 2);
  assert.strictEqual(row.preview, 'جواب');
  assert.strictEqual(row.messages, undefined);
});

test('redrawing a conversation keeps the order and the roles', () => {
  const messages = toMessages({
    messages: [
      { role: 'user', text: 'a' },
      { role: 'model', text: 'b' },
    ],
  });
  assert.deepStrictEqual(messages.map((m) => m.role), ['user', 'model']);
});

// Stored before this fix: the account snapshot was baked into the question, so
// titles and redrawn conversations carried it, bracket left open and cut off.
const SNAPSHOT = 'خطتي النهاردة إيه؟\n\n(سياق من حسابي: السورة الحالية: سُورَةُ العَصۡرِ · نسبة الإتقان: 2% · الورد اليومي: 1 صفحة)';

test('the account snapshot never reaches a title, a preview or a redrawn turn', () => {
  assert.strictEqual(stripContext(SNAPSHOT), 'خطتي النهاردة إيه؟');
  assert.strictEqual(deriveTitle(SNAPSHOT), 'خطتي النهاردة إيه؟');

  const doc = {
    _id: 'x',
    title: SNAPSHOT,
    lastMessageAt: new Date('2026-12-10T15:00:00Z'),
    messages: [
      { role: 'user', text: SNAPSHOT },
      { role: 'model', text: 'خطتك النهاردة صفحة واحدة.' },
    ],
  };
  const row = summarise(doc);
  assert.strictEqual(row.title, 'خطتي النهاردة إيه؟');
  assert.strictEqual(row.messageCount, 2);
  assert.strictEqual(toMessages(doc)[0].text, 'خطتي النهاردة إيه؟');
  assert.strictEqual(toMessages(doc)[1].text, 'خطتك النهاردة صفحة واحدة.');
});

test('a question without a snapshot is untouched', () => {
  assert.strictEqual(stripContext('أقسم النهاردة إزاي؟'), 'أقسم النهاردة إزاي؟');
});

test('a stored title cut off before the closing bracket loses the snapshot too', () => {
  const truncated = 'خطتي النهاردة إيه؟ (سياق من حسابي: السورة الحالية: سُورَةُ…';
  assert.strictEqual(stripContext(truncated), 'خطتي النهاردة إيه؟');
  const row = summarise({ _id: 'y', title: truncated, messages: [] });
  assert.strictEqual(row.title, 'خطتي النهاردة إيه؟');
});
