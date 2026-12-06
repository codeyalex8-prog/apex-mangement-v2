const config = require('./config');

const PROMPT = `You are a moderation classifier for "Apex Advertising", a Discord advertising / server-promotion community.
Classify ONE message. Violations: swearing or profanity (including disguised), inappropriate or sexual content, harassment, hate speech or slurs, threats, scams / phishing, begging or unsolicited advertising.
Normal banter, mild slang and design/business talk are fine. Be accurate - do not flag harmless messages.
Reply with ONLY JSON: {"violation":boolean,"category":"swearing|inappropriate|harassment|hate|sexual|threat|scam|spam|none","severity":1|2|3,"reason":"max 12 words"}
severity: 1 = mild, 2 = clear violation, 3 = severe (slurs, threats, sexual content, scams).`;

const stats = { model: null, lastProvider: null, lastError: null, failures: { gemini: 0, grok: 0 } };
// works on old Node versions too (no global fetch / AbortSignal.timeout needed)
const _fetch = (...a) => (globalThis.fetch || require('undici').fetch)(...a);
async function post(url, headers, body, ms = 25000) {
  const ac = new AbortController(); const t = setTimeout(() => ac.abort(), ms);
  try {
    const r = await _fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body), signal: ac.signal });
    if (!r.ok) { const txt = await r.text().catch(() => ''); const e = new Error(`HTTP ${r.status} ${txt.replace(/\s+/g, ' ').slice(0, 220)}`); e.status = r.status; throw e; }
    return await r.json();
  } finally { clearTimeout(t); }
}

const bad = new Set();            // models that returned 404 this session
let found = { at: 0, list: [] };
/** asks Google which models this key can use, newest flash models first (cached 1h) */
async function discover() {
  if (Date.now() - found.at < 3600e3 && found.list.length) return found.list;
  try {
    const r = await _fetch(`https://generativelanguage.googleapis.com/v1beta/models?pageSize=200&key=${config.ai.geminiKey}`);
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const j = await r.json();
    const ver = (n) => Number((n.match(/gemini-(\d+(?:\.\d+)?)/) || [])[1]) || 0;
    const list = (j.models || [])
      .filter((m) => (m.supportedGenerationMethods || []).includes('generateContent') && /gemini-[\d.]+-flash/.test(m.name) && !/image|tts|live|audio|native|robotics|computer|embedding|exp|deep/.test(m.name))
      .map((m) => m.name.replace('models/', ''))
      .sort((x, y) => ver(y) - ver(x) || (/lite/.test(x) ? 1 : 0) - (/lite/.test(y) ? 1 : 0));
    if (list.length) found = { at: Date.now(), list };
  } catch (e) { console.warn('[ai] model discovery failed:', e.message); }
  return found.list;
}
const geminiModels = async () => [...new Set([config.ai.geminiModel, ...(await discover()), 'gemini-3.5-flash', 'gemini-3.5-flash-lite', 'gemini-flash-latest'])].filter((m) => m && !bad.has(m)).slice(0, 6);

/** one text generation. json = ask for JSON back */
async function geminiGen(system, user, { temp = 0.8, json = false, ms = 25000 } = {}) {
  let last; const all = [];
  for (const model of await geminiModels()) {
    try {
      const j = await post(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${config.ai.geminiKey}`, {}, {
        systemInstruction: { parts: [{ text: system }] }, contents: [{ role: 'user', parts: [{ text: user }] }],
        generationConfig: { temperature: temp, ...(json ? { responseMimeType: 'application/json' } : {}) },
      }, ms);
      const out = (j.candidates?.[0]?.content?.parts || []).map((p) => p.text || '').join('').trim();
      if (out) { stats.model = model; return out; }
      last = new Error(`${model}: empty reply (${j.promptFeedback?.blockReason || j.candidates?.[0]?.finishReason || 'no content'})`);
    } catch (e) {
      last = new Error(`${model}: ${e.message}`); (last.tried ||= []);
      if (e.status === 404) bad.add(model);
      all.push(`${model} (${e.status || 'err'})`);
      if (e.status === 401 || e.status === 403) break;           // bad key - other models won't help
      // 400 / 404 / 429 / 5xx or network -> try the next model
    }
  }
  if (last) last.message = `tried ${all.join(', ')} - last: ${last.message.slice(0, 160)}`;
  throw last;
}
async function grokGen(system, user, { temp = 0.8, ms = 25000 } = {}) {
  const j = await post('https://api.x.ai/v1/chat/completions', { Authorization: `Bearer ${config.ai.grokKey}` },
    { model: config.ai.grokModel, temperature: temp, messages: [{ role: 'system', content: system }, { role: 'user', content: user }] }, ms);
  const out = j.choices?.[0]?.message?.content?.trim();
  if (!out) throw new Error('empty reply');
  return out;
}
const providers = {
  gemini: { gen: geminiGen, key: () => config.ai.geminiKey },
  grok: { gen: grokGen, key: () => config.ai.grokKey },
};
const order = () => (config.ai.primary === 'grok' ? ['grok', 'gemini'] : ['gemini', 'grok']);

function parse(raw) {
  const m = String(raw).match(/\{[\s\S]*\}/);
  if (!m) throw new Error('no json');
  const j = JSON.parse(m[0]);
  return { violation: !!j.violation, category: j.category || 'none', severity: Math.min(3, Math.max(1, Number(j.severity) || 1)), reason: j.reason || '' };
}

/** moderation classifier. Primary -> backup. Returns null if both fail. */
async function classify(text) {
  for (const name of order()) {
    if (!providers[name].key()) continue;
    try {
      const res = parse(await providers[name].gen(PROMPT, `Message:\n${text}`, { temp: 0, json: name === 'gemini', ms: 8000 }));
      stats.lastProvider = name; return { ...res, provider: name };
    } catch (err) { stats.failures[name]++; stats.lastError = `${name}: ${err.message}`; console.warn(`[ai] ${name} failed (${err.message})`); }
  }
  return null;
}

/** free-text generation. Primary -> backup. Returns string or null (reason in stats.lastError). */
async function ask(system, user) {
  for (const name of order()) {
    if (!providers[name].key()) continue;
    try { const out = await providers[name].gen(system, user); stats.lastProvider = name; return out; }
    catch (err) { stats.failures[name]++; stats.lastError = `${name}: ${err.message}`; console.warn(`[ai:ask] ${name} failed (${err.message})`); }
  }
  return null;
}

/** diagnostic: tests each configured provider and returns the real result / error */
async function diagnose() {
  const res = [];
  for (const name of Object.keys(providers)) {
    if (!providers[name].key()) { res.push(`**${name}:** no key set`); continue; }
    try { const out = await providers[name].gen('Reply with the single word OK.', 'ping', { ms: 15000 }); res.push(`**${name}:** working${stats.model && name === 'gemini' ? ` using \`${stats.model}\`` : ''}`); }
    catch (e) { res.push(`**${name}:** FAILED - ${e.message}`); }
  }
  return res;
}

const available = () => Object.entries(providers).filter(([, p]) => p.key()).map(([n]) => n);
module.exports = { classify, ask, available, stats, diagnose };
