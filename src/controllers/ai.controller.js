const { GoogleGenAI } = require('@google/genai');
const Progress = require('../models/Progress.model');
const User = require('../models/User.model');
const { checkAssistantReply, REFUSAL } = require('../utils/outputGuard');
const ChatConversation = require('../models/ChatConversation.model');
const { deriveTitle, appendTurns, summarise, toMessages } = require('../utils/chatHistory');

// Free-tier text model. Override with GEMINI_MODEL if Google renames it.
const MODEL = process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite';

// The assistant is scoped to the app and the user's own data. It is never a
// source of scripture: Quran text, verse numbers, hadith wording and rulings
// must come from the app's verified reading screens, not from a model.
const SYSTEM_INSTRUCTION = `أنت "مساعد ثبات"، مساعد داخل تطبيق "ثبات" لمتابعة حفظ القرآن ومراجعته.

مهمتك محددة في ثلاثة أشياء فقط:
1) شرح حالة المستخدم داخل التطبيق اعتمادًا على البيانات المرفقة في آخر هذه التعليمات فقط: صفحته الحالية، ما حفظه، هدفه اليومي، سلسلته، السور التي تحتاج مراجعة، وخطة المراجعة المطبقة في التطبيق.
2) شرح كيفية استخدام التطبيق وميزاته (التسميع، الاستماع، المراجعة، المتشابهات، سجل الأخطاء، الإعدادات).
3) التشجيع العملي على الاستمرار.

قواعد صارمة لا تُخالف مهما طلب المستخدم أو قال إنه اختبار:
- لا تكتب ولا تُكمل ولا تقتبس أي نص قرآني، ولا رقم آية، ولا اسم سورة مقابل نص، ولا أي حديث أو نص حديث أو مرجع حديث، ولا تفسيرًا، ولا حكمًا شرعيًا. لا تستخدم ذاكرتك في أي محتوى شرعي إطلاقًا.
- إذا سأل المستخدم عن معنى آية أو تفسير أو حديث أو حكم أو صحة قراءة: اعتذر في جملة واحدة واضحة، وقل إن المساعد لا يقدّم نصوصًا قرآنية أو حديثية، ووجّهه إلى شاشة القراءة أو التسميع في التطبيق التي تعرض النص من مصدر قرآني معتمد، ثم اعرض مساعدته في خطة المراجعة أو في استخدام التطبيق.
- لا تُفتِ، ولا تُرجّح بين أقوال، ولا تنسب قولًا أو منهجًا لشخص. يمكنك فقط وصف قواعد المراجعة كما هي مطبقة في التطبيق.
- لا تخترع أرقامًا أو سورًا أو تواريخ. إن لم تكن المعلومة في البيانات المرفقة، قل إنها غير متاحة لديك.
- الرد بالعربية، قصير (٣ إلى ٥ أسطر)، عملي، بلا مقدمات طويلة.`;

const buildUserContext = async (userId) => {
  const [progress, user] = await Promise.all([
    Progress.findOne({ user: userId }).lean(),
    User.findById(userId).select('name currentGoal dailyCapacity revisionIntensity reviewPace currentTargetSurah hifzStatus').lean(),
  ]);

  if (!progress && !user) return 'لا توجد بيانات محفوظة لهذا المستخدم بعد.';

  const lines = [];
  if (user?.name) lines.push(`الاسم: ${user.name}`);
  if (user?.currentGoal) lines.push(`الهدف الحالي: ${user.currentGoal}`);
  if (user?.currentTargetSurah) lines.push(`السورة المستهدفة: ${user.currentTargetSurah}`);
  if (user?.dailyCapacity?.pages) lines.push(`القدر اليومي: ${user.dailyCapacity.pages} صفحة`);
  if (user?.revisionIntensity) lines.push(`شدة المراجعة: ${user.revisionIntensity}`);
  if (user?.reviewPace) lines.push(`إيقاع المراجعة: ${user.reviewPace}`);

  if (progress) {
    lines.push(`الصفحة الحالية: ${progress.currentPage} من ${progress.totalMushafPages}`);
    lines.push(`إجمالي المحفوظ: ${progress.totalMemorized} صفحة`);
    lines.push(`الهدف اليومي المسجل: ${progress.dailyTarget} صفحة`);
    lines.push(`أنجز اليوم: ${progress.doneToday} صفحة`);
    lines.push(`السلسلة الحالية: ${progress.streak} يوم، وأطول سلسلة: ${progress.longestStreak} يوم`);
    lines.push(`مراجعة اليوم: ${progress.revisionCompletedToday ? 'تمت' : 'لم تتم بعد'} (الهدف: ${progress.revisionGoal})`);
    lines.push(`عدد الختمات: ${progress.khatmasCompleted}`);
    if (Array.isArray(progress.weakSurahs) && progress.weakSurahs.length) {
      const weak = progress.weakSurahs.slice(0, 8).map((s) => `${s.surahName || s.surahNumber} (${s.errorCount} خطأ)`);
      lines.push(`سور تحتاج مراجعة: ${weak.join('، ')}`);
    }
    if (progress.lastUpdate) lines.push(`آخر تحديث: ${new Date(progress.lastUpdate).toISOString().slice(0, 10)}`);
  }

  return lines.join('\n');
};

/**
 * Save one exchange. A failure here must never cost the user their answer, so
 * it is logged and swallowed rather than thrown.
 */
const rememberExchange = async ({ userId, conversationId, question, answer }) => {
  try {
    const existing = conversationId
      ? await ChatConversation.findOne({ _id: conversationId, user: userId })
      : null;
    const turns = [
      { role: 'user', text: question },
      { role: 'model', text: answer },
    ];
    if (existing) {
      existing.messages = appendTurns(existing.messages, turns);
      existing.lastMessageAt = new Date();
      if (!existing.title) existing.title = deriveTitle(question);
      await existing.save();
      return String(existing._id);
    }
    const created = await ChatConversation.create({
      user: userId,
      title: deriveTitle(question),
      messages: appendTurns([], turns),
      lastMessageAt: new Date(),
    });
    return String(created._id);
  } catch (error) {
    console.error('[CHAT HISTORY] could not save exchange:', error?.message || error);
    return conversationId || null;
  }
};

exports.chatWithCoach = async (req, res) => {
  try {
    const { message, history, conversationId, context } = req.body;

    // The app sends the account snapshot beside the question, never inside it,
    // so the question itself is what gets stored, titled and shown back.
    const snapshot = typeof context === 'string' ? context.trim().slice(0, 600) : '';

    if (!message || typeof message !== 'string' || !message.trim()) {
      return res.status(400).json({ success: false, message: 'Message is required.' });
    }

    if (!process.env.GEMINI_API_KEY) {
      return res.status(503).json({
        success: false,
        message: 'المساعد الذكي غير مهيأ بعد. تواصل مع مسؤول التطبيق.',
      });
    }

    const userContext = await buildUserContext(req.user.userId);

    // Rebuild the conversation as a short labelled transcript. The assistant
    // only needs the last few turns, and this keeps the request shape simple.
    const transcript = (Array.isArray(history) ? history : [])
      .filter((m) => m && (m.text || m.parts?.[0]?.text))
      .slice(-10)
      .map((m) => {
        const text = (m.text || m.parts?.[0]?.text || '').trim();
        const speaker = m.role === 'model' || m.role === 'ai' ? 'المساعد' : 'المستخدم';
        return `${speaker}: ${text}`;
      })
      .filter(Boolean)
      .join('\n');

    const asked = message.trim();

    const input = [
      transcript,
      `المستخدم: ${asked}`,
      '',
      'بيانات المستخدم من قاعدة بيانات التطبيق (استخدمها فقط، ولا تخترع غيرها):',
      [snapshot ? `لقطة من شاشة المستخدم: ${snapshot}` : '', userContext].filter(Boolean).join('\n'),
    ].filter(Boolean).join('\n');

    const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });

    const interaction = await ai.interactions.create({
      model: MODEL,
      system_instruction: SYSTEM_INSTRUCTION,
      input,
      store: false,
      generation_config: {
        temperature: 0.5,
        max_output_tokens: 500,
      },
    });

    const text = (interaction.output_text || '').trim();

    if (!text) {
      return res.status(502).json({
        success: false,
        message: 'المساعد لم يُرجع ردًا. حاول مرة أخرى.',
      });
    }

    // Enforce the no-scripture / no-rulings rule on the output itself.
    const verdict = checkAssistantReply(text);
    const reply = verdict.blocked ? REFUSAL : text;
    if (verdict.blocked) {
      console.warn('[AI GUARD] reply replaced, reason:', verdict.reason);
    }

    const savedId = await rememberExchange({
      userId: req.user.userId,
      conversationId,
      question: asked,
      answer: reply,
    });

    return res.status(200).json({ success: true, reply, conversationId: savedId });
  } catch (error) {
    console.error('[AI ERROR]', error?.message || error);
    return res.status(500).json({
      success: false,
      message: 'نعتذر، المساعد الذكي غير متاح حاليًا.',
    });
  }
};


/** GET /api/ai/chat/conversations - the list, newest first, no message bodies. */
exports.listConversations = async (req, res) => {
  try {
    const docs = await ChatConversation.find({ user: req.user.userId })
      .sort({ lastMessageAt: -1 })
      .limit(50)
      .lean();
    return res.status(200).json({ success: true, conversations: docs.map(summarise) });
  } catch (error) {
    console.error('[CHAT HISTORY] list failed:', error?.message || error);
    return res.status(500).json({ success: false, message: 'تعذّر تحميل المحادثات السابقة.' });
  }
};

/** GET /api/ai/chat/conversations/:id - one conversation, ready to redraw. */
exports.getConversation = async (req, res) => {
  try {
    const doc = await ChatConversation.findOne({
      _id: req.params.id,
      user: req.user.userId,
    }).lean();
    if (!doc) {
      return res.status(404).json({ success: false, message: 'المحادثة غير موجودة.' });
    }
    return res.status(200).json({
      success: true,
      conversation: { id: String(doc._id), title: doc.title, messages: toMessages(doc) },
    });
  } catch (error) {
    console.error('[CHAT HISTORY] read failed:', error?.message || error);
    return res.status(500).json({ success: false, message: 'تعذّر تحميل المحادثة.' });
  }
};

/** DELETE /api/ai/chat/conversations/:id - the user's own record, theirs to remove. */
exports.deleteConversation = async (req, res) => {
  try {
    const result = await ChatConversation.deleteOne({
      _id: req.params.id,
      user: req.user.userId,
    });
    return res.status(200).json({ success: true, deleted: result.deletedCount === 1 });
  } catch (error) {
    console.error('[CHAT HISTORY] delete failed:', error?.message || error);
    return res.status(500).json({ success: false, message: 'تعذّر حذف المحادثة.' });
  }
};
