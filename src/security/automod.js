const { PermissionFlagsBits } = require('discord.js');
const config = require('../config');
const store = require('../store');
const ai = require('../ai');
const moderation = require('../moderation');
const { trusted, clip, ids } = require('../util');

const INVITE = /(discord\.gg|discord(?:app)?\.com\/invite|dsc\.gg|invite\.gg)\/[\w-]+/i;
const recent = new Map();   // userId -> [{t, content, msg}]
const aiCooldown = new Map();

const LEET = { 0: 'o', 1: 'i', 3: 'e', 4: 'a', 5: 's', '@': 'a', $: 's', '!': 'i' };
const normalise = (s) => s.toLowerCase().replace(/[01345@$!]/g, (c) => LEET[c]);
const wordRe = config.badWords.length ? new RegExp(`\\b(${config.badWords.join('|')})\\b`, 'i') : null;

function profanity(content) {
  const n = normalise(content);
  if (wordRe && wordRe.test(n)) return true;
  const squashed = n.replace(/[^a-z]/g, ''); // catches "f u c k" / "f.u.c.k"
  return config.badWords.some((w) => w.length >= 4 && squashed.includes(w));
}

async function punish(msg, { category, reason, strikes = 1, provider }) {
  recentClear(msg.author.id);
  await msg.delete().catch(() => {});
  const res = await moderation.addStrike(msg.guild, msg.author, strikes, `AutoMod (${category}): ${reason}`, 'AutoMod', {
    extra: `**Channel:** <#${msg.channelId}>\n**Detected by:** ${provider || 'Bot filter'}\n**Message:** \`\`\`${clip(msg.content.replace(/`/g, "'"), 400) || '[no text]'}\`\`\``,
  });
  const note = await msg.channel.send({
    content: `<@${msg.author.id}> your message was removed: **${reason}**. Strike **${res.after}/15**${res.actionText ? ` - ${res.actionText}` : ''}.`,
    allowedMentions: { users: [msg.author.id] },
  }).catch(() => null);
  if (note) setTimeout(() => note.delete().catch(() => {}), 8000);
}

const recentClear = (id) => recent.delete(id);

async function handle(msg) {
  const s = store.data.settings;
  if (!s.automod || !msg.guild || msg.author.bot || msg.webhookId || !msg.member) return;
  if (trusted(msg.author.id, msg.guild)) return;
  if (ids(config.roles.bypass).some((id) => msg.member.roles.cache.has(id))) return;
  const content = msg.content || '';

  // 1) invite links without permission
  if (INVITE.test(content)) {
    const allowed = config.roles.inviteAllowed.some((id) => msg.member.roles.cache.has(id));
    if (!allowed) return punish(msg, { category: 'invite', reason: 'Posting invite links without permission' });
  }

  // 2) @everyone / @here without permission, mass mentions
  if (/@(everyone|here)/.test(content) && !msg.member.permissions.has(PermissionFlagsBits.MentionEveryone))
    return punish(msg, { category: 'mention', reason: 'Attempting to mention @everyone/@here' });
  if (msg.mentions.users.size + msg.mentions.roles.size >= 6)
    return punish(msg, { category: 'mention', reason: 'Mass mentions' });

  // 3) spam (5 msgs / 5s, or 3 identical / 20s)
  const now = Date.now();
  const list = (recent.get(msg.author.id) || []).filter((m) => now - m.t < 20000);
  list.push({ t: now, content, msg });
  recent.set(msg.author.id, list);
  const burst = list.filter((m) => now - m.t < 5000);
  const dupes = content.length > 2 ? list.filter((m) => m.content === content) : [];
  if (burst.length >= 5 || dupes.length >= 3) {
    const ids = list.map((m) => m.msg.id);
    msg.channel.bulkDelete(ids, true).catch(() => {});
    return punish(msg, { category: 'spam', reason: 'Spamming messages' });
  }

  // 4) bot-side profanity
  if (content && profanity(content)) return punish(msg, { category: 'swearing', reason: 'Inappropriate language' });

  // 5) AI check (Gemini -> Grok backup)
  if (s.ai && content.length >= 5 && ai.available().length) {
    const last = aiCooldown.get(msg.author.id) || 0;
    if (now - last < 1500) return;
    aiCooldown.set(msg.author.id, now);
    const verdict = await ai.classify(content);
    const min = config.securityLevels[s.level].minAiSeverity;
    if (verdict?.violation && verdict.severity >= min && verdict.category !== 'none')
      return punish(msg, { category: verdict.category, reason: verdict.reason || verdict.category, strikes: verdict.severity >= 3 ? 2 : 1, provider: `AI (${verdict.provider})` });
  }
}

module.exports = { handle };
