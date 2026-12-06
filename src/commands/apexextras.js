// QOTD, blacklist, ads, queue, partnerships, media, counting channel, staff quota.
const { SlashCommandBuilder, MessageFlags } = require('discord.js');
const store = require('../store');
const config = require('../config');
const ai = require('../ai');
const { t } = require('../emojis');
const { txt, sep, gallery, makePanel, quick, isStaff } = require('../ui');
const { clip, ids, isOwner } = require('../util');

const EPH = MessageFlags.Ephemeral;
const env = process.env;
// IDs are built in (you can still override any of them in .env)
const CH = {
  qotd: env.QOTD_CHANNEL_ID || '1571776147635703928',
  counting: env.COUNTING_CHANNEL_ID || '1576414935129399366',
  blacklist: env.BLACKLIST_CHANNEL_ID, paidads: env.PAIDADS_CHANNEL_ID, ourads: env.OURADS_CHANNEL_ID,
  partners: env.PARTNERSHIP_CHANNEL_ID, media: env.MEDIA_CHANNEL_ID, queue: env.QUEUE_CHANNEL_ID,
};
const ROLE = { qotd: env.QOTD_ROLE_ID || '1578223913752723627', quota: env.QUOTA_ROLE_ID || '1567315859117047898' };
const QUOTA_TARGET = Number(env.QUOTA_TARGET) || 100;
const X = () => { const a = (store.data.apex ||= {}); a.qotd ||= { last: 0, queue: [], used: [] }; a.count ||= { n: 0, last: null }; a.quota ||= {}; a.queue ||= { items: [], msg: null }; a.blacklist ||= []; a.bump ||= { last: 0, count: 0, remind: null }; a.ads ||= { paidads: 0, ourad: 0, partnerships: 0 }; return a; };
const BUMP_LINK = process.env.BUMP_LINK || 'https://discord.gg/vGAExGy6D';

const NOPING = { allowedMentions: { parse: [] } };
const card = (title, lines, opts = {}) => makePanel((c) => {
  c.addTextDisplayComponents(txt(`## ${title}`));
  c.addSeparatorComponents(sep());
  c.addTextDisplayComponents(txt(lines.join('\n')));
  if (opts.image) { c.addSeparatorComponents(sep()); c.addMediaGalleryComponents(gallery(opts.image)); }
}, { footer: opts.footer !== false });

const allowed = (m, g) => isStaff(m) || isOwner(m.id, g) || [ROLE.quota, ...config.roles.mod, ...config.roles.senior, ...config.roles.infract, ...config.roles.promote, ...ids(config.roles.staff)].some((id) => id && m.roles.cache.has(id));
const needStaff = (i) => (!allowed(i.member, i.guild) ? i.reply({ ...quick('Staff only.'), flags: EPH }) : null);
async function chan(i, id) { return (id && (await i.client.channels.fetch(id).catch(() => null))) || i.channel; }
const isUrl = (s) => /^https?:\/\/\S+$/i.test(s) || /^discord\.gg\/\S+$/i.test(s);

/* ---------------------------------------------------------------- QOTD */
const QUESTIONS = [
  "What's the best advertising tip you've ever learned?", 'What server are you proudest of working on?', 'Coffee or tea while you work?',
  "What's one skill you want to learn this year?", 'What is your favourite Discord feature?', "What's the best game you've played recently?",
  'Morning person or night owl?', "What's a goal you want to hit this month?", 'What song is stuck in your head right now?',
  'If you could advertise anything in the world, what would it be?', "What's your favourite way to relax after a long day?",
  'Which is better: dark mode or light mode?', "What's the best piece of advice you've been given?", 'What is your dream holiday destination?',
  "What's the most useful bot you've ever used?", 'Cats or dogs?', "What's your favourite food?", 'What makes a great community?',
  "What's one thing you'd change about Discord?", 'What movie or show can you watch on repeat?', 'What hobby do you do outside of Discord?',
  'What was your first ever Discord server?', "What's the best ad you've ever seen?", 'Which would you rather: unlimited money or unlimited time?',
];
async function postQotd(client, question, by) {
  const ch = await client.channels.fetch(CH.qotd).catch(() => null);
  if (!ch) throw new Error('QOTD channel not found');
  const d = X().qotd;
  let q = question || d.queue.shift();
  if (!q) {
    q = QUESTIONS.filter((x) => !d.used.includes(x))[0] || (d.used = [], QUESTIONS[0]);
    if (ai.available().length) { const g = await ai.ask('Write ONE fun, friendly question of the day for a Discord community about advertising and general life. Under 20 words. Reply with only the question.', 'Question of the day'); if (g && g.length < 200) q = g.replace(/^["']|["']$/g, ''); }
  }
  d.used.push(q); if (d.used.length > 60) d.used.shift();
  d.last = Date.now(); store.save();
  const role = ids(ROLE.qotd)[0];
  await ch.send({
    ...card(`${t('question', 'Question of the Day')}`, [`${role ? `<@&${role}>\n` : ''}**${q}**`, '', `-# Reply below and tell us your answer${by ? ` - asked by <@${by}>` : ''}`]),
    allowedMentions: { roles: role ? [role] : [], parse: [] },
  });
  return q;
}
function qotdTick(client) {
  const d = X().qotd;
  if (Date.now() - d.last < 24 * 3600e3) return;
  d.last = Date.now() - 24 * 3600e3 + 60e3; // retry in a minute if it fails, never spam
  postQotd(client).catch((e) => console.warn('[qotd]', e.message));
}

/* ---------------------------------------------------------------- QUEUE (auto-updating) */
const queuePanel = () => {
  const items = X().queue.items;
  const lines = items.length ? items.map((a, n) => `**${n + 1}.** ${clip(a.text, 160)}\n-# by <@${a.by}> - <t:${Math.floor(a.at / 1000)}:R>`) : ['*The queue is empty.*'];
  return card(`${t('queue', 'Advertisement Queue')}`, [...lines, '', `-# ${items.length} in queue - updates automatically - last updated <t:${Math.floor(Date.now() / 1000)}:R>`], { footer: false });
};
async function refreshQueue(client) {
  const m = X().queue.msg; if (!m) return;
  try {
    const ch = await client.channels.fetch(m.channelId);
    const msg = await ch.messages.fetch(m.messageId);
    const p = queuePanel();
    await msg.edit({ components: p.components, flags: p.flags, ...NOPING });
  } catch (e) { if (e.code === 10008 || e.code === 10003) { X().queue.msg = null; store.save(); } }
}

/* ---------------------------------------------------------------- QUOTA */
const dayKey = (d = Date.now()) => Math.floor(d / 86400e3);
function countMsg(m) {
  if (m.author.bot || !m.guild) return;
  const q = (X().quota ||= {});
  const u = (q[m.author.id] ||= {});
  const k = dayKey(); u[k] = (u[k] || 0) + 1;
  for (const key of Object.keys(u)) if (Number(key) < k - 8) delete u[key];
  quotaDirty = true;
}
let quotaDirty = false;
const weekCount = (uid) => { const u = X().quota?.[uid] || {}, k = dayKey(); return Object.entries(u).filter(([d]) => Number(d) > k - 7).reduce((a, [, n]) => a + n, 0); };
const tick = (n) => (n >= QUOTA_TARGET ? t('check', '') : t('x', '')) || (n >= QUOTA_TARGET ? '✅' : '❌');

/* ---------------------------------------------------------------- COUNTING */
async function handleCounting(m) {
  if (m.author.bot || m.channelId !== CH.counting) return;
  const c = X().count;
  const match = m.content.trim().match(/^(\d+)(?:\s|$)/);
  const n = match ? Number(match[1]) : NaN;
  const bad = async (why) => {
    await m.delete().catch(() => {});
    const w = await m.channel.send({ ...quick(`<@${m.author.id}> ${why} The next number is **${c.n + 1}**.`, false), allowedMentions: { users: [m.author.id] } }).catch(() => null);
    if (w) setTimeout(() => w.delete().catch(() => {}), 5000);
  };
  if (!Number.isInteger(n)) return bad('Only numbers are allowed in this channel.');
  if (c.last === m.author.id) return bad('You cannot count twice in a row.');
  if (n !== c.n + 1) return bad('Wrong number.');
  c.n = n; c.last = m.author.id; store.save();
  m.react('✅').catch(() => {});
}

/* ---------------------------------------------------------------- commands */
const S = (n, d) => new SlashCommandBuilder().setName(n).setDescription(d);
const link = (o) => o.setName('link').setDescription('Server invite link').setRequired(true).setMaxLength(200);
const text = (o, n, d, max = 1500) => o.setName(n).setDescription(d).setRequired(true).setMaxLength(max);

const commands = [
  {
    data: S('qotd', 'Post a Question of the Day now (staff)').addStringOption((o) => o.setName('question').setDescription('Your question (blank = next queued / auto)').setMaxLength(250))
      .addBooleanOption((o) => o.setName('queue_only').setDescription('Just add it to the queue for a later day')),
    async execute(i) {
      if (needStaff(i)) return;
      const q = i.options.getString('question');
      if (q && i.options.getBoolean('queue_only')) { X().qotd.queue.push(q); store.save(); return i.reply({ ...quick(`${t('check', 'Question queued.')}`), flags: EPH }); }
      await i.deferReply({ flags: EPH });
      try { const used = await postQotd(i.client, q, i.user.id); return i.editReply(quick(`${t('check', `Posted in <#${CH.qotd}>:`)} ${clip(used, 200)}`)); }
      catch (e) { return i.editReply(quick(`Failed: ${e.message}`)); }
    },
  },
  {
    data: S('blacklist', 'Blacklist a server').addStringOption((o) => link(o)).addStringOption((o) => text(o, 'reason', 'Reason', 800))
      .addAttachmentOption((o) => o.setName('proof').setDescription('Proof (image)').setRequired(true)),
    async execute(i) {
      if (needStaff(i)) return;
      const proof = i.options.getAttachment('proof');
      const ch = await chan(i, CH.blacklist || config.channels.mod);
      X().blacklist.push({ link: i.options.getString('link').toLowerCase().replace(/^https?:\/\//, ''), reason: i.options.getString('reason'), by: i.user.id, at: Date.now(), proof: proof.url }); store.save();
      await ch.send({ ...card(`${t('alert', 'Server Blacklisted')}`, [`**Server:** ${i.options.getString('link')}`, `**Reason:** ${clip(i.options.getString('reason'), 800)}`, `**Blacklisted by:** <@${i.user.id}>`, `**Date:** <t:${Math.floor(Date.now() / 1000)}:F>`], { image: proof.url }), ...NOPING });
      return i.reply({ ...quick(`${t('check', `Blacklist posted in <#${ch.id}>.`)}`), flags: EPH });
    },
  },
  ...[['paidads', 'Post a paid advertisement', 'paidads', 'Paid Advertisement'], ['ourad', 'Post our own advertisement', 'ourads', 'Apex Advertising'], ['partnerships', 'Post a partnership', 'partners', 'Partnership']].map(([name, desc, key, title]) => ({
    data: S(name, desc).addStringOption((o) => link(o)).addStringOption((o) => text(o, 'ad', 'The advertisement text', 1800)),
    async execute(i) {
      if (needStaff(i)) return;
      const ch = await chan(i, CH[key]); X().ads[name] = (X().ads[name] || 0) + 1; store.save();
      await ch.send({ ...card(`${t(name === 'partnerships' ? 'partners' : 'megaphone', title)}`, [clip(i.options.getString('ad'), 1800), '', `${t('link', '**Join:**')} ${i.options.getString('link')}`, `-# Posted by <@${i.user.id}>`]), ...NOPING });
      return i.reply({ ...quick(`${t('check', `Posted in <#${ch.id}>.`)}`), flags: EPH });
    },
  })),
  {
    data: S('media', 'Post a picture in a nice embed').addAttachmentOption((o) => o.setName('picture').setDescription('The picture').setRequired(true))
      .addStringOption((o) => o.setName('caption').setDescription('Optional caption').setMaxLength(500)),
    async execute(i) {
      if (needStaff(i)) return;
      const pic = i.options.getAttachment('picture');
      if (!pic.contentType?.startsWith('image/')) return i.reply({ ...quick('That file is not an image.'), flags: EPH });
      const ch = await chan(i, CH.media);
      await ch.send({ ...card(`${t('star', 'Media')}`, [i.options.getString('caption') || '', `-# Posted by <@${i.user.id}>`].filter(Boolean), { image: pic.url }), ...NOPING });
      return i.reply({ ...quick(`${t('check', `Posted in <#${ch.id}>.`)}`), flags: EPH });
    },
  },
  {
    data: S('que', 'Advertisement queue')
      .addSubcommand((s) => s.setName('ad').setDescription('Add an ad to the queue').addStringOption((o) => text(o, 'ad', 'The advertisement', 300)))
      .addSubcommand((s) => s.setName('embed').setDescription('Post the live queue embed (auto-updates)'))
      .addSubcommand((s) => s.setName('next').setDescription('Remove the first ad from the queue (staff)'))
      .addSubcommand((s) => s.setName('remove').setDescription('Remove a queue entry (staff)').addIntegerOption((o) => o.setName('number').setDescription('Position').setRequired(true).setMinValue(1))),
    async execute(i) {
      const sub = i.options.getSubcommand(), qd = X().queue;
      if (sub === 'ad') {
        qd.items.push({ text: i.options.getString('ad'), by: i.user.id, at: Date.now() }); store.save();
        refreshQueue(i.client);
        return i.reply({ ...quick(`${t('check', `Added - you are **#${qd.items.length}** in the queue.`)}`), flags: EPH });
      }
      if (needStaff(i)) return;
      if (sub === 'embed') {
        const ch = await chan(i, CH.queue);
        const old = qd.msg && await i.client.channels.fetch(qd.msg.channelId).then((c) => c.messages.delete(qd.msg.messageId)).catch(() => {});
        const p = queuePanel();
        const m = await ch.send({ ...p, ...NOPING });
        qd.msg = { channelId: m.channelId, messageId: m.id }; store.save();
        return i.reply({ ...quick(`${t('check', 'Queue posted - it updates by itself.')}`), flags: EPH });
      }
      if (sub === 'next') { const a = qd.items.shift(); store.save(); refreshQueue(i.client); return i.reply({ ...quick(a ? `${t('check', `Removed: ${clip(a.text, 120)}`)}` : 'The queue is empty.'), flags: EPH }); }
      const n = i.options.getInteger('number');
      if (n > qd.items.length) return i.reply({ ...quick('No entry at that position.'), flags: EPH });
      qd.items.splice(n - 1, 1); store.save(); refreshQueue(i.client);
      return i.reply({ ...quick(`${t('check', `Removed entry #${n}.`)}`), flags: EPH });
    },
  },
  {
    data: S('quota', 'Staff message quota (last 7 days)')
      .addSubcommand((s) => s.setName('user').setDescription('Check one person').addUserOption((o) => o.setName('user').setDescription('Staff member (default: you)')))
      .addSubcommand((s) => s.setName('all').setDescription('Check every staff member')),
    async execute(i) {
      if (needStaff(i)) return;
      if (i.options.getSubcommand() === 'user') {
        const u = i.options.getUser('user') || i.user, n = weekCount(u.id);
        return i.reply({ ...quick(`## ${tick(n)} Quota - ${u.displayName}\n<@${u.id}> sent **${n}** message${n === 1 ? '' : 's'} in the last 7 days (target **${QUOTA_TARGET}**).\n${n >= QUOTA_TARGET ? 'Quota **met**.' : `Quota **not met** - ${QUOTA_TARGET - n} to go.`}`, false), ...NOPING });
      }
      await i.deferReply();
      await i.guild.members.fetch().catch(() => {});
      const role = i.guild.roles.cache.get(ids(ROLE.quota)[0]);
      if (!role) return i.editReply(quick('Staff role not found - set QUOTA_ROLE_ID.'));
      const rows = [...role.members.values()].filter((m) => !m.user.bot).map((m) => [m, weekCount(m.id)]).sort((a, b) => b[1] - a[1]);
      const met = rows.filter((r) => r[1] >= QUOTA_TARGET).length;
      const body = rows.map(([m, n]) => `${tick(n)} <@${m.id}> - **${n}**`).join('\n') || 'Nobody has that role.';
      return i.editReply({ ...quick(`## ${t('stats', 'Staff Quota - last 7 days')}\n${clip(body, 3400)}\n\n-# ${met}/${rows.length} met the ${QUOTA_TARGET} message quota`, false), ...NOPING });
    },
  },

  {
    data: S('bump', 'Post our server bump advertisement'),
    async execute(i) {
      const b = X().bump, wait = 2 * 3600e3 - (Date.now() - b.last);
      if (wait > 0) return i.reply({ ...quick(`${t('alert', `Bump is on cooldown - ready <t:${Math.floor((Date.now() + wait) / 1000)}:R>.`)}`), flags: EPH });
      b.last = Date.now(); b.count++; b.remind = { channelId: i.channelId, at: Date.now() + 2 * 3600e3 }; store.save();
      const ch = await chan(i, process.env.BUMP_CHANNEL_ID);
      await ch.send({ ...card(`${t('rocket', 'Server Bump')}`, [`**${config.brand.name}** - ${config.brand.tagline}`, '', `${t('link', '**Join us:**')} ${BUMP_LINK}`, '', `-# Bumped by <@${i.user.id}> - total bumps: **${b.count}**`]), ...NOPING });
      return i.reply({ ...quick(`${t('check', `Bumped! I'll remind you when it's ready again.`)}`), flags: EPH });
    },
  },
  {
    data: S('leaderboard', 'Most active members in the last 7 days'),
    async execute(i) {
      const rows = Object.keys(X().quota).map((id) => [id, weekCount(id)]).filter((r) => r[1] > 0).sort((a, b) => b[1] - a[1]).slice(0, 10);
      const medal = ['🥇', '🥈', '🥉'];
      return i.reply({ ...quick(`## ${t('stats', 'Weekly Leaderboard')}\n${rows.map(([id, n], k) => `${medal[k] || `**${k + 1}.**`} <@${id}> - **${n}** messages`).join('\n') || 'No activity recorded yet.'}`, false), ...NOPING });
    },
  },
  {
    data: S('adreview', 'AI reviews your advertisement and suggests improvements').addStringOption((o) => text(o, 'ad', 'Paste your ad', 1500)),
    async execute(i) {
      if (!ai.available().length) return i.reply({ ...quick('AI is not configured - set `GEMINI_API_KEY` or `GROK_API_KEY`.'), flags: EPH });
      await i.deferReply();
      const out = await ai.ask('You review Discord server advertisements. Give a score out of 10, 3 short strengths, 3 short improvements, then one improved headline. Under 180 words. Plain Discord markdown.', i.options.getString('ad'));
      if (!out) return i.editReply(quick(`The AI hit a problem (${ai.stats.lastError || 'unknown'}).`, false));
      return i.editReply({ ...quick(`## ${t('megaphone', 'Ad Review')}\n${clip(out, 3600)}\n-# AI generated`, false), ...NOPING });
    },
  },
  {
    data: S('blacklistcheck', 'Check whether a server link is blacklisted').addStringOption((o) => link(o)),
    async execute(i) {
      if (needStaff(i)) return;
      const q = i.options.getString('link').toLowerCase().replace(/^https?:\/\//, '');
      const hit = X().blacklist.find((b) => b.link === q || b.link.endsWith(q.split('/').pop()));
      return i.reply({ ...quick(hit ? `${t('x', '**Blacklisted**')}\n**Reason:** ${clip(hit.reason, 500)}\n**By:** <@${hit.by}> - <t:${Math.floor(hit.at / 1000)}:D>` : `${t('check', 'Not on the blacklist.')}`), flags: EPH, ...NOPING });
    },
  },
  {
    data: S('unblacklist', 'Remove a server from the blacklist').addStringOption((o) => link(o)),
    async execute(i) {
      if (needStaff(i)) return;
      const q = i.options.getString('link').toLowerCase().replace(/^https?:\/\//, ''), b = X().blacklist, n = b.length;
      X().blacklist = b.filter((e) => !(e.link === q || e.link.endsWith(q.split('/').pop()))); store.save();
      return i.reply({ ...quick(n > X().blacklist.length ? `${t('check', 'Removed from the blacklist.')}` : 'That server is not blacklisted.'), flags: EPH });
    },
  },
  {
    data: S('aicheck', 'Test the AI connection and show the exact error (staff)'),
    async execute(i) {
      if (needStaff(i)) return;
      await i.deferReply({ flags: EPH });
      const r = await ai.diagnose();
      return i.editReply(quick(`## AI check\n**Node:** ${process.version}\n${r.join('\n')}\n-# Keys are read from GEMINI_API_KEY / GROK_API_KEY in your .env`));
    },
  },
  {
    data: S('counting', 'Counting channel stats'),
    async execute(i) {
      const c = X().count;
      return i.reply({ ...quick(`## ${t('stats', 'Counting')}\nCurrent number: **${c.n}** in <#${CH.counting}>\nNext number: **${c.n + 1}**${c.last ? `\nLast counter: <@${c.last}>` : ''}`, false), ...NOPING });
    },
  },
];

// show the real error instead of a generic message
for (const c of commands) { const run = c.execute; c.execute = async (i) => { try { await run(i); } catch (e) { console.error(`[/${i.commandName}]`, e); const m = { ...quick(`Failed: ${clip(e.message, 300)}`), flags: EPH }; if (i.deferred || i.replied) await i.followUp(m).catch(() => {}); else await i.reply(m).catch(() => {}); } }; }

function register(client) {
  client.on('messageCreate', (m) => { try { countMsg(m); } catch {} handleCounting(m).catch((e) => console.warn('[counting]', e.message)); });
  setInterval(() => { if (quotaDirty) { quotaDirty = false; store.save(); } }, 30_000);
  setInterval(() => qotdTick(client), 60_000);
  setInterval(async () => {
    const b = X().bump;
    if (b.remind && Date.now() >= b.remind.at) {
      const r = b.remind; b.remind = null; store.save();
      (await client.channels.fetch(r.channelId).catch(() => null))?.send({ ...quick(`${t('rocket', 'Time to **/bump** again!')}`, false), ...NOPING }).catch(() => {});
    }
    // weekly staff quota report: Sunday 18:00 UTC to QUOTA_REPORT_CHANNEL_ID (if set)
    const now = new Date(), key = `${now.getUTCFullYear()}-${Math.floor(now.getTime() / 604800e3)}`;
    if (process.env.QUOTA_REPORT_CHANNEL_ID && now.getUTCDay() === 0 && now.getUTCHours() === 18 && X().reported !== key) {
      X().reported = key; store.save();
      const g = client.guilds.cache.get(config.guildId), role = g?.roles.cache.get(ids(ROLE.quota)[0]);
      const ch = await client.channels.fetch(process.env.QUOTA_REPORT_CHANNEL_ID).catch(() => null);
      if (role && ch) { const rows = [...role.members.values()].filter((m) => !m.user.bot).map((m) => [m, weekCount(m.id)]).sort((a, b) => b[1] - a[1]); ch.send({ ...quick(`## ${t('stats', 'Weekly Staff Quota Report')}\n${clip(rows.map(([m, n]) => `${tick(n)} <@${m.id}> - **${n}**`).join('\n'), 3400)}\n-# ${rows.filter((r) => r[1] >= QUOTA_TARGET).length}/${rows.length} met ${QUOTA_TARGET}`, false), ...NOPING }).catch(() => {}); }
    }
  }, 60_000);
  setInterval(() => refreshQueue(client), 5 * 60_000);
  qotdTick(client);
}
module.exports = { commands, register };
