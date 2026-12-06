// Apex Advertising extras: 20 new features (economy, levels, games, utilities, passive systems).
const { SlashCommandBuilder } = require('discord.js');
const store = require('../store');
const { quick } = require('../ui');
const { clip, parseDuration } = require('../util');

const NOMENT = { allowedMentions: { parse: [] } };
const pub = (text) => ({ ...quick(clip(text, 3800), false), ...NOMENT });
const E = () => (store.data.extras ||= { afk: {}, snipes: {} });
const pick = (a) => a[Math.floor(Math.random() * a.length)];
const cmds = [];
const add = (data, execute) => cmds.push({ data, execute });
const S = (n, d) => new SlashCommandBuilder().setName(n).setDescription(d);
const str = (b, n, d, req = true, max = 300) => b.addStringOption((o) => o.setName(n).setDescription(d).setRequired(req).setMaxLength(max));
const int = (b, n, d, req = true, min = 1, max = 1e9) => b.addIntegerOption((o) => o.setName(n).setDescription(d).setRequired(req).setMinValue(min).setMaxValue(max));

/* 9 */ add(str(S('afk', 'Set an AFK status; people who ping you get told'), 'reason', 'Why are you away?', false, 100), (i) => {
  E().afk[i.user.id] = { reason: i.options.getString('reason') || 'AFK', at: Date.now() }; store.save();
  return i.reply(pub(`<@${i.user.id}> is now AFK: ${i.options.getString('reason') || 'AFK'}`));
});
/* 10 */ add(S('snipe', 'Show the last deleted message in this channel'), (i) => {
  const s = E().snipes[i.channelId];
  if (!s) return i.reply(quick('Nothing to snipe here.'));
  return i.reply(pub(`## Sniped\n**${s.author}** (<t:${Math.floor(s.at / 1000)}:R>):\n${clip(s.text, 1500)}`));
});
const TRIVIA = [
  ['What colour do you get mixing blue and yellow?', 'Green', ['Purple', 'Orange', 'Brown']], ['How many sides does a hexagon have?', '6', ['5', '7', '8']],
  ['Which format is best for logos with transparency?', 'PNG', ['JPG', 'BMP', 'DOC']], ['What does RGB stand for?', 'Red Green Blue', ['Red Gold Black', 'Rose Grey Blue', 'Real Green Bright']],
  ['Which planet is the Red Planet?', 'Mars', ['Venus', 'Jupiter', 'Mercury']], ['What is 12 x 12?', '144', ['124', '122', '154']],
  ['What does CSS style?', 'Web pages', ['Databases', 'Servers', 'Images only']], ['Which is a primary colour?', 'Red', ['Green', 'Orange', 'Pink']],
];
/* 11 */ add(S('trivia', 'Answer a trivia question'), async (i) => {
  const { ActionRowBuilder, ButtonBuilder, ButtonStyle, MessageFlags } = require('discord.js');
  const [q, a, wrong] = pick(TRIVIA), opts = [a, ...wrong].sort(() => Math.random() - 0.5);
  const row = new ActionRowBuilder().addComponents(opts.map((o, n) => new ButtonBuilder().setCustomId(`xt:${n}`).setLabel(o).setStyle(ButtonStyle.Secondary)));
  const m = await i.reply({ content: `**Trivia:** ${q}\n-# You have 15 seconds`, components: [row], fetchReply: true });
  try {
    const b = await m.awaitMessageComponent({ filter: (x) => x.user.id === i.user.id, time: 15000 });
    const ok = opts[Number(b.customId.split(':')[1])] === a;
    await b.update({ content: `**Trivia:** ${q}\n${ok ? `Correct! **${a}** ` : `Wrong. The answer was **${a}**.`}`, components: [] });
  } catch { await i.editReply({ content: `Time's up! The answer was **${a}**.`, components: [] }).catch(() => {}); }
});
const JOKES = ['Why did the advert go to therapy? It had too many unresolved impressions.', 'I would tell you a UDP joke, but you might not get it.', 'Why do bots make bad friends? They always take things literally.', 'A pixel walked into a bar. It was already a little drunk on RGB.', 'Why was the livery nervous? It had a lot riding on its first coat.', 'There are 10 types of people: those who understand binary and those who do not.'];
/* 12 */ add(S('joke', 'A random (terrible) joke'), (i) => i.reply(pub(`## Joke\n${pick(JOKES)}`)));
const FACTS = ['Honey never spoils; edible honey has been found in ancient tombs.', 'The first computer bug was a real moth found in a relay in 1947.', 'Octopuses have three hearts.', 'The Roblox platform launched in 2006.', 'A day on Venus is longer than its year.', 'The "@" symbol is called a "strudel" in Hebrew.', 'Bananas are berries, strawberries are not.'];
/* 13 */ add(S('fact', 'A random fun fact'), (i) => i.reply(pub(`## Fun fact\n${pick(FACTS)}`)));
/* 14 */ add(S('ship', 'Check the compatibility of two members').addUserOption((o) => o.setName('first').setDescription('First').setRequired(true)).addUserOption((o) => o.setName('second').setDescription('Second').setRequired(true)), (i) => {
  const a = i.options.getUser('first'), b = i.options.getUser('second');
  const pct = [...[a.id, b.id].sort().join('')].reduce((s, c) => (s * 31 + c.charCodeAt(0)) % 101, 7);
  return i.reply(pub(`## Ship\n**${a.displayName}** + **${b.displayName}** = **${pct}%**\n\`${'█'.repeat(Math.round(pct / 10))}${'░'.repeat(10 - Math.round(pct / 10))}\``));
});
/* 15 */ add(str(S('choose', 'Let the bot choose between options'), 'options', 'Separate with commas', true, 300), (i) => {
  const o = i.options.getString('options').split(',').map((x) => x.trim()).filter(Boolean);
  return o.length < 2 ? i.reply(quick('Give at least 2 options separated by commas.')) : i.reply(pub(`I choose: **${pick(o)}**`));
});
/* 16 */ add(str(S('qr', 'Generate a QR code for a link or text'), 'text', 'Link or text', true, 300), async (i) => {
  const { gallery, makePanel, txt } = require('../ui');
  const url = `https://api.qrserver.com/v1/create-qr-code/?size=300x300&margin=10&data=${encodeURIComponent(i.options.getString('text'))}`;
  const p = makePanel((c) => { c.addTextDisplayComponents(txt('## QR code')); c.addMediaGalleryComponents(gallery(url)); }, { banner: false, footer: false });
  return i.reply(p);
});
/* 17 */ add(str(S('calc', 'Calculator (+ - * / % ^ and parentheses)'), 'expression', 'e.g. (12+8)*3', true, 100), (i) => {
  const e = i.options.getString('expression').replace(/\s+/g, '').replace(/\^/g, '**');
  if (!/^[\d+\-*/%().]+$/.test(e)) return i.reply(quick('Only numbers and + - * / % ^ ( ) are allowed.'));
  try { const r = Function(`"use strict";return (${e})`)(); return i.reply(pub(`\`${i.options.getString('expression')}\` = **${Number.isFinite(r) ? r : 'undefined'}**`)); } catch { return i.reply(quick('That expression is not valid.')); }
});
/* 18 */ add(S('botstats', 'Bot uptime, ping and memory'), (i) => {
  const up = process.uptime(), c = i.client;
  return i.reply(pub(`## Bot stats\n**Uptime:** ${Math.floor(up / 86400)}d ${Math.floor(up % 86400 / 3600)}h ${Math.floor(up % 3600 / 60)}m\n**Ping:** ${c.ws.ping}ms | **Servers:** ${c.guilds.cache.size} | **Commands:** ${c.commands.size}\n**Memory:** ${(process.memoryUsage().rss / 1048576).toFixed(0)} MB`));
});
/* 19 */ add(str(S('timestamp', 'Convert a time from now into Discord timestamps'), 'in', 'e.g. 2h30m, 3d', true, 20), (i) => {
  const ms = parseDuration(i.options.getString('in')); if (!ms) return i.reply(quick('Use something like `2h30m` or `3d`.'));
  const t = Math.floor((Date.now() + ms) / 1000);
  return i.reply(pub(`<t:${t}:F>\n<t:${t}:R>\nCopy: \`<t:${t}:F>\` \`<t:${t}:R>\``));
});
/* 20 */ add(S('hug', 'Give someone a hug').addUserOption((o) => o.setName('user').setDescription('Who').setRequired(true)), (i) => {
  const t = i.options.getUser('user'); const g = ['gives a big warm hug to', 'squeezes', 'sneaks up and hugs', 'gently hugs'];
  return i.reply(pub(`**${i.user.displayName}** ${pick(g)} **${t.displayName}** 🤗`));
});

/* NEW 1 */ const WYR = ['Be able to fly or be invisible?', 'Always be 10 minutes late or 20 minutes early?', 'Have unlimited ad budget or unlimited time to promote?', 'Only use dark mode forever or only light mode forever?', 'Live in the city or in the countryside?', 'Never lag again or never get a bug again?'];
add(S('wyr', 'Would you rather... (reactions to vote)'), async (i) => { const q = pick(WYR), [a, b] = q.replace('?', '').split(' or '); await i.reply(pub(`## Would you rather\n🅰️ ${a}\n🅱️ ${b}`)); const m = await i.fetchReply(); await m.react('🅰️').catch(() => {}); await m.react('🅱️').catch(() => {}); });
/* NEW 2 */ const TOPICS = ['What is the best advert you have ever seen?', 'What makes you join a new Discord server?', 'What is the best server you have ever joined and why?', 'What is one skill you want to learn this year?', 'What is your favourite game of all time?', 'Which Discord server feature could not you live without?'];
add(S('topic', 'Get a conversation starter'), (i) => i.reply(pub(`## Conversation starter\n${pick(TOPICS)}`)));
/* NEW 3 */ add(str(S('rate', 'Rate anything out of 10'), 'thing', 'What to rate', true, 100), (i) => { const t = i.options.getString('thing'); const n = [...t.toLowerCase()].reduce((a, c) => (a * 17 + c.charCodeAt(0)) % 11, 3); return i.reply(pub(`## Rating\nI give **${t}** a **${n}/10**`)); });
/* NEW 4 */ add(str(S('mock', 'sPoNgEcAsE your text'), 'text', 'Text', true, 300), (i) => i.reply(pub([...i.options.getString('text')].map((c, n) => (n % 2 ? c.toUpperCase() : c.toLowerCase())).join(''))));
/* NEW 5 */ add(str(S('countdown', 'Show a live countdown to a duration from now'), 'in', 'e.g. 3d, 5h30m', true, 20).addStringOption((o) => o.setName('label').setDescription('What is it for?').setMaxLength(80)), (i) => { const ms = parseDuration(i.options.getString('in')); if (!ms) return i.reply(quick('Use something like `3d` or `5h30m`.')); const t = Math.floor((Date.now() + ms) / 1000); return i.reply(pub(`## ${i.options.getString('label') || 'Countdown'}\nEnds <t:${t}:R> (<t:${t}:F>)`)); });

/* NEW 7 */ add(str(S('color', 'Preview a hex colour and see its RGB'), 'hex', 'e.g. #2f8de4', true, 7), (i) => {
  const h = i.options.getString('hex').replace('#', '').toLowerCase(); if (!/^[0-9a-f]{6}$/.test(h)) return i.reply(quick('Use a 6-digit hex like `#2f8de4`.'));
  const { gallery, makePanel, txt } = require('../ui'); const r = parseInt(h.slice(0, 2), 16), g = parseInt(h.slice(2, 4), 16), b = parseInt(h.slice(4), 16);
  return i.reply(makePanel((c) => { c.addTextDisplayComponents(txt(`## #${h.toUpperCase()}\n**RGB:** ${r}, ${g}, ${b}`)); c.addMediaGalleryComponents(gallery(`https://singlecolorimage.com/get/${h}/400x120`)); }, { banner: false, footer: false }));
});
/* NEW 10 */ add(S('randommember', 'Pick a random member of this server'), async (i) => { const m = i.guild.members.cache.filter((x) => !x.user.bot); return i.reply(pub(`Random pick: <@${m.random()?.id}>`)); });

/* passive systems: AFK notices + snipe */
function register(client) {
  client.on('messageCreate', (m) => {
    if (m.author.bot || !m.guild) return;
    const eco = E();
    if (eco.afk[m.author.id]) { delete eco.afk[m.author.id]; store.save(); m.reply({ content: 'Welcome back, I removed your AFK.', ...NOMENT }).catch(() => {}); }
    for (const [id] of m.mentions.users) if (eco.afk[id]) m.reply({ content: `**${m.mentions.users.get(id).displayName}** is AFK: ${eco.afk[id].reason} (<t:${Math.floor(eco.afk[id].at / 1000)}:R>)`, ...NOMENT }).catch(() => {});
  });
  client.on('messageDelete', (m) => {
    if (!m.guild || m.author?.bot || !m.content || store.data.tickets[m.channelId]) return;
    E().snipes[m.channelId] = { author: m.author?.username || 'Unknown', text: m.content, at: Date.now() };
  });
}

module.exports = { commands: cmds, register, names: new Set(cmds.map((c) => c.data.name)) };
