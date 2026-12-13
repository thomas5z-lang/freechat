// Güte-Rangliste der kostenlosen Modelle (höher = besser).
// Grundlage: Artificial Analysis Intelligence Index und Hersteller-Benchmarks, Stand Dezember 2026.
// Die Werte sind auf eine gemeinsame Skala gebracht und gerundet – sie sollen nur die Reihenfolge festlegen.
// Neue, unbekannte Modelle bekommen einen Schätzwert aus den Regeln weiter unten.

const RANKING = [
  // Spitzengruppe
  [/gemini-3\.8-flash(?!-lite)/, 59, 'Gemini 3.8 Flash'],
  [/gemini-flash-latest/, 58, 'zeigt auf das neueste Gemini Flash'],
  [/kimi-k3\.1-pro/, 56, 'Kimi K3.1 Pro'],
  [/glm-5\.3-flash/, 55, 'GLM-5.3 Flash'],
  [/gemini-3\.7-flash(?!-lite)/, 53, 'Gemini 3.7 Flash (wird auf 3.8 umgeleitet)'],
  [/qwen3\.8-27b/, 52, 'Qwen3.8 27B'],
  [/gemini-3\.6-flash(?!-lite)/, 50, 'Gemini 3.6 Flash'],
  [/gemini-3\.5-flash(?!-lite)/, 50, 'Gemini 3.5 Flash'],
  // Gute Mittelklasse
  [/deepseek-v4[.-]?\d*-?pro|deepseek-pro/, 50, 'DeepSeek V4 Pro'],
  [/deepseek-v4\.1-flash|deepseek-flash-latest/, 45, 'DeepSeek V4.1 Flash'],
  [/gemini-3-flash(?!-lite)/, 44, 'Gemini 3 Flash'],
  [/deepseek-v4-flash/, 40, 'DeepSeek V4 Flash'],
  [/minimax-m3\.1-flash/, 42, 'MiniMax M3.1 Flash'],
  [/step-5/, 41, 'Step 5'],
  [/inkling-2-small/, 38, 'Inkling 2 Small'],
  [/mistral-large-4/, 38, 'Mistral Large 4'],
  [/nemotron-3-ultra/, 38, 'Nemotron 3 Ultra'],
  [/gemini-3\.5-flash-lite|gemini-flash-lite-latest/, 36, 'Gemini 3.5 Flash-Lite'],
  [/particle-1/, 35, 'Particle-1'],
  // Solide, aber schwächer
  [/gemma-4-31b/, 28, 'Gemma 4 31B'],
  [/nemotron-3\.5-super/, 26, 'Nemotron 3.5 Super'],
  [/gemini-3\.1-flash-lite/, 25, 'Gemini 3.1 Flash-Lite'],
  [/gpt-oss-120b/, 24, 'gpt-oss 120B'],
  [/deepseek-r1(?!-\d+-qwen|-distill)|deepseek-chat-v3\.1|deepseek-v3\.[12]/, 26, 'DeepSeek R1 / V3.x'],
  [/deepseek-chat(?!-v)/, 22, 'DeepSeek V3'],
  [/deepseek-r1-.*(qwen|llama|distill)/, 12, 'DeepSeek R1 (kleine Variante)'],
  [/gemma-4-26b/, 24, 'Gemma 4 26B'],
  [/nemotron-3\.5-lightning/, 22, 'Nemotron 3.5 Lightning'],
  [/gemini-2\.5-flash(?!-lite)/, 20, 'Gemini 2.5 Flash'],
  [/nemotron-3-nano/, 20, 'Nemotron 3 Nano'],
  [/laguna-xs/, 20, 'Laguna XS (Programmier-Modell)'],
  [/gpt-oss-20b/, 18, 'gpt-oss 20B'],
  [/flint/, 18, 'Flint'],
  [/gemini-2\.5-flash-lite/, 15, 'Gemini 2.5 Flash-Lite'],
  // Klein / Spezial – nur als Notnagel
  [/gemma-3-12b/, 10, 'Gemma 3 12B'],
  [/scaledown|toolcall/, 10, 'Werkzeug-Router'],
  [/nemotron-3\.5-bolt/, 8, 'Nemotron 3.5 Bolt'],
  [/gemma-3-4b|lfm-3-1\.7b|lfm-.*1\.?\d?b/, 6, 'sehr kleines Modell'],
  [/allam/, 5, 'ALLaM 7B'],
];

// Schätzregeln für Modelle, die noch nicht in der Liste stehen.
const FALLBACK = [
  [/gemini-(\d+(?:\.\d+)?)-flash-lite/, v => Math.min(40, 10 * v), 'Gemini Flash-Lite (geschätzt)'],
  [/gemini-(\d+(?:\.\d+)?)-flash/, v => Math.min(62, 14 * v + 6), 'Gemini Flash (geschätzt)'],
  [/kimi-k(\d+(?:\.\d+)?)/, v => Math.min(60, 14 * v + 12), 'Kimi (geschätzt)'],
  [/glm-(\d+(?:\.\d+)?)/, v => Math.min(58, 10 * v + 2), 'GLM (geschätzt)'],
  [/qwen(\d+(?:\.\d+)?)/, v => Math.min(55, 12 * v + 6), 'Qwen (geschätzt)'],
  [/(\d{3,4})b/i, v => Math.min(40, 20 + v / 40), 'großes Modell (geschätzt)'],
  [/(\d{1,2})b/i, v => Math.min(25, 4 + v / 2), 'kleines Modell (geschätzt)'],
];

function scoreModel(id) {
  const s = String(id).toLowerCase();
  for (const [re, score, label] of RANKING) if (re.test(s)) return { score, label, known: true };
  for (const [re, fn, label] of FALLBACK) {
    const m = s.match(re);
    if (m) return { score: Math.round(fn(parseFloat(m[1]))), label, known: false };
  }
  return { score: 20, label: 'unbekannt', known: false };
}

// Modelle, die gar nicht für Text-Chat gedacht sind (Video, Datenschutz-Filter, Router …).
const NOT_CHAT = /gemini-omni|omni-flash|gliner|pplx-decider|-pii\b|veo|imagen|lyria/i;

module.exports = { scoreModel, NOT_CHAT };
