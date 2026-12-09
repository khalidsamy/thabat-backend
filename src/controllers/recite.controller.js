const axios = require('axios');
const { checkRecitation } = require('../utils/reciteAlign');

const CLOUDFLARE_ACCOUNT_ID = process.env.CLOUDFLARE_ACCOUNT_ID;
const CLOUDFLARE_AI_TOKEN = process.env.CLOUDFLARE_AI_TOKEN;
const MODEL = '@cf/openai/whisper-large-v3-turbo';
const QURAN_API = 'https://api.alquran.cloud/v1';

// Ayah text changes never, so a small in-memory cache removes a network hop
// from every recitation. Keyed by surah:ayah, kept for a day.
const ayahCache = new Map();
const AYAH_TTL_MS = 24 * 60 * 60 * 1000;

const getAyahText = async (surah, ayah) => {
  const key = `${surah}:${ayah}`;
  const hit = ayahCache.get(key);
  if (hit && Date.now() - hit.at < AYAH_TTL_MS) return hit.text;

  const { data } = await axios.get(`${QURAN_API}/ayah/${surah}:${ayah}/quran-uthmani`, {
    timeout: 8000,
  });
  const text = data?.data?.text;
  if (!text) throw new Error(`Empty ayah text for ${key}`);
  ayahCache.set(key, { text, at: Date.now() });
  return text;
};

const buildReference = async (surah, from, to) => {
  const numbers = [];
  for (let ayah = from; ayah <= to; ayah += 1) numbers.push(ayah);
  const texts = await Promise.all(numbers.map((ayah) => getAyahText(surah, ayah)));
  return texts.join(' ');
};

const transcribe = async (buffer, mimetype) => {
  const response = await axios({
    method: 'post',
    url: `https://api.cloudflare.com/client/v4/accounts/${CLOUDFLARE_ACCOUNT_ID}/ai/run/${MODEL}`,
    headers: {
      Authorization: `Bearer ${CLOUDFLARE_AI_TOKEN}`,
      'Content-Type': 'application/json',
    },
    data: {
      audio: buffer.toString('base64'),
      language: 'ar',
      task: 'transcribe',
      // Voice activity detection trims the silence that makes Whisper invent
      // words, and switching off previous-text conditioning stops the loops.
      vad_filter: true,
      condition_on_previous_text: false,
    },
    timeout: 30000,
    maxBodyLength: Infinity,
    maxContentLength: Infinity,
    validateStatus: () => true,
  });

  const payload = response.data || {};
  if (response.status === 429) {
    const error = new Error('Workers AI daily free allocation reached');
    error.code = 'quota';
    throw error;
  }
  if (response.status >= 400 || payload.success === false) {
    const error = new Error('Workers AI refused the request');
    error.code = 'upstream';
    error.detail = payload.errors || payload.error || response.status;
    throw error;
  }
  return payload.result || payload;
};

/**
 * @route  POST /api/ai/recite
 * @desc   Check one ayah (or a short range) of recitation against the
 *         reference text. Audio in, word-level verdict out.
 * @access Private
 */
exports.checkRecitationAudio = async (req, res) => {
  try {
    if (!CLOUDFLARE_ACCOUNT_ID || !CLOUDFLARE_AI_TOKEN) {
      return res.status(503).json({
        success: false,
        code: 'recite_unavailable',
        message: 'Recitation checking is not configured on this server.',
      });
    }

    if (!req.file) {
      return res.status(400).json({ success: false, code: 'no_audio', message: 'No audio file provided' });
    }

    const surah = Number(req.body.surah);
    const from = Number(req.body.ayahFrom || req.body.ayah);
    const to = Number(req.body.ayahTo || req.body.ayahFrom || req.body.ayah);

    if (!Number.isInteger(surah) || !Number.isInteger(from) || !Number.isInteger(to) || from < 1 || to < from || to - from > 10) {
      return res.status(400).json({ success: false, code: 'bad_range', message: 'Invalid surah or ayah range' });
    }

    const reference = await buildReference(surah, from, to);
    const result = await transcribe(req.file.buffer, req.file.mimetype);
    const transcript = typeof result === 'string' ? result : result.text || '';
    const check = checkRecitation(reference, transcript, { keepBasmala: surah === 1 && from === 1 });

    return res.status(200).json({
      success: true,
      surah,
      from,
      to,
      transcript,
      verdict: check.verdict,
      score: check.score,
      counts: check.counts,
      words: check.words,
    });
  } catch (error) {
    if (error.code === 'quota') {
      return res.status(429).json({
        success: false,
        code: 'quota',
        message: 'Daily free limit reached. Try again later.',
      });
    }
    if (error.code === 'upstream') {
      console.error('Recite upstream error:', error.detail);
      return res.status(502).json({ success: false, code: 'upstream', message: 'Speech engine failed. Try again.' });
    }
    console.error('Recite error:', error.message);
    return res.status(500).json({ success: false, code: 'error', message: 'Recitation check failed.' });
  }
};
