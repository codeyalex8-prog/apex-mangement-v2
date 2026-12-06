const { SlashCommandBuilder } = require('discord.js');
const store = require('../store');
const config = require('../config');
const ai = require('../ai');
const { t } = require('../emojis');
const { quick, makePanel, txt, sep } = require('../ui');
const { parseDuration, fmtDur, clip } = require('../util');

const NOMENT = { allowedMentions: { parse: [] } };
const pub = (text) => ({ ...quick(clip(text, 3800), false), ...NOMENT });

/* ------------------------------------------------ AI helper */
const cool = new Map();
async function runAI(i, system, user, title) {
  if (!ai.available().length) return i.reply(quick('AI is not configured - set `GEMINI_API_KEY` or `GROK_API_KEY`.'));
  if (Date.now() - (cool.get(i.user.id) || 0) < 8000) return i.reply(quick('Slow down a little - try again in a few seconds.'));
  cool.set(i.user.id, Date.now());
  await i.deferReply();
  const out = await ai.ask(system, user);
  if (!out) return i.editReply(quick(`The AI hit a problem (${ai.stats.lastError || 'unknown'}). Check your API key is valid and has quota.`, false));
  return i.editReply({ ...quick(`## ${title}\n${clip(out, 3600)}\n-# AI generated - double-check anything important`, false), ...NOMENT });
}
const str = (b, name, desc, req = true, max = 500) => b.addStringOption((o) => o.setName(name).setDescription(desc).setRequired(req).setMaxLength(max));
const SERVICES = [['Server Ad', 'server'], ['Partnership Post', 'partnership'], ['Recruitment Ad', 'recruitment'], ['Event Promo', 'event']];
const BRAND = `You are Apex, the friendly assistant of Apex Advertising, a Discord advertising server that helps communities grow. Be concise, upbeat and practical. Never promise guaranteed results, member counts, prices or timelines.`;

const cmds = [];
const add = (data, execute) => cmds.push({ data, execute });

/* ================================================== AI COMMANDS (8) */
add(str(new SlashCommandBuilder().setName('ask').setDescription('Ask Apex AI anything'), 'question', 'Your question'),
  (i) => runAI(i, BRAND + ' Answer in under 200 words.', i.options.getString('question'), `${t('bot', 'Apex AI')}`));

add(str(new SlashCommandBuilder().setName('adwrite').setDescription('Write a server advertisement from a rough idea (AI)'), 'idea', 'Describe your server / what you want to advertise', true, 800)
  .addStringOption((o) => o.setName('service').setDescription('Ad type').setRequired(true).addChoices(...SERVICES.map(([name, value]) => ({ name, value })))),
  (i) => runAI(i, BRAND + ' Write ONE ready-to-post Discord advertisement for the idea: a hook headline, 3-5 short bullet perks, and a call to action. Use plain Discord markdown, no invite link, under 200 words.', `Service: ${i.options.getString('service')}\nIdea: ${i.options.getString('idea')}`, `${t('megaphone', 'Your advertisement')}`));

add(str(new SlashCommandBuilder().setName('namegen').setDescription('Brand / community name ideas (AI)'), 'topic', 'What is it about?', true, 200),
  (i) => runAI(i, 'Give 10 creative, original brand or community names for the topic. Numbered list, each with a 4-word tagline. No intro text.', i.options.getString('topic'), `${t('star', 'Name ideas')}`));

add(str(new SlashCommandBuilder().setName('palette').setDescription('Get a colour palette for any theme (AI)'), 'theme', 'e.g. police roleplay, neon city, calm ocean', true, 150),
  (i) => runAI(i, 'Create a 5-colour palette for the theme. One per line formatted exactly as: `#HEX` - role (e.g. primary, accent). Finish with one sentence on why it works. No intro.', i.options.getString('theme'), `${t('graphics', 'Colour palette')}`));

add(str(new SlashCommandBuilder().setName('adidea').setDescription('Get fresh advertising ideas for your server (AI)')
  .addStringOption((o) => o.setName('service').setDescription('Ad type').setRequired(true).addChoices(...SERVICES.map(([name, value]) => ({ name, value })))), 'theme', 'Optional server theme / community type', false, 150),
  (i) => runAI(i, BRAND + ' Give 3 fresh, specific advertising ideas to grow a Discord server (title + 2 sentences each).', `Service: ${i.options.getString('service')}\nTheme: ${i.options.getString('theme') || 'any community'}`, `${t('rocket', 'Advertising ideas')}`));

add(str(new SlashCommandBuilder().setName('translate').setDescription('Translate text into any language (AI)'), 'text', 'Text to translate', true, 800)
  .addStringOption((o) => o.setName('language').setDescription('Target language').setRequired(true).setMaxLength(40)),
  (i) => runAI(i, 'Translate the text into the requested language. Reply with ONLY the translation.', `Language: ${i.options.getString('language')}\nText: ${i.options.getString('text')}`, `${t('globe', 'Translation')}`));

add(new SlashCommandBuilder().setName('compliment').setDescription('Send someone a wholesome AI hype message')
  .addUserOption((o) => o.setName('user').setDescription('Who?').setRequired(true)),
  (i) => runAI(i, 'Write a short, wholesome, funny hype message (max 3 sentences) praising the person. Do not invent facts about them.', `Name: ${i.options.getUser('user').displayName}`, `${t('party', `For ${i.options.getUser('user').displayName}`)}`));

add(new SlashCommandBuilder().setName('summarize').setDescription('AI summary of the recent messages in this channel')
  .addIntegerOption((o) => o.setName('messages').setDescription('How many (10-100, default 40)').setMinValue(10).setMaxValue(100)),
  async (i) => {
    if (store.data.tickets[i.channelId] || store.data.appeals[i.channelId]) return i.reply(quick('Tickets and appeals are private - I can\'t summarize them.'));
    const msgs = await i.channel.messages.fetch({ limit: i.options.getInteger('messages') || 40 });
    const text = [...msgs.values()].reverse().filter((m) => !m.author.bot && m.content).map((m) => `${m.author.displayName}: ${m.content}`).join('\n');
    if (!text) return i.reply(quick('Nothing to summarize here.'));
    return runAI(i, 'Summarize this Discord conversation in 4-6 short bullet points. Mention who said what only when useful.', clip(text, 12000), `${t('queue', 'Channel summary')}`);
  });

/* ================================================== FUN / UTILITY (14) */
add(new SlashCommandBuilder().setName('coinflip').setDescription('Flip a coin'),
  (i) => i.reply(pub(`${t('star', Math.random() < 0.5 ? '**Heads!**' : '**Tails!**')}`)));

add(new SlashCommandBuilder().setName('roll').setDescription('Roll dice')
  .addIntegerOption((o) => o.setName('sides').setDescription('Sides (default 6)').setMinValue(2).setMaxValue(1000))
  .addIntegerOption((o) => o.setName('count').setDescription('How many dice (default 1)').setMinValue(1).setMaxValue(20)),
  (i) => {
    const sides = i.options.getInteger('sides') || 6, n = i.options.getInteger('count') || 1;
    const rolls = Array.from({ length: n }, () => 1 + Math.floor(Math.random() * sides));
    return i.reply(pub(`${t('rocket', `Rolled ${n}d${sides}`)}: **${rolls.join(', ')}**${n > 1 ? ` (total **${rolls.reduce((a, b) => a + b, 0)}**)` : ''}`));
  });

const BALL = ['It is certain.', 'Without a doubt.', 'Yes, definitely.', 'Most likely.', 'Signs point to yes.', 'Ask again later.', 'Cannot predict now.', 'Don\'t count on it.', 'My sources say no.', 'Very doubtful.'];
add(str(new SlashCommandBuilder().setName('8ball').setDescription('Ask the magic 8-ball'), 'question', 'Your question', true, 200),
  (i) => i.reply(pub(`## ${t('star', '8-Ball')}\n**Q:** ${i.options.getString('question')}\n**A:** ${BALL[Math.floor(Math.random() * BALL.length)]}`)));

add(str(new SlashCommandBuilder().setName('poll').setDescription('Create a quick poll'), 'question', 'Question', true, 200)
  .addStringOption((o) => o.setName('options').setDescription('2-4 options separated by commas (blank = yes / no)').setMaxLength(300)),
  async (i) => {
    const opts = (i.options.getString('options') || 'Yes, No').split(',').map((x) => x.trim()).filter(Boolean).slice(0, 4);
    if (opts.length < 2) return i.reply(quick('Give at least 2 options, separated by commas.'));
    const em = ['1️⃣', '2️⃣', '3️⃣', '4️⃣'];
    await i.reply(pub(`## ${t('megaphone', 'Poll')}\n**${i.options.getString('question')}**\n\n${opts.map((o, n) => `${em[n]} ${o}`).join('\n')}\n-# Poll by ${i.user.username} - react to vote`));
    const m = await i.fetchReply();
    for (let n = 0; n < opts.length; n++) await m.react(em[n]).catch(() => {});
  });

add(str(new SlashCommandBuilder().setName('suggest').setDescription('Post a suggestion for the community to vote on'), 'idea', 'Your suggestion', true, 500),
  async (i) => {
    await i.reply(pub(`## ${t('rocket', 'New suggestion')}\n${i.options.getString('idea')}\n-# Suggested by ${i.user.username} - vote with the reactions`));
    const m = await i.fetchReply();
    await m.react('👍').catch(() => {}); await m.react('👎').catch(() => {});
  });

add(new SlashCommandBuilder().setName('serverinfo').setDescription('Info about this server'),
  async (i) => {
    const g = i.guild;
    return i.reply(pub(`## ${t('logo', g.name)}\n**Members:** ${g.memberCount}\n**Channels:** ${g.channels.cache.size} | **Roles:** ${g.roles.cache.size}\n**Boosts:** ${g.premiumSubscriptionCount || 0} (level ${g.premiumTier})\n**Created:** <t:${Math.floor(g.createdTimestamp / 1000)}:R>\n**Owner:** <@${g.ownerId}>\n**Orders in progress:** ${require('../panels').inProgress()}`));
  });

add(new SlashCommandBuilder().setName('userinfo').setDescription('Info about a member').addUserOption((o) => o.setName('user').setDescription('Member (default: you)')),
  async (i) => {
    const u = i.options.getUser('user') || i.user;
    const m = await i.guild.members.fetch(u.id).catch(() => null);
    const rbx = store.data.verified?.[u.id];
    return i.reply(pub(`## ${t('designer', u.displayName)}\n**ID:** ${u.id}\n**Account created:** <t:${Math.floor(u.createdTimestamp / 1000)}:R>\n**Joined:** ${m ? `<t:${Math.floor(m.joinedTimestamp / 1000)}:R>` : 'n/a'}\n**Top role:** ${m ? `<@&${m.roles.highest.id}>` : 'n/a'}${rbx ? `\n**Roblox:** ${rbx.robloxName}` : ''}`));
  });

add(new SlashCommandBuilder().setName('avatar').setDescription('Show a member\'s avatar').addUserOption((o) => o.setName('user').setDescription('Member (default: you)')),
  (i) => { const u = i.options.getUser('user') || i.user; return i.reply(pub(`## ${t('designer', `${u.displayName}'s avatar`)}\n[Open full size](${u.displayAvatarURL({ size: 1024 })})\n${u.displayAvatarURL({ size: 1024 })}`)); });

add(str(new SlashCommandBuilder().setName('remind').setDescription('Get a reminder later'), 'time', 'e.g. 30m, 2h, 1d', true, 20)
  .addStringOption((o) => o.setName('about').setDescription('What to remind you about').setRequired(true).setMaxLength(300)),
  (i) => {
    const ms = parseDuration(i.options.getString('time'));
    if (!ms || ms < 10000 || ms > 30 * 86400e3) return i.reply(quick('Use a time between 10s and 30d, like `30m`, `2h` or `1d`.'));
    store.data.reminders.push({ userId: i.user.id, channelId: i.channelId, at: Date.now() + ms, text: i.options.getString('about') });
    store.save();
    return i.reply(pub(`${t('calendar', `I'll remind you <t:${Math.floor((Date.now() + ms) / 1000)}:R>.`)}`));
  });

/* ---- games */
add(new SlashCommandBuilder().setName('rps').setDescription('Play rock paper scissors against the bot')
  .addStringOption((o) => o.setName('pick').setDescription('Your pick').setRequired(true).addChoices({ name: 'Rock', value: 'rock' }, { name: 'Paper', value: 'paper' }, { name: 'Scissors', value: 'scissors' })),
  (i) => {
    const pick = i.options.getString('pick');
    const bot = ['rock', 'paper', 'scissors'][Math.floor(Math.random() * 3)];
    const beats = { rock: 'scissors', paper: 'rock', scissors: 'paper' };
    const res = pick === bot ? 'Draw!' : beats[pick] === bot ? 'You win!' : 'I win!';
    return i.reply(pub(`## ${t('rocket', 'Rock Paper Scissors')}\nYou: **${pick}** | Me: **${bot}**\n${res}`));
  });

/* ---- reminder delivery (wired up in index.js) */
async function tickReminders(client) {
  const due = store.data.reminders.filter((r) => r.at <= Date.now());
  if (!due.length) return;
  store.data.reminders = store.data.reminders.filter((r) => r.at > Date.now());
  store.save();
  for (const r of due) {
    const body = { ...quick(`${t('calendar', `<@${r.userId}> reminder:`)} ${r.text}`, false), allowedMentions: { users: [r.userId] } };
    try { await (await client.channels.fetch(r.channelId)).send(body); }
    catch { try { await (await client.users.fetch(r.userId)).send(quick(`${t('calendar', 'Reminder:')} ${r.text}`, false)); } catch {} }
  }
}

module.exports = { commands: cmds, tickReminders, names: new Set(cmds.map((c) => c.data.name)) };
