// Apex Advertising extras 2: ad tips, staff notes, quick polls, server pulse.
const { SlashCommandBuilder, MessageFlags } = require('discord.js');
const store = require('../store');
const { quick, isStaff } = require('../ui');
const { clip } = require('../util');

const NOMENT = { allowedMentions: { parse: [] } };
const X = () => (store.data.extras2 ||= { notes: {} });
const cmds = [];
const add = (data, execute) => cmds.push({ data, execute });
const deny = (i) => i.reply({ ...quick('Staff only.'), flags: MessageFlags.Ephemeral });
const TIPS = [
  'Lead with the benefit: tell people what they get for joining, not just what your server is.',
  'Keep ads short - three or four lines beat a wall of text.',
  'Show activity: mention events, giveaways or active chat to build trust.',
  'Always include a clear call to action like "Join now" or "Apply today".',
  'Use a clean banner that is readable on mobile.',
  'Post at peak hours for your target audience.',
  'Be honest - misleading ads cost you members and reputation.',
  'Track what works: change one thing at a time and compare.',
];

/* 1 */ add(new SlashCommandBuilder().setName('adtip').setDescription('Get a random advertising tip'), (i) =>
  i.reply({ ...quick(`## Advertising tip\n${TIPS[Math.floor(Math.random() * TIPS.length)]}`, false), ...NOMENT }));

/* 2 */ add(new SlashCommandBuilder().setName('staffnote').setDescription('Private staff notes on a member (staff)')
  .addSubcommand((s) => s.setName('add').setDescription('Add a note').addUserOption((o) => o.setName('user').setDescription('Member').setRequired(true)).addStringOption((o) => o.setName('note').setDescription('Note').setRequired(true).setMaxLength(300)))
  .addSubcommand((s) => s.setName('view').setDescription('View notes').addUserOption((o) => o.setName('user').setDescription('Member').setRequired(true)))
  .addSubcommand((s) => s.setName('clear').setDescription('Clear notes').addUserOption((o) => o.setName('user').setDescription('Member').setRequired(true))), async (i) => {
  if (!isStaff(i.member)) return deny(i);
  const u = i.options.getUser('user'), sub = i.options.getSubcommand(), n = (X().notes[u.id] ||= []);
  if (sub === 'add') { n.push({ by: i.user.id, text: i.options.getString('note'), at: Date.now() }); if (n.length > 25) n.shift(); store.save(); return i.reply({ ...quick(`Note saved for **${u.username}**.`), flags: MessageFlags.Ephemeral });
  }
  if (sub === 'clear') { delete X().notes[u.id]; store.save(); return i.reply({ ...quick('Notes cleared.'), flags: MessageFlags.Ephemeral }); }
  return i.reply({ ...quick(n.length ? clip(`## Notes for ${u.username}\n` + n.map((x) => `- <t:${Math.floor(x.at / 1000)}:d> by <@${x.by}>: ${x.text}`).join('\n'), 3800) : 'No notes for this member.', false), flags: MessageFlags.Ephemeral, ...NOMENT });
});

/* 4 */ add(new SlashCommandBuilder().setName('quickpoll').setDescription('Create a quick reaction poll')
  .addStringOption((o) => o.setName('question').setDescription('Question').setRequired(true).setMaxLength(200))
  .addStringOption((o) => o.setName('options').setDescription('2-5 options separated by commas (blank = yes/no)').setMaxLength(300)), async (i) => {
  const opts = (i.options.getString('options') || '').split(',').map((x) => x.trim()).filter(Boolean).slice(0, 5);
  const list = opts.length >= 2 ? opts : ['Yes', 'No'], em = ['1️⃣', '2️⃣', '3️⃣', '4️⃣', '5️⃣'];
  const msg = await i.reply({ ...quick(`## ${i.options.getString('question')}\n${list.map((x, n) => `${em[n]} ${x}`).join('\n')}`, false), withResponse: true, ...NOMENT });
  const m = msg.resource?.message || await i.fetchReply().catch(() => null);
  if (m) for (let n = 0; n < list.length; n++) await m.react(em[n]).catch(() => {});
});

/* 5 */ add(new SlashCommandBuilder().setName('serverpulse').setDescription('Quick health snapshot of the server (staff)'), (i) => {
  if (!isStaff(i.member)) return deny(i);
  const g = i.guild, t = Object.values(store.data.tickets || {}), open = t.filter((x) => !x.closed).length;
  return i.reply({ ...quick(`## Server pulse\n**Members:** ${g.memberCount}\n**Channels:** ${g.channels.cache.size}\n**Roles:** ${g.roles.cache.size}\n**Boosts:** ${g.premiumSubscriptionCount || 0}\n**Open tickets:** ${open}\n**Bot ping:** ${i.client.ws.ping}ms`, false), flags: MessageFlags.Ephemeral });
});

/* 6 */ add(new SlashCommandBuilder().setName('mystats').setDescription('Your ticket stats'), (i) => {
  const mine = Object.values(store.data.tickets).filter((t) => t.userId === i.user.id);
  const open = mine.filter((t) => t.status === 'open').length;
  return i.reply({ ...quick(`## Your stats\n**Tickets:** ${mine.length}\n**Open:** ${open}\n**Closed:** ${mine.length - open}`, false), flags: MessageFlags.Ephemeral });
});
/* 7 */ add(new SlashCommandBuilder().setName('mytickets').setDescription('List your open tickets'), (i) => {
  const l = Object.entries(store.data.tickets || {}).filter(([, t]) => t.userId === i.user.id && t.status === 'open');
  return i.reply({ ...quick(l.length ? '## Your open tickets\n' + l.map(([id, t]) => `<#${id}> - ${t.service}`).join('\n') : 'You have no open tickets.', false), flags: MessageFlags.Ephemeral });
});

module.exports = { commands: cmds, names: new Set(cmds.map((c) => c.data.name)) };
