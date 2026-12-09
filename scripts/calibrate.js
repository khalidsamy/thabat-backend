/**
 * Calibration harness for the recitation check.
 *
 * Runs real reciter audio (EveryAyah, Alafasy) through the same path the app
 * uses, and reports two numbers:
 *   false accusations - words wrongly flagged when the recitation is correct
 *   caught substitutions - words flagged when the audio is a different ayah
 *
 * Usage: CF_ACCOUNT=... CF_TOKEN=... node scripts/calibrate.js
 */
const fs = require('fs');
const path = require('path');
const axios = require('axios');
const { checkRecitation } = require('../src/utils/reciteAlign');

const ACCOUNT = process.env.CF_ACCOUNT;
const TOKEN = process.env.CF_TOKEN;
const MODEL = '@cf/openai/whisper-large-v3-turbo';
const DIR = process.env.AUDIO_DIR || '/downloads/ayahs';

// file -> the ayah it actually is
const SAMPLES = [
  { file: '001002.mp3', surah: 1, ayah: 2 },
  { file: '001003.mp3', surah: 1, ayah: 3 },
  { file: '112001.mp3', surah: 112, ayah: 1 },
  { file: '112002.mp3', surah: 112, ayah: 2 },
  { file: '036001.mp3', surah: 36, ayah: 1 },
  { file: '055001.mp3', surah: 55, ayah: 1 },
  { file: '018001.mp3', surah: 18, ayah: 1 },
  { file: '002255.mp3', surah: 2, ayah: 255 },
];

const ayahCache = new Map();
async function ayahText(surah, ayah) {
  const key = `${surah}:${ayah}`;
  if (ayahCache.has(key)) return ayahCache.get(key);
  const { data } = await axios.get(`https://api.alquran.cloud/v1/ayah/${surah}:${ayah}/quran-uthmani`, { timeout: 10000 });
  const text = data.data.text;
  ayahCache.set(key, text);
  return text;
}

async function transcribe(buffer) {
  const res = await axios({
    method: 'post',
    url: `https://api.cloudflare.com/client/v4/accounts/${ACCOUNT}/ai/run/${MODEL}`,
    headers: { Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json' },
    data: {
      audio: buffer.toString('base64'),
      language: 'ar',
      task: 'transcribe',
      vad_filter: true,
      condition_on_previous_text: false,
    },
    timeout: 60000,
    maxBodyLength: Infinity,
    maxContentLength: Infinity,
    validateStatus: () => true,
  });
  if (res.status >= 400 || res.data?.success === false) {
    throw new Error(`CF ${res.status}: ${JSON.stringify(res.data?.errors || res.data).slice(0, 200)}`);
  }
  return res.data.result;
}

(async () => {
  if (!ACCOUNT || !TOKEN) {
    console.error('CF_ACCOUNT and CF_TOKEN are required');
    process.exit(1);
  }

  let correctWords = 0;
  let falselyAccused = 0;
  let unsureOnCorrect = 0;
  const rows = [];

  for (const sample of SAMPLES) {
    const file = path.join(DIR, sample.file);
    if (!fs.existsSync(file)) {
      console.log(`skip ${sample.file} (missing)`);
      continue;
    }
    const buffer = fs.readFileSync(file);
    const reference = await ayahText(sample.surah, sample.ayah);
    const result = await transcribe(buffer);
    const transcript = result.text || '';
    const check = checkRecitation(reference, transcript);

    const wrong = check.words.filter((w) => w.status === 'wrong');
    const unsure = check.words.filter((w) => w.status === 'unsure');
    correctWords += check.words.length;
    falselyAccused += wrong.length;
    unsureOnCorrect += unsure.length;
    rows.push({
      file: sample.file,
      words: check.words.length,
      verdict: check.verdict,
      score: check.score,
      wrong: wrong.map((w) => `${w.text}->${w.spoken}`),
      unsure: unsure.map((w) => `${w.text}->${w.spoken}`),
      transcript,
    });
    console.log(`${sample.file} ${sample.surah}:${sample.ayah} score=${check.score} wrong=${wrong.length} unsure=${unsure.length}`);
    if (wrong.length) console.log('   wrong:', wrong.map((w) => `${w.text} heard as ${w.spoken}`).join(' | '));
  }

  console.log('\n--- correct recitations ---');
  console.log(`words judged: ${correctWords}`);
  console.log(`false accusations: ${falselyAccused} (${((falselyAccused / correctWords) * 100).toFixed(1)}%)`);
  console.log(`unsure: ${unsureOnCorrect} (${((unsureOnCorrect / correctWords) * 100).toFixed(1)}%)`);

  // Cross-check: audio of one ayah against the text of another. Every word
  // that is genuinely different should be caught.
  console.log('\n--- mismatched pairs (should be caught) ---');
  let expected = 0;
  let caught = 0;
  for (let i = 0; i < SAMPLES.length - 1; i += 1) {
    const audioSample = SAMPLES[i];
    const textSample = SAMPLES[i + 1];
    const file = path.join(DIR, audioSample.file);
    if (!fs.existsSync(file)) continue;
    const buffer = fs.readFileSync(file);
    const reference = await ayahText(textSample.surah, textSample.ayah);
    const result = await transcribe(buffer);
    const check = checkRecitation(reference, result.text || '');
    const flagged = check.words.filter((w) => w.status === 'wrong').length;
    expected += check.words.length;
    caught += flagged;
    console.log(`audio ${audioSample.file} vs text ${textSample.surah}:${textSample.ayah} -> wrong ${flagged}/${check.words.length} (score ${check.score})`);
  }
  console.log(`caught substitutions: ${caught}/${expected} (${expected ? ((caught / expected) * 100).toFixed(1) : 0}%)`);

  fs.writeFileSync('/tmp/calibration.json', JSON.stringify({ rows, falselyAccused, correctWords, caught, expected }, null, 2));
  console.log('\nwrote /tmp/calibration.json');
})();
