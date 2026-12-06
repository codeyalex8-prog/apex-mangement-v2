const ai = require('./ai');
const config = require('./config');
const store = require('./store');
const { quick } = require('./ui');
const { t } = require('./emojis');
const { clip } = require('./util');
const ticketPanel = require('./handlers/ticketpanel');

const PRIOS = ['low', 'normal', 'high', 'urgent'];

/** AI triage: reads a fresh ticket and sets priority + a one-line summary on the panel */
async function triage(channel, tk) {
  if (!ai.available().length) return;
  const body = [...(tk.fields || []), ['Reason', tk.reason]].map(([k, v]) => `${k}: ${v}`).join('\n');
  const out = await ai.ask(
    'You triage support tickets for an advertising community server. Reply with ONLY JSON: {"priority":"low|normal|high|urgent","summary":"max 20 words"}. urgent = serious problem such as a scam, raid, staff abuse or urgent report; high = upset member or time-sensitive ad issue; normal = standard; low = casual enquiry.',
    body,
  );
  const m = out && out.match(/\{[\s\S]*\}/);
  if (!m) return;
  try {
    const j = JSON.parse(m[0]);
    if (PRIOS.includes(j.priority)) tk.priority = j.priority;
    if (j.summary) tk.aiSummary = clip(String(j.summary), 200);
    store.save();
    await ticketPanel.refresh(channel, tk);
  } catch {}
}

const lastFrust = new Map();
/** AI mood watch: warns staff (once per ticket) if the client sounds frustrated */
async function watchMood(m, tk) {
  if (tk.frustWarned || m.content.length < 25 || !ai.available().length) return;
  if (Date.now() - (lastFrust.get(m.channelId) || 0) < 5 * 60e3) return;
  lastFrust.set(m.channelId, Date.now());
  const out = await ai.ask('Answer with ONLY YES or NO: is this customer message clearly angry, upset or frustrated (not just a normal question)?', m.content);
  if (!out || !/^yes/i.test(out)) return;
  tk.frustWarned = true; store.save();
  const target = tk.claimedBy ? `<@${tk.claimedBy}>` : require('./util').roleMentions(config.roles.staff);
  m.channel.send({ ...quick(`${t('alert', 'Heads up')} ${target} - the client sounds **frustrated**. Please reply with extra care and keep them updated.`, false), allowedMentions: { parse: ['users', 'roles'] } }).catch(() => {});
}

module.exports = { triage, watchMood };
