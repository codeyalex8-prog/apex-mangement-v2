/**
 * /ownerpanel - the control panel for the whole bot + server.
 * PUBLIC: everyone in the channel can see it (banner on top, footer on the bottom).
 * OWNER ONLY: only owners can click anything - everybody else gets a private "owners only" reply.
 * Stays alive after a bot restart (the handler is hooked on startup from index.js).
 */
const {
  SlashCommandBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle, StringSelectMenuBuilder, StringSelectMenuOptionBuilder,
  ModalBuilder, TextInputBuilder, TextInputStyle, MessageFlags, PermissionFlagsBits, Events, ChannelType,
} = require('discord.js');
const config = require('../config');
const store = require('../store');
const restore = require('../security/restore');
const mod = require('../moderation');
const prison = require('../prison');
const verification = require('../verification');
const panels = require('../panels');
const transcript = require('../transcript');
const ai = require('../ai');
const { log } = require('../logs');
const { t, obj, withEmoji } = require('../emojis');
const { txt, sep, makePanel } = require('../ui');
const os = require('os');
const fs = require('fs');
const { AttachmentBuilder } = require('discord.js');
const { isOwner, clip, fmtDur, parseDuration, who, canAct } = require('../util');
const { applyPresence } = require('./owner');

const EPH = MessageFlags.Ephemeral;

// keep the AI provider you picked in the panel after a restart
if (store.data.settings.aiPrimary) config.ai.primary = store.data.settings.aiPrimary;

/* ------------------------------------------------------------------ helpers */
const PAGES = [
  { key: 'home', label: 'Overview', desc: 'Everything at a glance', icon: 'badge' },
  { key: 'security', label: 'Security', desc: 'Anti-nuke, automod, lockdown, panic', icon: 'shield' },
  { key: 'ai', label: 'AI', desc: 'AI moderation, providers, test', icon: 'bot' },
  { key: 'staffmgmt', label: 'Staff Management', desc: 'Infractions and promotions overview', icon: 'badge' },
  { key: 'tickets', label: 'Tickets', desc: 'See and close open tickets', icon: 'ticket' },
  { key: 'mod', label: 'Moderation', desc: 'Warn, strike, jail, kick, ban', icon: 'mod' },
  { key: 'bot', label: 'Bot', desc: 'Status, activity, restart', icon: 'settings' },
  { key: 'panels', label: 'Panels & Messages', desc: 'Post panels, send messages', icon: 'megaphone' },
  { key: 'stats', label: 'Statistics', desc: 'Server, bot and host numbers', icon: 'globe' },
  { key: 'members', label: 'Members', desc: 'Lookup, roles, nicknames, DMs', icon: 'designer' },
  { key: 'channels', label: 'Channels', desc: 'Lock, slowmode, purge, create, delete', icon: 'menu' },
  { key: 'roles', label: 'Roles', desc: 'Create, delete, give, remove roles', icon: 'badge' },
  { key: 'logs', label: 'Activity Log', desc: 'Recent actions, bans, appeals', icon: 'log' },
  { key: 'giveaways', label: 'Giveaways', desc: 'See, end and reroll giveaways', icon: 'gift' },
  { key: 'announce', label: 'Announcements', desc: 'Announcements, polls, DMs', icon: 'megaphone' },
  { key: 'verify', label: 'Verification', desc: 'Roblox verification overview', icon: 'check' },
  { key: 'tools', label: 'Tools', desc: 'Backup, resync, maintenance', icon: 'rocket' },
  { key: 'danger', label: 'Danger Zone', desc: 'Mass actions (typed confirmation)', icon: 'alert' },
];

const button = (id, label, style = ButtonStyle.Secondary, icon) => {
  const b = new ButtonBuilder().setCustomId(id).setLabel(label).setStyle(style);
  return icon ? withEmoji(b, icon) : b;
};
const row = (...c) => new ActionRowBuilder().addComponents(...c);
const onOff = (v) => (v ? ButtonStyle.Success : ButtonStyle.Danger);
const word = (v) => (v ? 'On' : 'Off');

function opt(label, value, desc, icon, isDefault) {
  const o = new StringSelectMenuOptionBuilder().setLabel(String(label).slice(0, 100)).setValue(String(value));
  if (desc) o.setDescription(String(desc).slice(0, 100));
  const em = icon && obj(icon);
  if (em) o.setEmoji(em);
  if (isDefault) o.setDefault(true);
  return o;
}
const select = (id, placeholder, options) => row(new StringSelectMenuBuilder().setCustomId(id).setPlaceholder(placeholder).addOptions(...options));

const input = (id, label, { style = TextInputStyle.Short, required = true, max = 200, placeholder, value } = {}) => {
  const ti = new TextInputBuilder().setCustomId(id).setLabel(label).setStyle(style).setRequired(required).setMaxLength(max);
  if (placeholder) ti.setPlaceholder(placeholder);
  if (value) ti.setValue(String(value).slice(0, max));
  return new ActionRowBuilder().addComponents(ti);
};
const modal = (id, title, ...rows) => new ModalBuilder().setCustomId(id).setTitle(title).addComponents(...rows);
const idOf = (v) => String(v || '').replace(/\D/g, '');
const validId = (v) => /^\d{15,22}$/.test(v);

/* ------------------------------------------------------------------ pages */
const BUILD = {
  home(c, { client, guild }) {
    const s = store.data.settings;
    const d = store.data;
    const tickets = Object.values(d.tickets).filter((tk) => tk.status === 'open').length;
    const closedTickets = Object.values(d.tickets).filter((tk) => tk.status === 'closed').length;
    const appeals = Object.values(d.appeals).filter((a) => a.status === 'open').length;
    const giveaways = Object.values(d.giveaways).filter((g) => !g.ended).length;
    const infr = Object.values(d.infractions || {}).reduce((a, b) => a + b.length, 0), promos = Object.values(d.promotions || {}).reduce((a, b) => a + b.length, 0);
    const providers = ai.available();
    const bots = guild.members.cache.filter((m) => m.user.bot).size;
    const totalStrikes = Object.values(d.strikes).reduce((a, b) => a + b, 0);
    c.addTextDisplayComponents(txt(
      `${t('shield', `**Security** - ${config.securityLevels[s.level].name} | Anti-Nuke **${word(s.antinuke)}** | Automod **${word(s.automod)}** | AI **${word(s.ai)}** | Lockdown **${word(s.lockdown)}**`)}\n` +
      `${t('badge', `**Staff** - **${infr}** infractions logged | **${promos}** promotions logged`)}\n` +
      `${t('ticket', `**Tickets** - **${tickets}** open | **${closedTickets}** closed | **${Object.keys(d.jailed).length}** in prison | **${appeals}** open appeals`)}\n` +
      `${t('gift', `**Giveaways** - **${giveaways}** running`)}\n` +
      `${t('designer', `**People** - **${guild.memberCount}** members (**${guild.memberCount - bots}** humans, **${bots}** bots) | **${Object.keys(d.verified).length}** verified | **${totalStrikes}** strikes handed out`)}\n` +
      `${t('menu', `**Server** - **${guild.channels.cache.size}** channels | **${guild.roles.cache.size}** roles | **${guild.emojis.cache.size}** emojis | Boost level **${guild.premiumTier}** (**${guild.premiumSubscriptionCount || 0}** boosts)`)}\n` +
      `${t('bot', `**AI** - ${providers.length ? providers.join(' + ') : 'no API key set'} | primary **${config.ai.primary}** | last used **${ai.stats.lastProvider || 'none yet'}**`)}\n` +
      `${t('settings', `**Bot** - ping **${client.ws.ping}ms** | uptime **${fmtDur(client.uptime || 0)}** | **${client.commands.size}** commands | **${Math.round(process.memoryUsage().rss / 1048576)} MB** RAM | Node **${process.version}**`)}\n` +
      `-# Use the menu at the bottom to jump between ${PAGES.length} sections. Only owners can press buttons.`,
    ));
    c.addActionRowComponents(row(
      button('own:go:home', 'Refresh', ButtonStyle.Secondary, 'check'),
      button('own:go:stats', 'Statistics', ButtonStyle.Secondary, 'globe'),
      button('own:go:logs', 'Activity Log', ButtonStyle.Secondary, 'log'),
      button('own:sec:lockdown', s.lockdown ? 'Lift Lockdown' : 'Lockdown', s.lockdown ? ButtonStyle.Success : ButtonStyle.Primary, 'alert'),
      button('own:sec:panic', 'Panic Mode', ButtonStyle.Danger, 'alert'),
    ));
  },

  stats(c, { client, guild }) {
    const d = store.data;
    const ch = guild.channels.cache;
    const count = (type) => ch.filter((x) => x.type === type).size;
    const mem = process.memoryUsage();
    let fileSize = 0;
    try { fileSize = fs.statSync('./data.json').size; } catch { /* no file yet */ }
    const humans = guild.members.cache.filter((m) => !m.user.bot).size;
    const newest = [...guild.members.cache.values()].filter((m) => m.joinedTimestamp).sort((a, b) => b.joinedTimestamp - a.joinedTimestamp)[0];
    c.addTextDisplayComponents(txt(
      `${t('globe', '**Server**')}\n` +
      `Created <t:${Math.floor(guild.createdTimestamp / 1000)}:D> | Owner <@${guild.ownerId}>\n` +
      `**${guild.memberCount}** members (**${humans}** humans cached) | newest: ${newest ? `<@${newest.id}> <t:${Math.floor(newest.joinedTimestamp / 1000)}:R>` : 'unknown'}\n` +
      `**${count(ChannelType.GuildText)}** text | **${count(ChannelType.GuildVoice)}** voice | **${count(ChannelType.GuildCategory)}** categories | **${count(ChannelType.GuildAnnouncement)}** announcement | **${count(ChannelType.GuildForum)}** forums\n` +
      `**${guild.roles.cache.size}** roles | **${guild.emojis.cache.size}** emojis | **${guild.stickers.cache.size}** stickers | Boost tier **${guild.premiumTier}** (**${guild.premiumSubscriptionCount || 0}** boosts)\n` +
      `${t('bot', '**Bot**')}\n` +
      `WS ping **${client.ws.ping}ms** | uptime **${fmtDur(client.uptime || 0)}** | **${client.commands.size}** commands | **${client.guilds.cache.size}** server(s)\n` +
      `RAM **${Math.round(mem.rss / 1048576)} MB** (heap ${Math.round(mem.heapUsed / 1048576)}/${Math.round(mem.heapTotal / 1048576)} MB) | AI calls failed: gemini **${ai.stats.failures.gemini}**, grok **${ai.stats.failures.grok}**\n` +
      `${t('settings', '**Host**')}\n` +
      `${os.platform()} ${os.arch()} | **${os.cpus().length}** CPU core(s) | load ${os.loadavg().map((n) => n.toFixed(2)).join(' / ')} | system RAM **${Math.round((os.totalmem() - os.freemem()) / 1048576)}/${Math.round(os.totalmem() / 1048576)} MB**\n` +
      `${t('log', '**Database** (data.json)')}\n` +
      `File **${(fileSize / 1024).toFixed(1)} KB** | tickets **${Object.keys(d.tickets).length}** | history entries **${Object.values(d.history).reduce((a, b) => a + b.length, 0)}** | strikes records **${Object.keys(d.strikes).length}** | verified **${Object.keys(d.verified).length}** | claims **${Object.keys(d.claims).length}** | reminders **${d.reminders.length}** | giveaways **${Object.keys(d.giveaways).length}** | appeals **${Object.keys(d.appeals).length}** | deleted snapshots **${d.deleted.channels.length}ch/${d.deleted.roles.length}r**`,
    ));
    c.addActionRowComponents(row(
      button('own:go:stats', 'Refresh', ButtonStyle.Secondary, 'check'),
      button('own:go:tools', 'Tools', ButtonStyle.Secondary, 'rocket'),
      button('own:go:home', 'Back to Overview', ButtonStyle.Secondary, 'badge'),
    ));
  },

  members(c, { guild }) {
    const top = Object.entries(store.data.strikes).filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1]).slice(0, 6)
      .map(([id, n], k) => `**${k + 1}.** <@${id}> - **${n}** strike${n === 1 ? '' : 's'}`).join('\n');
    const recent = [...guild.members.cache.values()].filter((m) => m.joinedTimestamp).sort((a, b) => b.joinedTimestamp - a.joinedTimestamp).slice(0, 6)
      .map((m) => `<@${m.id}> <t:${Math.floor(m.joinedTimestamp / 1000)}:R>`).join('\n');
    const timedOut = guild.members.cache.filter((m) => m.communicationDisabledUntilTimestamp > Date.now()).map((m) => `<@${m.id}>`).slice(0, 8).join(' ');
    c.addTextDisplayComponents(txt(
      `${t('designer', '**Members**')} - **${guild.memberCount}** total | **${guild.members.cache.filter((m) => m.user.bot).size}** bots | **${Object.keys(store.data.jailed).length}** in prison\n` +
      `**Top strikes**\n${top || 'Nobody has strikes.'}\n` +
      `**Newest members**\n${recent || 'No data.'}\n` +
      `**Currently timed out:** ${timedOut || 'nobody'}\n` +
      '-# Every button asks for a User ID (or paste a mention). Roles can be a Role ID or the exact role name.',
    ));
    c.addActionRowComponents(row(
      button('own:n:mem.lookup', 'Full Profile', ButtonStyle.Primary, 'log'),
      button('own:n:mem.addrole', 'Give Role', ButtonStyle.Success, 'badge'),
      button('own:n:mem.removerole', 'Remove Role', ButtonStyle.Danger, 'badge'),
      button('own:n:mem.nick', 'Set Nickname', ButtonStyle.Secondary, 'steps'),
      button('own:n:mem.dm', 'Send DM', ButtonStyle.Secondary, 'megaphone'),
    ));
    c.addActionRowComponents(row(
      button('own:n:mem.untimeout', 'Remove Timeout', ButtonStyle.Success, 'calendar'),
      button('own:go:mod', 'Moderation Tools', ButtonStyle.Secondary, 'mod'),
      button('own:go:members', 'Refresh', ButtonStyle.Secondary, 'check'),
    ));
  },

  channels(c, { guild, channelId }) {
    const here = guild.channels.cache.get(channelId);
    c.addTextDisplayComponents(txt(
      `${t('menu', '**Channel tools**')}\n` +
      `**${guild.channels.cache.filter((x) => x.isTextBased() && !x.isThread()).size}** text-based | **${guild.channels.cache.filter((x) => x.isVoiceBased()).size}** voice | **${guild.channels.cache.filter((x) => x.type === ChannelType.GuildCategory).size}** categories | **${store.data.lockedChannels.length}** locked by lockdown\n` +
      `Every tool asks for a **Channel ID** - leave it blank to use the channel this panel is in${here ? ` (<#${here.id}>)` : ''}.\n` +
      '-# Lock = members cannot send. Slowmode is in seconds (0 turns it off). Purge deletes up to 100 messages newer than 14 days.',
    ));
    c.addActionRowComponents(row(
      button('own:n:chn.lock', 'Lock', ButtonStyle.Danger, 'alert'),
      button('own:n:chn.unlock', 'Unlock', ButtonStyle.Success, 'check'),
      button('own:n:chn.slow', 'Slowmode', ButtonStyle.Secondary, 'calendar'),
      button('own:n:chn.purge', 'Purge Messages', ButtonStyle.Primary, 'mod'),
      button('own:n:chn.rename', 'Rename', ButtonStyle.Secondary, 'steps'),
    ));
    c.addActionRowComponents(row(
      button('own:n:chn.topic', 'Set Topic', ButtonStyle.Secondary, 'megaphone'),
      button('own:n:chn.create', 'Create Channel', ButtonStyle.Success, 'rocket'),
      button('own:n:chn.delete', 'Delete Channel', ButtonStyle.Danger, 'alert'),
      button('own:n:chn.hide', 'Hide / Show', ButtonStyle.Secondary, 'menu'),
    ));
  },

  roles(c, { guild }) {
    const list = [...guild.roles.cache.values()].filter((r) => r.id !== guild.id).sort((a, b) => b.position - a.position).slice(0, 14)
      .map((r) => `<@&${r.id}> - **${r.members.size}** member${r.members.size === 1 ? '' : 's'}${r.managed ? ' (bot role)' : ''}`).join('\n');
    c.addTextDisplayComponents(txt(
      `${t('badge', `**Roles** - ${guild.roles.cache.size - 1} total`)}\n${list || 'No roles.'}\n` +
      `-# Showing the top 14 by position. My highest role is <@&${guild.members.me.roles.highest.id}> - I can only manage roles below it.`,
    ));
    c.addActionRowComponents(row(
      button('own:n:rol.create', 'Create Role', ButtonStyle.Success, 'rocket'),
      button('own:n:rol.edit', 'Edit Role', ButtonStyle.Primary, 'steps'),
      button('own:n:rol.delete', 'Delete Role', ButtonStyle.Danger, 'alert'),
    ));
    c.addActionRowComponents(row(
      button('own:n:mem.addrole', 'Give Role', ButtonStyle.Success, 'badge'),
      button('own:n:mem.removerole', 'Remove Role', ButtonStyle.Danger, 'badge'),
      button('own:n:rol.info', 'Role Info', ButtonStyle.Secondary, 'log'),
      button('own:go:roles', 'Refresh', ButtonStyle.Secondary, 'check'),
    ));
  },

  logs(c) {
    const d = store.data;
    const all = [];
    for (const [uid, list] of Object.entries(d.history)) for (const h of list) all.push({ uid, ...h });
    all.sort((a, b) => b.ts - a.ts);
    const recent = all.slice(0, 9).map((h) => `<t:${Math.floor(h.ts / 1000)}:R> **${h.type}** <@${h.uid}> - ${clip(h.reason || 'no reason', 55)} (${who(h.mod)})`).join('\n');
    const byType = {};
    for (const h of all) byType[h.type] = (byType[h.type] || 0) + 1;
    const types = Object.entries(byType).sort((a, b) => b[1] - a[1]).slice(0, 8).map(([k, n]) => `${k} **${n}**`).join(' | ');
    const bans = Object.entries(d.tempbans).map(([id, until]) => `<@${id}> until <t:${Math.floor(until / 1000)}:R>`).slice(0, 5).join(', ');
    const appeals = Object.entries(d.appeals).filter(([, a]) => a.status === 'open').slice(0, 5).map(([, a]) => `<@${a.userId}>`).join(' ');
    c.addTextDisplayComponents(txt(
      `${t('log', `**Activity log** - ${all.length} recorded actions`)}\n${recent || 'Nothing recorded yet.'}\n` +
      `**Breakdown:** ${types || 'none'}\n` +
      `**Temp bans:** ${bans || 'none'}\n` +
      `**Open appeals:** ${appeals || 'none'}\n` +
      `**In prison:** ${Object.keys(d.jailed).slice(0, 8).map((id) => `<@${id}>`).join(' ') || 'nobody'}`,
    ));
    c.addActionRowComponents(row(
      button('own:go:logs', 'Refresh', ButtonStyle.Secondary, 'check'),
      button('own:n:log.user', 'User History', ButtonStyle.Primary, 'log'),
      button('own:n:log.export', 'Export Log File', ButtonStyle.Secondary, 'steps'),
      button('own:go:mod', 'Moderation Tools', ButtonStyle.Secondary, 'mod'),
    ));
  },

  giveaways(c) {
    const list = Object.entries(store.data.giveaways);
    const active = list.filter(([, g]) => !g.ended);
    const ended = list.filter(([, g]) => g.ended).sort((a, b) => b[1].endsAt - a[1].endsAt);
    const line = ([id, g]) => `**${clip(g.prize, 40)}** - \`${id}\` - **${g.participants.length}** entr${g.participants.length === 1 ? 'y' : 'ies'} - ${g.ended ? `ended ${g.winnerIds?.length ? `(won by ${g.winnerIds.map((w) => `<@${w}>`).join(', ')})` : '(no winner)'}` : `ends <t:${Math.floor(g.endsAt / 1000)}:R>`}`;
    c.addTextDisplayComponents(txt(
      `${t('gift', `**Giveaways** - ${active.length} running, ${ended.length} finished`)}\n` +
      `${active.slice(0, 6).map(line).join('\n') || 'No running giveaways.'}\n` +
      `**Recently finished**\n${ended.slice(0, 5).map(line).join('\n') || 'None yet.'}\n` +
      '-# Start new giveaways with /giveaway start.',
    ));
    if (active.length) c.addActionRowComponents(select('own:gw:end', 'End a giveaway now', active.slice(0, 25).map(([id, g]) => opt(clip(g.prize, 90), id, `${g.participants.length} entries`, 'gift'))));
    if (ended.length) c.addActionRowComponents(select('own:gw:reroll', 'Reroll a finished giveaway', ended.slice(0, 25).map(([id, g]) => opt(clip(g.prize, 90), id, `${g.participants.length} entries`, 'party'))));
    c.addActionRowComponents(row(button('own:go:giveaways', 'Refresh', ButtonStyle.Secondary, 'check')));
  },

  announce(c) {
    c.addTextDisplayComponents(txt(
      `${t('megaphone', '**Announcements & messages**')}\n` +
      '**Announcement** - a branded post (banner + footer) with a title, text and optional ping.\n' +
      '**Poll** - question plus 2-9 options, bot adds the number reactions.\n' +
      '**Plain message** - sends text as the bot, to any channel.\n' +
      '**Send DM** - private message to any member from the bot.\n' +
      '**Edit / Delete** - change or remove a bot message by its message ID.\n' +
      '-# Channel ID blank = the channel this panel is in. Ping: none, everyone, here, or a Role ID.',
    ));
    c.addActionRowComponents(row(
      button('own:n:ann.post', 'Announcement', ButtonStyle.Primary, 'megaphone'),
      button('own:n:ann.poll', 'Poll', ButtonStyle.Success, 'steps'),
      button('own:pan:say', 'Plain Message', ButtonStyle.Secondary, 'megaphone'),
      button('own:n:mem.dm', 'Send DM', ButtonStyle.Secondary, 'wave'),
    ));
    c.addActionRowComponents(row(
      button('own:n:ann.edit', 'Edit Bot Message', ButtonStyle.Secondary, 'steps'),
      button('own:n:ann.delete', 'Delete Bot Message', ButtonStyle.Danger, 'alert'),
      button('own:go:panels', 'Post Panels', ButtonStyle.Secondary, 'menu'),
    ));
  },

  verify(c, { guild }) {
    const d = store.data;
    const v = d.verify || {};
    const all = Object.entries(d.verified);
    const week = all.filter(([, x]) => Date.now() - x.at < 7 * 86400e3).length;
    const day = all.filter(([, x]) => Date.now() - x.at < 86400e3).length;
    const waiting = v.unverifiedId ? guild.roles.cache.get(v.unverifiedId)?.members.size ?? 0 : 0;
    const recent = all.sort((a, b) => b[1].at - a[1].at).slice(0, 8)
      .map(([id, x]) => `<@${id}> = **${clip(x.robloxName, 24)}** <t:${Math.floor(x.at / 1000)}:R>`).join('\n');
    c.addTextDisplayComponents(txt(
      `${t('check', '**Verification**')} - ${v.verifiedId && v.unverifiedId ? 'set up' : '**not set up yet** (post the verification panel)'}\n` +
      `**${all.length}** verified | **${day}** today | **${week}** this week | **${waiting}** waiting to verify\n` +
      `**Verified role:** ${v.verifiedId ? `<@&${v.verifiedId}>` : 'none'} | **Unverified role:** ${v.unverifiedId ? `<@&${v.unverifiedId}>` : 'none'} | **Auto-kick:** ${config.verifyKickDays ? `${config.verifyKickDays} days` : 'off'}\n` +
      `**Latest verified**\n${recent || 'Nobody yet.'}`,
    ));
    c.addActionRowComponents(row(
      button('own:n:ver.lookup', 'Look Up Member', ButtonStyle.Primary, 'log'),
      button('own:n:ver.unverify', 'Force Unverify', ButtonStyle.Danger, 'alert'),
      button('own:ver:panel', 'Post Verify Panel Here', ButtonStyle.Secondary, 'designer'),
      button('own:go:verify', 'Refresh', ButtonStyle.Secondary, 'check'),
    ));
  },

  tools(c) {
    c.addTextDisplayComponents(txt(
      `${t('rocket', '**Owner tools**')}\n` +
      '**Backup Data** - private copy of data.json (only you get it).\n' +
      '**Save Now** - force-write the database to disk.\n' +
      '**Resync Emojis** - reload all emoji icons without a restart.\n' +
      '**Refetch Members** - rebuild the member cache.\n' +
      '**Re-register Commands** - push every slash command to Discord again.\n' +
      '**Export Strikes** - private text file of everyone with strikes.\n' +
      '**Reapply Presence** - re-send the bot status + activity.',
    ));
    c.addActionRowComponents(row(
      button('own:tl:backup', 'Backup Data', ButtonStyle.Primary, 'steps'),
      button('own:tl:save', 'Save Now', ButtonStyle.Success, 'check'),
      button('own:tl:emojis', 'Resync Emojis', ButtonStyle.Secondary, 'star'),
      button('own:tl:members', 'Refetch Members', ButtonStyle.Secondary, 'designer'),
      button('own:tl:commands', 'Re-register Commands', ButtonStyle.Secondary, 'rocket'),
    ));
    c.addActionRowComponents(row(
      button('own:tl:strikes', 'Export Strikes', ButtonStyle.Secondary, 'log'),
      button('own:tl:presence', 'Reapply Presence', ButtonStyle.Secondary, 'bot'),
      button('own:bot:panels', 'Refresh Panels', ButtonStyle.Secondary, 'check'),
      button('own:go:danger', 'Danger Zone', ButtonStyle.Danger, 'alert'),
    ));
  },

  danger(c) {
    const d = store.data;
    c.addTextDisplayComponents(txt(
      `${t('alert', '**Danger zone**')}\nMass actions. Each one asks you to **type a word** to confirm - nothing happens without it.\n` +
      `**Unjail Everyone** - frees all **${Object.keys(d.jailed).length}** prisoners and restores their roles.\n` +
      `**Reset All Strikes** - wipes strikes for **${Object.keys(d.strikes).length}** user(s).\n` +
      `**Close All Tickets** - closes + transcripts all **${Object.values(d.tickets).filter((tk) => tk.status === 'open').length}** open tickets.\n` +
      `**Clear Activity History** - deletes **${Object.values(d.history).reduce((a, b) => a + b.length, 0)}** recorded mod actions.\n` +
      `**Clear Restore Snapshots** - forgets deleted channel/role backups (**${d.deleted.channels.length}** / **${d.deleted.roles.length}**).`,
    ));
    c.addActionRowComponents(row(
      button('own:n:dz.unjailall', 'Unjail Everyone', ButtonStyle.Danger, 'prison'),
      button('own:n:dz.resetstrikes', 'Reset All Strikes', ButtonStyle.Danger, 'mod'),
      button('own:n:dz.closetickets', 'Close All Tickets', ButtonStyle.Danger, 'ticket'),
    ));
    c.addActionRowComponents(row(
      button('own:n:dz.clearhistory', 'Clear Activity History', ButtonStyle.Danger, 'log'),
      button('own:n:dz.clearsnap', 'Clear Restore Snapshots', ButtonStyle.Danger, 'shield'),
      button('own:go:tools', 'Back to Tools', ButtonStyle.Secondary, 'rocket'),
    ));
  },

  security(c) {
    const s = store.data.settings;
    c.addTextDisplayComponents(txt(
      `${t('shield', `**Security level:** ${config.securityLevels[s.level].name}`)}\n` +
      `**Anti-Nuke:** ${word(s.antinuke)} | **Automod:** ${word(s.automod)} | **AI moderation:** ${word(s.ai)} | **Lockdown:** ${word(s.lockdown)}\n` +
      `-# Anti-Nuke jails anyone who mass-deletes, mass-bans or raids. Higher levels trigger sooner. Panic = High Alert + lockdown.`,
    ));
    c.addActionRowComponents(row(
      button('own:sec:toggle:antinuke', `Anti-Nuke: ${word(s.antinuke)}`, onOff(s.antinuke), 'shield'),
      button('own:sec:toggle:automod', `Automod: ${word(s.automod)}`, onOff(s.automod), 'mod'),
      button('own:sec:toggle:ai', `AI Moderation: ${word(s.ai)}`, onOff(s.ai), 'bot'),
    ));
    c.addActionRowComponents(select('own:sec:level', 'Security level', Object.entries(config.securityLevels).map(([k, l]) =>
      opt(l.name, k, `Raid trigger: ${l.joinRaid} joins in ${l.window / 1000}s`, { low: 'check', medium: 'shield', high: 'alert' }[k], s.level === k))));
    c.addActionRowComponents(row(
      button('own:sec:lockdown', s.lockdown ? 'Lift Lockdown' : 'Lockdown Server', s.lockdown ? ButtonStyle.Success : ButtonStyle.Primary, 'alert'),
      button('own:sec:fixraid', 'Fix Raid (restore)', ButtonStyle.Secondary, 'check'),
      button('own:sec:panic', 'Panic Mode', ButtonStyle.Danger, 'alert'),
    ));
  },

  ai(c) {
    const s = store.data.settings;
    const providers = ai.available();
    c.addTextDisplayComponents(txt(
      `${t('bot', `**AI moderation:** ${word(s.ai)}`)}\n` +
      `**Configured:** ${providers.length ? providers.join(', ') : 'none - add GEMINI_API_KEY or GROK_API_KEY to .env'}\n` +
      `**Primary:** ${config.ai.primary} (the other is the automatic backup)\n` +
      `**Last used:** ${ai.stats.lastProvider || 'none yet'} | **Failures:** gemini ${ai.stats.failures.gemini}, grok ${ai.stats.failures.grok}\n` +
      `-# The AI also powers ticket triage and the AI commands. Turning AI moderation off only stops it scanning chat.`,
    ));
    c.addActionRowComponents(select('own:ai:primary', 'Primary AI provider', [
      opt('Gemini (primary)', 'gemini', 'Grok becomes the backup', 'star', config.ai.primary === 'gemini'),
      opt('Grok (primary)', 'grok', 'Gemini becomes the backup', 'rocket', config.ai.primary === 'grok'),
    ]));
    c.addActionRowComponents(row(
      button('own:ai:toggle', `AI Moderation: ${word(s.ai)}`, onOff(s.ai), 'bot'),
      button('own:ai:test', 'Test a Message', ButtonStyle.Secondary, 'check'),
    ));
  },

  staffmgmt(c) {
    const d = store.data;
    const recent = Object.entries(d.infractions || {}).flatMap(([uid, l]) => l.map((x) => ({ uid, ...x }))).sort((a, b) => b.at - a.at).slice(0, 6)
      .map((x) => `- <@${x.uid}> - **${x.label}** by <@${x.by}> <t:${Math.floor(x.at / 1000)}:R>${x.revoked ? ' (revoked)' : ''}`).join('\n') || 'None yet.';
    const promos = Object.entries(d.promotions || {}).flatMap(([uid, l]) => l.map((x) => ({ uid, ...x }))).sort((a, b) => b.at - a.at).slice(0, 6)
      .map((x) => `- <@${x.uid}> -> <@&${x.roleId}> by <@${x.by}> <t:${Math.floor(x.at / 1000)}:R>`).join('\n') || 'None yet.';
    c.addTextDisplayComponents(txt(`${t('badge', '**Staff Management**')}\n**Recent infractions**\n${clip(recent, 1200)}\n\n**Recent promotions**\n${clip(promos, 1200)}\n-# Use /infract, /promote, /demote, /staffhistory and /revokeinfraction. Roles come from your .env.`));
  },

  tickets(c, { guild }) {
    const open = Object.entries(store.data.tickets).filter(([, tk]) => tk.status === 'open');
    const lines = open.slice(0, 12).map(([id, tk]) =>
      `<#${id}> - ${tk.service || tk.slug || 'ticket'} - <@${tk.userId}> - ${tk.claimedBy ? `claimed by <@${tk.claimedBy}>` : 'unclaimed'}`);
    c.addTextDisplayComponents(txt(
      `${t('ticket', `**${open.length}** open ticket${open.length === 1 ? '' : 's'}`)}\n${lines.join('\n') || 'No open tickets.'}${open.length > 12 ? `\n-# +${open.length - 12} more` : ''}`,
    ));
    if (open.length) {
      c.addActionRowComponents(select('own:tk:close', 'Close a ticket (saves transcript)', open.slice(0, 25).map(([id, tk]) =>
        opt(guild.channels.cache.get(id)?.name || id, id, `${tk.service || tk.slug || 'ticket'} - ${guild.members.cache.get(tk.userId)?.user.tag || tk.userId}`, 'ticket'))));
    }
    c.addActionRowComponents(row(
      button('own:go:tickets', 'Refresh', ButtonStyle.Secondary, 'check'),
      button('own:tk:cleanup', 'Clean Up Deleted Tickets', ButtonStyle.Secondary, 'steps'),
    ));
  },

  mod(c) {
    const jailed = Object.keys(store.data.jailed);
    c.addTextDisplayComponents(txt(
      `${t('mod', '**Moderation tools**')}\nEvery button asks for a **User ID** (or paste a mention). Strikes follow the ladder: 3 timeout, 6 24h timeout, 9 kick, 12 temp ban, 15 ban.\n` +
      `**In prison (${jailed.length}):** ${jailed.slice(0, 8).map((id) => `<@${id}>`).join(' ') || 'nobody'}${jailed.length > 8 ? ` +${jailed.length - 8} more` : ''}`,
    ));
    c.addActionRowComponents(row(
      button('own:mod:warn', 'Warn', ButtonStyle.Secondary, 'megaphone'),
      button('own:mod:strike', 'Give Strikes', ButtonStyle.Primary, 'mod'),
      button('own:mod:unstrike', 'Remove Strikes', ButtonStyle.Secondary, 'check'),
      button('own:mod:history', 'Look Up User', ButtonStyle.Secondary, 'log'),
    ));
    c.addActionRowComponents(row(
      button('own:mod:timeout', 'Timeout', ButtonStyle.Secondary, 'calendar'),
      button('own:mod:kick', 'Kick', ButtonStyle.Danger, 'alert'),
      button('own:mod:ban', 'Ban', ButtonStyle.Danger, 'alert'),
      button('own:mod:unban', 'Unban', ButtonStyle.Success, 'check'),
    ));
    c.addActionRowComponents(row(
      button('own:mod:jail', 'Jail', ButtonStyle.Danger, 'prison'),
      button('own:mod:unjail', 'Unjail', ButtonStyle.Success, 'prison'),
    ));
  },

  bot(c, { client }) {
    const p = store.data.settings.presence;
    c.addTextDisplayComponents(txt(
      `${t('settings', '**Bot**')}\n**Status:** ${p.status} | **Activity:** ${p.activity ? `${p.type} ${p.activity}` : 'none'}\n` +
      `**Ping:** ${client.ws.ping}ms | **Uptime:** ${fmtDur(client.uptime || 0)} | **RAM:** ${Math.round(process.memoryUsage().rss / 1048576)} MB | **Node:** ${process.version}\n` +
      '-# Restart only brings the bot back if it runs under PM2 or a host that auto-restarts it.',
    ));
    c.addActionRowComponents(select('own:bot:status', 'Bot status', [
      opt('Online', 'online', null, 'check', p.status === 'online'),
      opt('Idle', 'idle', null, 'calendar', p.status === 'idle'),
      opt('Do Not Disturb', 'dnd', null, 'alert', p.status === 'dnd'),
      opt('Invisible', 'invisible', null, 'menu', p.status === 'invisible'),
    ]));
    c.addActionRowComponents(select('own:bot:type', 'Activity type', [
      opt('Playing', 'playing', null, 'rocket', p.type === 'playing'),
      opt('Watching', 'watching', null, 'globe', p.type === 'watching'),
      opt('Listening to', 'listening', null, 'megaphone', p.type === 'listening'),
      opt('Competing in', 'competing', null, 'star', p.type === 'competing'),
    ]));
    c.addActionRowComponents(row(
      button('own:bot:activity', 'Set Activity Text', ButtonStyle.Primary, 'steps'),
      button('own:bot:clear', 'Clear Activity', ButtonStyle.Secondary, 'check'),
      button('own:bot:panels', 'Refresh Panels', ButtonStyle.Secondary, 'check'),
      button('own:bot:restart', 'Restart Bot', ButtonStyle.Danger, 'alert'),
    ));
  },

  panels(c) {
    c.addTextDisplayComponents(txt(
      `${t('megaphone', '**Panels & messages**')}\nPick a panel and it is posted in **the channel you opened this panel in**. ` +
      '-# Security setup creates the Prisoner role + appeal channel (safe to run again).',
    ));
    c.addActionRowComponents(select('own:pan:post', 'Post a panel here', [
      opt('Support / Ticket Panel', 'support', 'Ticket dropdown + Get Assistance', 'support'),
      opt('Dashboard (Welcome)', 'welcome', 'Welcome panel + dashboard menu', 'wave'),
      opt('Staff Information', 'staffinfo', 'Staff info panel', 'badge'),
      opt('Prison Appeal', 'appeal', 'Reposts in the appeal channel', 'appeal'),
      opt('Verification', 'verify', 'Roblox verification panel', 'designer'),
    ]));
    c.addActionRowComponents(row(
      button('own:pan:say', 'Send a Message', ButtonStyle.Primary, 'megaphone'),
      button('own:pan:security', 'Run Security Setup', ButtonStyle.Secondary, 'shield'),
    ));
  },

};

function render(page, i, notice = '', ephemeral = false) {
  const meta = PAGES.find((p) => p.key === page) || PAGES[0];
  const p = makePanel((c) => {
    const note = notice ? `\n${clip(notice, 700).split('\n').map((l) => `> ${l}`).join('\n')}` : '';
    c.addTextDisplayComponents(txt(`## ${t('owner', 'Owner Panel')} - ${meta.label}\n-# ${config.brand.name} - everyone can view | only owners can use | updated <t:${Math.floor(Date.now() / 1000)}:R>${note}`));
    c.addSeparatorComponents(sep());
    BUILD[meta.key](c, { client: i.client, guild: i.guild, channelId: i.channelId });
    c.addSeparatorComponents(sep());
    c.addActionRowComponents(select('own:nav', 'Open a section', PAGES.map((x) => opt(x.label, x.key, x.desc, x.icon, x.key === meta.key))));
  }, { footer: true, ephemeral });
  p.allowedMentions = { parse: [] };
  return p;
}
const finish = (i, page, notice) => {
  const p = render(page, i, notice);
  p.attachments = []; // the banner/footer are re-attached each time, so drop the old copies
  return i.editReply(p);
};
/** send something only the owner can see (data exports, user lookups) */
const priv = (i, content, files) => i.followUp({ content: clip(content, 1900), files, flags: EPH, allowedMentions: { parse: [] } }).catch(() => {});

/* ------------------------------------------------------------------ actions */
async function panic(client, guild, by) {
  const s = store.data.settings;
  s.level = 'high'; s.antinuke = true; s.automod = true;
  store.save();
  let n = 0;
  if (!s.lockdown) n = await restore.setLockdown(guild, true);
  await log(client, 'alerts', 'PANIC MODE ACTIVATED', `Triggered by <@${by}> from the Owner Panel.\n**High Alert** on, **${n}** channels locked.`, { icon: 'alert', ping: true });
  return n;
}

async function closeTicket(client, channelId, reason, by) {
  const tk = store.data.tickets[channelId];
  if (!tk || tk.status !== 'open') return 'That ticket is not open anymore.';
  tk.status = 'closed'; store.save();
  const ch = await client.channels.fetch(channelId).catch(() => null);
  if (ch) await transcript.send(client, { channel: ch, kind: 'ticket', slug: tk.slug || 'ticket', number: tk.number || 0, type: tk.slug || tk.service, userId: tk.userId, closedBy: by, reason });
  tk.closedAt = Date.now(); store.save();
  await log(client, 'tickets', 'Ticket closed', `${tk.service || tk.slug} #${transcript.pad(tk.number || 0)} (<@${tk.userId}>) closed by <@${by}> (Owner Panel)\n**Reason:** ${clip(reason, 300)}`, { icon: 'shield' });
  if (ch) setTimeout(() => ch.delete().catch(() => {}), 3000);
  return `Ticket closed${ch ? ' - transcript saved, channel deleting' : ' (channel was already gone)'}.`;
}

const MOD_ACTIONS = {
  warn: { title: 'Warn a user', reason: true },
  strike: { title: 'Give strikes', extra: 'amount', reason: true },
  unstrike: { title: 'Remove strikes', extra: 'amount', reason: true },
  history: { title: 'Look up a user', reason: false },
  timeout: { title: 'Timeout a user', extra: 'duration', reason: true },
  kick: { title: 'Kick a user', reason: true },
  ban: { title: 'Ban a user', reason: true },
  unban: { title: 'Unban a user', reason: 'optional' },
  jail: { title: 'Jail a user', reason: true },
  unjail: { title: 'Unjail a user', reason: 'optional' },
};

function modModal(action) {
  const m = MOD_ACTIONS[action];
  const rows = [input('user', 'User ID (or @mention)', { max: 40 })];
  if (m.extra === 'amount') rows.push(input('amount', 'How many strikes', { max: 3, placeholder: '1', required: false }));
  if (m.extra === 'duration') rows.push(input('duration', 'Duration (e.g. 30m, 2h, 1d)', { max: 20, placeholder: '1h' }));
  if (m.reason) rows.push(input('reason', 'Reason', { style: TextInputStyle.Paragraph, max: 300, required: m.reason === true }));
  return modal(`own:m:mod:${action}`, m.title, ...rows);
}

async function runMod(i, action) {
  const { client, guild } = i;
  const f = (k) => { try { return i.fields.getTextInputValue(k).trim(); } catch { return ''; } };
  const uid = idOf(f('user'));
  if (!validId(uid)) return 'That is not a valid user ID.';
  const reason = f('reason') || 'No reason given';
  const by = i.user.id;
  const byLine = `<@${by}> (Owner Panel)`;

  if (action === 'history') {
    const hist = (store.data.history[uid] || []).slice(-6).reverse()
      .map((h) => `- <t:${Math.floor(h.ts / 1000)}:d> **${h.type}** - ${clip(h.reason || '', 70)} (${who(h.mod)})`).join('\n');
    await priv(i, `**<@${uid}>** - strikes: **${mod.strikesOf(uid)}**${store.data.jailed[uid] ? ' - **IN PRISON**' : ''}\n${hist || 'No history.'}`);
    return `History of <@${uid}> sent to you privately.`;
  }
  if (action === 'unban') {
    await guild.members.unban(uid, clip(reason, 200)).catch((e) => { throw new Error(`Could not unban: ${e.message}`); });
    delete store.data.tempbans[uid]; store.save();
    mod.record(uid, { type: 'unban', reason, mod: by });
    await mod.logMod(client, 'User unbanned', `**User:** <@${uid}>\n**By:** ${byLine}\n**Reason:** ${clip(reason, 400)}`);
    return `Unbanned <@${uid}>.`;
  }
  if (action === 'unjail') {
    const r = await prison.unjail(guild, uid, by);
    return r.ok ? `Released <@${uid}> - ${r.restored} roles restored.` : r.error;
  }
  if (action === 'jail') {
    if (isOwner(uid, guild)) return 'You cannot jail an owner.';
    const r = await prison.jail(guild, uid, { reason, by });
    return r.ok ? `Jailed <@${uid}>${r.stripped ? '' : ' (could not strip roles - move my role higher)'}.` : r.error;
  }
  if (action === 'ban') {
    if (isOwner(uid, guild) || uid === client.user.id) return 'You cannot ban that user.';
    const member = await guild.members.fetch(uid).catch(() => null);
    if (member && !canAct(i.member, member)) return 'You cannot act on that user.';
    const user = member?.user || await client.users.fetch(uid).catch(() => null);
    if (!user) return 'I could not find that user.';
    await mod.dm(user, `You were banned from **${guild.name}**.\nReason: ${clip(reason, 400)}`);
    await guild.members.ban(uid, { reason: clip(reason, 200) });
    mod.record(uid, { type: 'ban', reason, mod: by });
    await mod.logMod(client, 'User banned', `**User:** <@${uid}>\n**By:** ${byLine}\n**Reason:** ${clip(reason, 500)}`);
    return `Banned <@${uid}>.`;
  }

  const member = await guild.members.fetch(uid).catch(() => null);
  const user = member?.user || await client.users.fetch(uid).catch(() => null);
  if (!user) return 'I could not find that user.';

  if (action === 'warn') { await mod.warn(guild, user, reason, by); return `Warned <@${uid}>.`; }
  if (action === 'strike') {
    const amount = Math.min(15, Math.max(1, parseInt(f('amount'), 10) || 1));
    if (isOwner(uid, guild)) return 'You cannot strike an owner.';
    const r = await mod.addStrike(guild, user, amount, reason, by);
    return `<@${uid}> now has **${r.after}** strikes${r.actionText ? ` - ${r.actionText}` : ''}.`;
  }
  if (action === 'unstrike') {
    const amount = Math.min(15, Math.max(1, parseInt(f('amount'), 10) || 1));
    const after = await mod.removeStrike(guild, user, amount, reason, by);
    return `<@${uid}> now has **${after}** strikes.`;
  }
  if (action === 'timeout' || action === 'kick') {
    if (!member) return 'That user is not in the server.';
    if (!canAct(i.member, member)) return 'You cannot act on that user.';
    if (action === 'kick') {
      if (!member.kickable) return 'I cannot kick them (my role is not high enough).';
      await mod.dm(user, `You were kicked from **${guild.name}**.\nReason: ${clip(reason, 400)}`);
      await member.kick(clip(reason, 200));
      mod.record(uid, { type: 'kick', reason, mod: by });
      await mod.logMod(client, 'User kicked', `**User:** <@${uid}>\n**By:** ${byLine}\n**Reason:** ${clip(reason, 500)}`);
      return `Kicked <@${uid}>.`;
    }
    const ms = parseDuration(f('duration'));
    if (!ms || ms > 28 * 86400e3) return 'Invalid duration. Use something like 30m, 2h or 1d (max 28d).';
    if (!member.moderatable) return 'I cannot time them out (my role is not high enough).';
    await member.timeout(ms, clip(reason, 200));
    mod.record(uid, { type: 'timeout', reason, mod: by });
    await mod.logMod(client, 'User timed out', `**User:** <@${uid}> for **${fmtDur(ms)}**\n**By:** ${byLine}\n**Reason:** ${clip(reason, 500)}`);
    return `Timed out <@${uid}> for ${fmtDur(ms)}.`;
  }
  return 'Unknown action.';
}

/* ------------------------------------------------------------------ extra sections: modals + handlers */
const P = TextInputStyle.Paragraph;
const USER = () => input('user', 'User ID (or @mention)', { max: 40 });
const CHAN = () => input('channel', 'Channel ID (blank = this channel)', { required: false, max: 25 });
const ROLE = () => input('role', 'Role ID or exact role name', { max: 100 });
const CONFIRM = (word) => input('confirm', `Type ${word} to confirm`, { max: 15 });

const MODALS = {
  'mem.lookup': () => modal('own:m:n:mem.lookup', 'Full member profile', USER()),
  'mem.addrole': () => modal('own:m:n:mem.addrole', 'Give a role', USER(), ROLE()),
  'mem.removerole': () => modal('own:m:n:mem.removerole', 'Remove a role', USER(), ROLE()),
  'mem.nick': () => modal('own:m:n:mem.nick', 'Set a nickname', USER(), input('nick', 'New nickname (blank = reset)', { required: false, max: 32 })),
  'mem.dm': () => modal('own:m:n:mem.dm', 'Send a DM', USER(), input('text', 'Message', { style: P, max: 1800 })),
  'mem.untimeout': () => modal('own:m:n:mem.untimeout', 'Remove a timeout', USER()),
  'chn.lock': () => modal('own:m:n:chn.lock', 'Lock a channel', CHAN()),
  'chn.unlock': () => modal('own:m:n:chn.unlock', 'Unlock a channel', CHAN()),
  'chn.hide': () => modal('own:m:n:chn.hide', 'Hide or show a channel', CHAN(), input('mode', 'Type HIDE or SHOW', { max: 5, placeholder: 'HIDE' })),
  'chn.slow': () => modal('own:m:n:chn.slow', 'Set slowmode', CHAN(), input('seconds', 'Seconds (0 = off, max 21600)', { max: 5, placeholder: '10' })),
  'chn.purge': () => modal('own:m:n:chn.purge', 'Purge messages', CHAN(), input('amount', 'How many messages (1-100)', { max: 3, placeholder: '25' })),
  'chn.rename': () => modal('own:m:n:chn.rename', 'Rename a channel', CHAN(), input('name', 'New name', { max: 100 })),
  'chn.topic': () => modal('own:m:n:chn.topic', 'Set a channel topic', CHAN(), input('topic', 'Topic (blank = clear)', { required: false, max: 500, style: P })),
  'chn.create': () => modal('own:m:n:chn.create', 'Create a channel',
    input('name', 'Channel name', { max: 100 }),
    input('type', 'Type: text, voice or category', { required: false, max: 10, placeholder: 'text' }),
    input('parent', 'Category ID (optional)', { required: false, max: 25 })),
  'chn.delete': () => modal('own:m:n:chn.delete', 'Delete a channel', input('channel', 'Channel ID to delete', { max: 25 }), CONFIRM('DELETE')),
  'rol.create': () => modal('own:m:n:rol.create', 'Create a role',
    input('name', 'Role name', { max: 100 }),
    input('color', 'Colour hex (e.g. #5865F2)', { required: false, max: 7 }),
    input('hoist', 'Show separately? yes / no', { required: false, max: 3, placeholder: 'no' }),
    input('mention', 'Mentionable? yes / no', { required: false, max: 3, placeholder: 'no' })),
  'rol.edit': () => modal('own:m:n:rol.edit', 'Edit a role', ROLE(),
    input('name', 'New name (blank = keep)', { required: false, max: 100 }),
    input('color', 'New colour hex (blank = keep)', { required: false, max: 7 })),
  'rol.delete': () => modal('own:m:n:rol.delete', 'Delete a role', ROLE(), CONFIRM('DELETE')),
  'rol.info': () => modal('own:m:n:rol.info', 'Role info', ROLE()),
  'log.user': () => modal('own:m:n:log.user', 'User history', USER()),
  'ann.post': () => modal('own:m:n:ann.post', 'Post an announcement', CHAN(),
    input('title', 'Title', { max: 100 }),
    input('body', 'Text', { style: P, max: 1800 }),
    input('ping', 'Ping: none / everyone / here / Role ID', { required: false, max: 25, placeholder: 'none' })),
  'ann.poll': () => modal('own:m:n:ann.poll', 'Create a poll', CHAN(),
    input('question', 'Question', { max: 200 }),
    input('options', 'Options - one per line (2 to 9)', { style: P, max: 600 })),
  'ann.edit': () => modal('own:m:n:ann.edit', 'Edit a bot message', CHAN(),
    input('message', 'Message ID', { max: 25 }),
    input('text', 'New text', { style: P, max: 1800 })),
  'ann.delete': () => modal('own:m:n:ann.delete', 'Delete a bot message', CHAN(), input('message', 'Message ID', { max: 25 })),
  'ver.lookup': () => modal('own:m:n:ver.lookup', 'Verification lookup', USER()),
  'ver.unverify': () => modal('own:m:n:ver.unverify', 'Force unverify', USER(), input('reason', 'Reason', { max: 200, required: false })),
  'dz.unjailall': () => modal('own:m:n:dz.unjailall', 'Unjail everyone', CONFIRM('UNJAIL')),
  'dz.resetstrikes': () => modal('own:m:n:dz.resetstrikes', 'Reset all strikes', CONFIRM('RESET')),
  'dz.closetickets': () => modal('own:m:n:dz.closetickets', 'Close all tickets', CONFIRM('CLOSE')),
  'dz.clearhistory': () => modal('own:m:n:dz.clearhistory', 'Clear activity history', CONFIRM('CLEAR')),
  'dz.clearsnap': () => modal('own:m:n:dz.clearsnap', 'Clear restore snapshots', CONFIRM('CLEAR')),
};

const hexColor = (v) => (/^#?[0-9a-f]{6}$/i.test(v || '') ? parseInt(v.replace('#', ''), 16) : null);
const yes = (v) => /^(y|yes|true|1|on)/i.test(v || '');
const fmtDate = (ms) => `<t:${Math.floor(ms / 1000)}:f> (<t:${Math.floor(ms / 1000)}:R>)`;

function findRole(guild, v) {
  const id = idOf(v);
  if (validId(id) && guild.roles.cache.has(id)) return guild.roles.cache.get(id);
  const name = String(v || '').trim().toLowerCase().replace(/^@/, '');
  return guild.roles.cache.find((r) => r.name.toLowerCase() === name);
}
function roleCheck(guild, role) {
  if (!role) return 'I could not find that role.';
  if (role.id === guild.id) return 'You cannot manage @everyone like that.';
  if (role.managed) return 'That role is managed by an integration.';
  if (role.position >= guild.members.me.roles.highest.position) return 'That role is above my highest role - move my role higher first.';
  return null;
}
async function findChannel(i, f, key = 'channel') {
  const id = idOf(f(key)) || i.channelId;
  const ch = await i.client.channels.fetch(id).catch(() => null);
  if (!ch || ch.guildId !== i.guild.id) throw new Error('I could not find that channel in this server.');
  return ch;
}
async function findMember(i, f) {
  const uid = idOf(f('user'));
  if (!validId(uid)) throw new Error('That is not a valid user ID.');
  const member = await i.guild.members.fetch(uid).catch(() => null);
  return { uid, member };
}

const NEW = {
  /* ---- members ---- */
  async 'mem.lookup'(i, f) {
    const { uid, member } = await findMember(i, f);
    const user = member?.user || await i.client.users.fetch(uid).catch(() => null);
    if (!user) return { page: 'members', notice: 'I could not find that user.' };
    const rec = store.data.verified[uid];
    const hist = (store.data.history[uid] || []).slice(-4).reverse().map((h) => `- <t:${Math.floor(h.ts / 1000)}:d> **${h.type}** - ${clip(h.reason || '', 60)}`).join('\n');
    const roles = member ? member.roles.cache.filter((r) => r.id !== i.guild.id).sort((a, b) => b.position - a.position).map((r) => `<@&${r.id}>`).slice(0, 15).join(' ') : '';
    await priv(i,
      `## ${user.tag}${user.bot ? ' (bot)' : ''}\n**ID:** \`${uid}\` | <@${uid}>\n**Account created:** ${fmtDate(user.createdTimestamp)}\n` +
      `${member ? `**Joined server:** ${fmtDate(member.joinedTimestamp)}\n**Nickname:** ${member.nickname || 'none'}\n**Roles:** ${roles || 'none'}\n` +
        `**Timed out:** ${member.communicationDisabledUntilTimestamp > Date.now() ? `until <t:${Math.floor(member.communicationDisabledUntilTimestamp / 1000)}:R>` : 'no'}\n` : '**Not in the server**\n'}` +
      `**Strikes:** ${mod.strikesOf(uid)} | **In prison:** ${store.data.jailed[uid] ? 'yes' : 'no'}\n` +
      `**Roblox:** ${rec ? `${rec.robloxName} (verified <t:${Math.floor(rec.at / 1000)}:R>)` : 'not verified through the bot'}\n` +
      `**Recent history**\n${hist || 'None.'}`);
    return { page: 'members', notice: `Profile of <@${uid}> sent to you privately.` };
  },
  async 'mem.addrole'(i, f) {
    const { uid, member } = await findMember(i, f);
    if (!member) return { page: 'members', notice: 'That user is not in the server.' };
    const role = findRole(i.guild, f('role'));
    const bad = roleCheck(i.guild, role);
    if (bad) return { page: 'members', notice: bad };
    await member.roles.add(role, `Owner Panel - ${i.user.tag}`);
    await log(i.client, 'mod', 'Role given', `**Role:** <@&${role.id}>\n**User:** <@${uid}>\n**By:** <@${i.user.id}> (Owner Panel)`, { icon: 'badge' });
    return { page: 'members', notice: `Gave **${role.name}** to <@${uid}>.` };
  },
  async 'mem.removerole'(i, f) {
    const { uid, member } = await findMember(i, f);
    if (!member) return { page: 'members', notice: 'That user is not in the server.' };
    const role = findRole(i.guild, f('role'));
    const bad = roleCheck(i.guild, role);
    if (bad) return { page: 'members', notice: bad };
    await member.roles.remove(role, `Owner Panel - ${i.user.tag}`);
    await log(i.client, 'mod', 'Role removed', `**Role:** <@&${role.id}>\n**User:** <@${uid}>\n**By:** <@${i.user.id}> (Owner Panel)`, { icon: 'badge' });
    return { page: 'members', notice: `Removed **${role.name}** from <@${uid}>.` };
  },
  async 'mem.nick'(i, f) {
    const { uid, member } = await findMember(i, f);
    if (!member) return { page: 'members', notice: 'That user is not in the server.' };
    if (!member.manageable) return { page: 'members', notice: 'I cannot change that member (my role is not high enough).' };
    await member.setNickname(f('nick') || null, `Owner Panel - ${i.user.tag}`);
    return { page: 'members', notice: f('nick') ? `Nickname of <@${uid}> set to **${clip(f('nick'), 40)}**.` : `Nickname of <@${uid}> reset.` };
  },
  async 'mem.dm'(i, f) {
    const { uid, member } = await findMember(i, f);
    const user = member?.user || await i.client.users.fetch(uid).catch(() => null);
    if (!user) return { page: 'members', notice: 'I could not find that user.' };
    try {
      await user.send(makePanel((c) => c.addTextDisplayComponents(txt(`## ${t('megaphone', `Message from ${config.brand.name}`)}\n${f('text')}`)), { banner: false, footer: true }));
    } catch { return { page: 'members', notice: 'Could not DM them - their DMs are closed.' }; }
    return { page: 'members', notice: `DM sent to <@${uid}>.` };
  },
  async 'mem.untimeout'(i, f) {
    const { uid, member } = await findMember(i, f);
    if (!member) return { page: 'members', notice: 'That user is not in the server.' };
    if (!member.moderatable) return { page: 'members', notice: 'I cannot change that member (my role is not high enough).' };
    await member.timeout(null, `Owner Panel - ${i.user.tag}`);
    mod.record(uid, { type: 'untimeout', reason: 'Timeout removed', mod: i.user.id });
    return { page: 'members', notice: `Timeout removed from <@${uid}>.` };
  },

  /* ---- channels ---- */
  async 'chn.lock'(i, f) {
    const ch = await findChannel(i, f);
    await ch.permissionOverwrites.edit(i.guild.id, { SendMessages: false }, { reason: `Owner Panel - ${i.user.tag}` });
    await log(i.client, 'alerts', 'Channel locked', `<#${ch.id}> locked by <@${i.user.id}> (Owner Panel)`, { icon: 'alert' });
    return { page: 'channels', notice: `Locked <#${ch.id}>.` };
  },
  async 'chn.unlock'(i, f) {
    const ch = await findChannel(i, f);
    await ch.permissionOverwrites.edit(i.guild.id, { SendMessages: null }, { reason: `Owner Panel - ${i.user.tag}` });
    await log(i.client, 'alerts', 'Channel unlocked', `<#${ch.id}> unlocked by <@${i.user.id}> (Owner Panel)`, { icon: 'check' });
    return { page: 'channels', notice: `Unlocked <#${ch.id}>.` };
  },
  async 'chn.hide'(i, f) {
    const ch = await findChannel(i, f);
    const hide = f('mode').toUpperCase() !== 'SHOW';
    await ch.permissionOverwrites.edit(i.guild.id, { ViewChannel: hide ? false : null }, { reason: `Owner Panel - ${i.user.tag}` });
    return { page: 'channels', notice: `<#${ch.id}> is now ${hide ? 'hidden from' : 'visible to'} @everyone.` };
  },
  async 'chn.slow'(i, f) {
    const ch = await findChannel(i, f);
    if (!ch.setRateLimitPerUser) return { page: 'channels', notice: 'That channel type has no slowmode.' };
    const sec = Math.min(21600, Math.max(0, parseInt(f('seconds'), 10) || 0));
    await ch.setRateLimitPerUser(sec, `Owner Panel - ${i.user.tag}`);
    return { page: 'channels', notice: sec ? `Slowmode in <#${ch.id}> set to **${sec}s**.` : `Slowmode in <#${ch.id}> turned off.` };
  },
  async 'chn.purge'(i, f) {
    const ch = await findChannel(i, f);
    if (!ch.bulkDelete) return { page: 'channels', notice: 'I cannot purge that channel type.' };
    const n = Math.min(100, Math.max(1, parseInt(f('amount'), 10) || 1));
    const done = await ch.bulkDelete(n, true);
    await log(i.client, 'mod', 'Messages purged', `**${done.size}** message(s) deleted in <#${ch.id}> by <@${i.user.id}> (Owner Panel)`, { icon: 'mod' });
    return { page: 'channels', notice: `Deleted **${done.size}** message(s) in <#${ch.id}>.` };
  },
  async 'chn.rename'(i, f) {
    const ch = await findChannel(i, f);
    const old = ch.name;
    await ch.setName(f('name'), `Owner Panel - ${i.user.tag}`);
    return { page: 'channels', notice: `Renamed **#${old}** to <#${ch.id}>.` };
  },
  async 'chn.topic'(i, f) {
    const ch = await findChannel(i, f);
    if (!ch.setTopic) return { page: 'channels', notice: 'That channel type has no topic.' };
    await ch.setTopic(f('topic') || null, `Owner Panel - ${i.user.tag}`);
    return { page: 'channels', notice: `Topic of <#${ch.id}> ${f('topic') ? 'updated' : 'cleared'}.` };
  },
  async 'chn.create'(i, f) {
    const kind = (f('type') || 'text').toLowerCase();
    const type = { text: ChannelType.GuildText, voice: ChannelType.GuildVoice, category: ChannelType.GuildCategory }[kind];
    if (type === undefined) return { page: 'channels', notice: 'Type must be text, voice or category.' };
    const parent = idOf(f('parent'));
    const ch = await i.guild.channels.create({ name: f('name'), type, parent: type !== ChannelType.GuildCategory && validId(parent) ? parent : undefined, reason: `Owner Panel - ${i.user.tag}` });
    return { page: 'channels', notice: `Created ${kind} channel <#${ch.id}>.` };
  },
  async 'chn.delete'(i, f) {
    if (f('confirm').toUpperCase() !== 'DELETE') return { page: 'channels', notice: 'Cancelled - you did not type DELETE.' };
    const ch = await findChannel(i, f);
    const name = ch.name;
    await log(i.client, 'alerts', 'Channel deleted', `**#${name}** deleted by <@${i.user.id}> (Owner Panel)`, { icon: 'alert' });
    await ch.delete(`Owner Panel - ${i.user.tag}`);
    return { page: 'channels', notice: `Deleted **#${name}**.` };
  },

  /* ---- roles ---- */
  async 'rol.create'(i, f) {
    const color = hexColor(f('color'));
    const role = await i.guild.roles.create({ name: f('name'), color: color ?? undefined, hoist: yes(f('hoist')), mentionable: yes(f('mention')), reason: `Owner Panel - ${i.user.tag}` });
    return { page: 'roles', notice: `Created role <@&${role.id}>.` };
  },
  async 'rol.edit'(i, f) {
    const role = findRole(i.guild, f('role'));
    const bad = roleCheck(i.guild, role);
    if (bad) return { page: 'roles', notice: bad };
    const color = hexColor(f('color'));
    await role.edit({ name: f('name') || role.name, color: color ?? role.color, reason: `Owner Panel - ${i.user.tag}` });
    return { page: 'roles', notice: `Updated role <@&${role.id}>.` };
  },
  async 'rol.delete'(i, f) {
    if (f('confirm').toUpperCase() !== 'DELETE') return { page: 'roles', notice: 'Cancelled - you did not type DELETE.' };
    const role = findRole(i.guild, f('role'));
    const bad = roleCheck(i.guild, role);
    if (bad) return { page: 'roles', notice: bad };
    const name = role.name;
    await log(i.client, 'alerts', 'Role deleted', `**${name}** deleted by <@${i.user.id}> (Owner Panel)`, { icon: 'alert' });
    await role.delete(`Owner Panel - ${i.user.tag}`);
    return { page: 'roles', notice: `Deleted role **${name}**.` };
  },
  async 'rol.info'(i, f) {
    const role = findRole(i.guild, f('role'));
    if (!role) return { page: 'roles', notice: 'I could not find that role.' };
    return { page: 'roles', notice: `<@&${role.id}> - ID \`${role.id}\` | **${role.members.size}** members | colour \`${role.hexColor}\` | position **${role.position}** | ${role.hoist ? 'shown separately' : 'not separate'} | ${role.mentionable ? 'mentionable' : 'not mentionable'} | created <t:${Math.floor(role.createdTimestamp / 1000)}:R>` };
  },

  /* ---- logs ---- */
  async 'log.user'(i, f) {
    const uid = idOf(f('user'));
    if (!validId(uid)) return { page: 'logs', notice: 'That is not a valid user ID.' };
    const hist = (store.data.history[uid] || []).slice(-15).reverse().map((h) => `- <t:${Math.floor(h.ts / 1000)}:d> **${h.type}** - ${clip(h.reason || '', 80)} (${who(h.mod)})`).join('\n');
    await priv(i, `**History of <@${uid}>** - strikes **${mod.strikesOf(uid)}**${store.data.jailed[uid] ? ' - IN PRISON' : ''}\n${hist || 'No history.'}`);
    return { page: 'logs', notice: `History of <@${uid}> sent to you privately.` };
  },
  async 'log.export'(i) {
    const lines = [];
    for (const [uid, list] of Object.entries(store.data.history)) for (const h of list) lines.push({ uid, ...h });
    lines.sort((a, b) => a.ts - b.ts);
    const text = lines.map((h) => `${new Date(h.ts).toISOString()} | ${h.type} | user ${h.uid} | by ${h.mod} | ${String(h.reason || '').replace(/\n/g, ' ')}`).join('\n') || 'No history.';
    await priv(i, `Activity log export - **${lines.length}** entries.`, [new AttachmentBuilder(Buffer.from(text), { name: 'activity-log.txt' })]);
    return { page: 'logs', notice: 'Log file sent to you privately.' };
  },

  /* ---- announcements ---- */
  async 'ann.post'(i, f) {
    const ch = await findChannel(i, f);
    const ping = f('ping').toLowerCase();
    let pingText = ''; const allowed = { parse: [] };
    if (ping === 'everyone') { pingText = '@everyone'; allowed.parse = ['everyone']; }
    else if (ping === 'here') { pingText = '@here'; allowed.parse = ['everyone']; }
    else if (validId(idOf(ping))) { pingText = `<@&${idOf(ping)}>`; allowed.roles = [idOf(ping)]; }
    const panel = makePanel((c) => c.addTextDisplayComponents(txt(`## ${t('megaphone', f('title'))}\n${f('body')}${pingText ? `\n${pingText}` : ''}`)), { banner: true, footer: true });
    await ch.send({ ...panel, allowedMentions: allowed });
    await log(i.client, 'general', 'Announcement posted', `**${clip(f('title'), 80)}** in <#${ch.id}> by <@${i.user.id}>`, { icon: 'megaphone' });
    return { page: 'announce', notice: `Announcement posted in <#${ch.id}>.` };
  },
  async 'ann.poll'(i, f) {
    const ch = await findChannel(i, f);
    const opts = f('options').split('\n').map((x) => x.trim()).filter(Boolean).slice(0, 9);
    if (opts.length < 2) return { page: 'announce', notice: 'A poll needs at least 2 options (one per line).' };
    const nums = ['1️⃣', '2️⃣', '3️⃣', '4️⃣', '5️⃣', '6️⃣', '7️⃣', '8️⃣', '9️⃣'];
    const msg = await ch.send({
      ...makePanel((c) => c.addTextDisplayComponents(txt(`## ${t('steps', f('question'))}\n${opts.map((o, k) => `${nums[k]} ${o}`).join('\n')}\n-# React with a number to vote.`)), { banner: false, footer: true }),
      allowedMentions: { parse: [] },
    });
    for (let k = 0; k < opts.length; k++) await msg.react(nums[k]).catch(() => {});
    return { page: 'announce', notice: `Poll posted in <#${ch.id}> (message \`${msg.id}\`).` };
  },
  async 'ann.edit'(i, f) {
    const ch = await findChannel(i, f);
    const msg = await ch.messages.fetch(idOf(f('message'))).catch(() => null);
    if (!msg) return { page: 'announce', notice: 'I could not find that message.' };
    if (msg.author.id !== i.client.user.id) return { page: 'announce', notice: 'I can only edit my own messages.' };
    if (msg.flags.has(MessageFlags.IsComponentsV2)) return { page: 'announce', notice: 'That is a panel message - it cannot be edited as plain text. Delete it and repost instead.' };
    await msg.edit({ content: f('text'), allowedMentions: { parse: [] } });
    return { page: 'announce', notice: 'Message edited.' };
  },
  async 'ann.delete'(i, f) {
    const ch = await findChannel(i, f);
    const msg = await ch.messages.fetch(idOf(f('message'))).catch(() => null);
    if (!msg) return { page: 'announce', notice: 'I could not find that message.' };
    if (msg.author.id !== i.client.user.id) return { page: 'announce', notice: 'I can only delete my own messages.' };
    await msg.delete();
    return { page: 'announce', notice: 'Message deleted.' };
  },

  /* ---- verification ---- */
  async 'ver.lookup'(i, f) {
    const uid = idOf(f('user'));
    if (!validId(uid)) return { page: 'verify', notice: 'That is not a valid user ID.' };
    const rec = store.data.verified[uid];
    if (!rec) return { page: 'verify', notice: `<@${uid}> has not verified through the bot.` };
    const link = /^\d+$/.test(rec.robloxId) ? `[profile](https://www.roblox.com/users/${rec.robloxId}/profile)` : 'manual';
    return { page: 'verify', notice: `<@${uid}> = **${rec.robloxName}** (${link}) - verified <t:${Math.floor(rec.at / 1000)}:R> via ${rec.by}` };
  },
  async 'ver.unverify'(i, f) {
    const { uid, member } = await findMember(i, f);
    const v = store.data.verify || {};
    if (member) {
      if (v.verifiedId) await member.roles.remove(v.verifiedId).catch(() => {});
      if (v.unverifiedId) await member.roles.add(v.unverifiedId).catch(() => {});
    }
    const had = !!store.data.verified[uid];
    delete store.data.verified[uid]; store.save();
    await log(i.client, 'mod', 'Member unverified', `**User:** <@${uid}>\n**By:** <@${i.user.id}> (Owner Panel)\n**Reason:** ${clip(f('reason') || 'none', 200)}`, { icon: 'check' });
    return { page: 'verify', notice: `<@${uid}> must verify again.${had ? '' : ' (They had no saved verification.)'}` };
  },

  /* ---- danger zone ---- */
  async 'dz.unjailall'(i, f) {
    if (f('confirm').toUpperCase() !== 'UNJAIL') return { page: 'danger', notice: 'Cancelled - you did not type UNJAIL.' };
    const ids = Object.keys(store.data.jailed); let ok = 0;
    for (const id of ids) { const r = await prison.unjail(i.guild, id, i.user.id).catch(() => null); if (r?.ok) ok++; }
    await log(i.client, 'alerts', 'Mass unjail', `**${ok}/${ids.length}** prisoners freed by <@${i.user.id}> (Owner Panel)`, { icon: 'alert' });
    return { page: 'danger', notice: `Freed ${ok} of ${ids.length} prisoners.` };
  },
  async 'dz.resetstrikes'(i, f) {
    if (f('confirm').toUpperCase() !== 'RESET') return { page: 'danger', notice: 'Cancelled - you did not type RESET.' };
    const n = Object.keys(store.data.strikes).length;
    for (const k of Object.keys(store.data.strikes)) delete store.data.strikes[k];
    store.save();
    await log(i.client, 'alerts', 'All strikes reset', `**${n}** user(s) wiped by <@${i.user.id}> (Owner Panel)`, { icon: 'alert' });
    return { page: 'danger', notice: `Reset strikes for ${n} user(s).` };
  },
  async 'dz.closetickets'(i, f) {
    if (f('confirm').toUpperCase() !== 'CLOSE') return { page: 'danger', notice: 'Cancelled - you did not type CLOSE.' };
    const open = Object.entries(store.data.tickets).filter(([, tk]) => tk.status === 'open').map(([id]) => id);
    for (const id of open) await closeTicket(i.client, id, 'Mass-closed by the owner', i.user.id).catch(() => {});
    return { page: 'danger', notice: `Closed ${open.length} ticket(s).` };
  },
  async 'dz.clearhistory'(i, f) {
    if (f('confirm').toUpperCase() !== 'CLEAR') return { page: 'danger', notice: 'Cancelled - you did not type CLEAR.' };
    for (const k of Object.keys(store.data.history)) delete store.data.history[k];
    store.save();
    return { page: 'danger', notice: 'Activity history cleared.' };
  },
  async 'dz.clearsnap'(i, f) {
    if (f('confirm').toUpperCase() !== 'CLEAR') return { page: 'danger', notice: 'Cancelled - you did not type CLEAR.' };
    store.data.deleted.channels.length = 0; store.data.deleted.roles.length = 0; store.save();
    return { page: 'danger', notice: 'Restore snapshots cleared.' };
  },
};

/** one-click tools (no modal) */
async function runTool(i, action) {
  const { client, guild } = i;
  if (action === 'backup') {
    const name = `apex-backup-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-')}.json`;
    await priv(i, 'Database backup (keep it private - it holds your tickets, strikes and verification records).', [new AttachmentBuilder(Buffer.from(JSON.stringify(store.data, null, 2)), { name })]);
    return 'Backup sent to you privately.';
  }
  if (action === 'save') { store.save(); return 'Database saved to disk.'; }
  if (action === 'emojis') { await require('../emojis').load(client); return 'Emojis reloaded.'; }
  if (action === 'members') { await guild.members.fetch(); return `Member cache rebuilt - **${guild.members.cache.size}** members loaded.`; }
  if (action === 'presence') { applyPresence(client); return 'Presence re-applied.'; }
  if (action === 'commands') {
    const { REST, Routes } = require('discord.js');
    const body = [...client.commands.values()].map((c) => c.data.toJSON());
    await new REST().setToken(config.token).put(Routes.applicationGuildCommands(config.clientId, config.guildId), { body });
    return `Re-registered **${body.length}** slash commands.`;
  }
  if (action === 'strikes') {
    const lines = Object.entries(store.data.strikes).filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1])
      .map(([id, n]) => `${id} | ${guild.members.cache.get(id)?.user.tag || 'unknown'} | ${n} strikes`);
    await priv(i, `Strike export - **${lines.length}** user(s).`, [new AttachmentBuilder(Buffer.from(lines.join('\n') || 'Nobody has strikes.'), { name: 'strikes.txt' })]);
    return 'Strike list sent to you privately.';
  }
  return 'Unknown tool.';
}

/* ------------------------------------------------------------------ interaction routing */
async function onComponent(i, [, area, action, arg]) {
  const { client, guild } = i;
  const s = store.data.settings;

  // modals first (they must be the first response)
  if (area === 'n' && MODALS[action]) return i.showModal(MODALS[action]());
  if (area === 'sec' && action === 'panic') return i.showModal(modal('own:m:panic', 'Panic mode', input('confirm', 'Type PANIC to confirm', { max: 10 })));
  if (area === 'bot' && action === 'restart') return i.showModal(modal('own:m:restart', 'Restart the bot', input('confirm', 'Type RESTART to confirm', { max: 10 })));
  if (area === 'bot' && action === 'activity') return i.showModal(modal('own:m:activity', 'Set activity text', input('text', 'Activity text', { max: 100, value: s.presence.activity })));
  if (area === 'ai' && action === 'test') return i.showModal(modal('own:m:aitest', 'Test the AI moderator', input('text', 'Message to check', { style: TextInputStyle.Paragraph, max: 400 })));
  if (area === 'mod' && MOD_ACTIONS[action]) return i.showModal(modModal(action));
  if (area === 'tk' && action === 'close') return i.showModal(modal(`own:m:tkclose:${i.values[0]}`, 'Close ticket', input('reason', 'Reason for closing', { style: TextInputStyle.Paragraph, max: 300 })));
  if (area === 'pan' && action === 'say') return i.showModal(modal('own:m:say', 'Send a message',
    input('channel', 'Channel ID (blank = this channel)', { required: false, max: 25 }),
    input('text', 'Message', { style: TextInputStyle.Paragraph, max: 1900 })));
  await i.deferUpdate();
  let page = 'home';
  let notice = '';

  if (area === 'nav') page = PAGES.some((p) => p.key === i.values[0]) ? i.values[0] : 'home';
  else if (area === 'go') page = PAGES.some((p) => p.key === action) ? action : 'home';

  else if (area === 'sec') {
    page = 'security';
    if (action === 'toggle' && ['antinuke', 'automod', 'ai'].includes(arg)) {
      s[arg] = !s[arg]; store.save();
      await log(client, 'alerts', 'Security setting changed', `**${arg}** is now **${word(s[arg])}** (by <@${i.user.id}>)`, { icon: 'alert' });
      notice = `${arg} is now ${word(s[arg])}.`;
    } else if (action === 'level' && config.securityLevels[i.values[0]]) {
      s.level = i.values[0]; store.save();
      await log(client, 'alerts', 'Security level changed', `Now **${config.securityLevels[s.level].name}** (by <@${i.user.id}>)`, { icon: 'alert' });
      notice = `Security level set to ${config.securityLevels[s.level].name}.`;
    } else if (action === 'lockdown') {
      const on = !s.lockdown;
      const n = await restore.setLockdown(guild, on);
      await log(client, 'alerts', on ? 'SERVER LOCKDOWN ENABLED' : 'Lockdown lifted', `${n} channels ${on ? 'locked' : 'unlocked'} by <@${i.user.id}> (Owner Panel)`, { icon: 'alert', ping: on });
      notice = `Lockdown ${on ? 'on' : 'off'} - ${n} channels ${on ? 'locked' : 'unlocked'}.`;
    } else if (action === 'fixraid') {
      const r = await restore.restoreDeleted(guild);
      await log(client, 'alerts', 'Fix Raid executed', `Restored **${r.channels}** channels, **${r.roles}** roles, re-added **${r.members}** role members${r.failed ? ` (${r.failed} failed)` : ''}.\nBy <@${i.user.id}> (Owner Panel)`, { icon: 'shield' });
      notice = `Restored ${r.channels} channels and ${r.roles} roles (${r.members} members re-added${r.failed ? `, ${r.failed} failed` : ''}).`;
    }
  }

  else if (area === 'ai') {
    page = 'ai';
    if (action === 'toggle') {
      s.ai = !s.ai; store.save();
      await log(client, 'alerts', 'Security setting changed', `**ai** is now **${word(s.ai)}** (by <@${i.user.id}>)`, { icon: 'alert' });
      notice = `AI moderation is now ${word(s.ai)}.`;
    } else if (action === 'primary' && ['gemini', 'grok'].includes(i.values[0])) {
      config.ai.primary = i.values[0]; s.aiPrimary = i.values[0]; store.save();
      notice = `Primary AI is now ${i.values[0]}.${ai.available().includes(i.values[0]) ? '' : ' Warning: no API key is set for it, so the backup is used.'}`;
    }
  }

  else if (area === 'tk') {
    page = 'tickets';
    if (action === 'cleanup') {
      let n = 0;
      for (const [id, tk] of Object.entries(store.data.tickets)) {
        if (tk.status === 'open' && !guild.channels.cache.has(id)) { tk.status = 'closed'; n++; }
      }
      store.save();
      notice = n ? `Marked ${n} deleted ticket${n === 1 ? '' : 's'} as closed.` : 'Nothing to clean up.';
    }
  }

  else if (area === 'bot') {
    page = 'bot';
    const p = s.presence;
    if (action === 'status') { p.status = i.values[0]; store.save(); applyPresence(client); notice = `Status set to ${p.status}.`; }
    else if (action === 'type') { p.type = i.values[0]; store.save(); applyPresence(client); notice = `Activity type set to ${p.type}.`; }
    else if (action === 'clear') { p.activity = ''; store.save(); applyPresence(client); notice = 'Activity cleared.'; }
  }

  else if (area === 'pan') {
    page = 'panels';
    if (action === 'post') {
      const key = i.values[0];
      const BUILDERS = {
        support: panels.support, welcome: panels.welcome, staffinfo: panels.staffInfo, verify: verification.panel,
      };
      if (key === 'appeal') {
        const ch = guild.channels.cache.get(store.data.prison.channelId);
        if (!ch) notice = 'Run Security Setup first.';
        else { await ch.send(prison.appealPanel()); notice = `Appeal panel reposted in <#${ch.id}>.`; }
      } else if (BUILDERS[key]) {
        const ch = i.channel || await client.channels.fetch(i.channelId);
        const msg = await ch.send(BUILDERS[key]());
        notice = `Posted the ${key} panel in <#${ch.id}>.`;
      }
    } else if (action === 'security') {
      const r = await prison.setupSecurity(guild);
      notice = `Security setup done. Created: ${r.made.join(', ') || 'nothing new'}. Hid ${r.hidden} channels from the Prisoner role. Appeal channel: <#${r.ch.id}>.`;
    }
  }

  else if (area === 'gw') {
    page = 'giveaways';
    const g = store.data.giveaways[i.values?.[0]];
    if (!g) notice = 'That giveaway no longer exists.';
    else if (action === 'end') {
      if (g.ended) notice = 'That giveaway already ended.';
      else { await require('./giveaway').finish(client, g); notice = `Ended **${clip(g.prize, 60)}** early.`; }
    } else if (action === 'reroll') {
      await require('./giveaway').finish(client, g, true); notice = `Rerolled **${clip(g.prize, 60)}**.`;
    }
  }

  else if (area === 'tl') {
    page = 'tools';
    try { notice = await runTool(i, action); } catch (err) { notice = `Failed: ${err.message}`; }
  }

  else if (area === 'ver') {
    page = 'verify';
    if (action === 'panel') {
      const ch = i.channel || await client.channels.fetch(i.channelId);
      await ch.send(verification.panel());
      notice = `Verification panel posted in <#${ch.id}>.`;
    }
  }

  return finish(i, page, notice);
}

async function onModal(i, [, , kind, arg]) {
  const { client, guild } = i;
  const f = (k) => { try { return i.fields.getTextInputValue(k).trim(); } catch { return ''; } };
  await i.deferUpdate();
  let page = 'home';
  let notice = '';

  if (kind === 'n' && NEW[arg]) {
    const PAGE_OF = { mem: 'members', chn: 'channels', rol: 'roles', log: 'logs', ann: 'announce', ver: 'verify', dz: 'danger' };
    page = PAGE_OF[arg.split('.')[0]] || 'home';
    try { const r = await NEW[arg](i, f); page = r.page || page; notice = r.notice || ''; } catch (err) { notice = `Failed: ${err.message}`; }
  } else if (kind === 'panic') {
    page = 'security';
    if (f('confirm').toUpperCase() !== 'PANIC') notice = 'Cancelled - you did not type PANIC.';
    else { const n = await panic(client, guild, i.user.id); notice = `Panic mode on. ${n} channels locked, High Alert set.`; }
  } else if (kind === 'restart') {
    page = 'bot';
    if (f('confirm').toUpperCase() !== 'RESTART') notice = 'Cancelled - you did not type RESTART.';
    else {
      notice = 'Restarting now... this panel keeps working once the bot is back.';
      await log(client, 'alerts', 'Bot restart requested', `By <@${i.user.id}> from the Owner Panel.`, { icon: 'alert' });
      setTimeout(() => process.kill(process.pid, 'SIGTERM'), 1500);
    }
  } else if (kind === 'activity') {
    page = 'bot';
    store.data.settings.presence.activity = f('text'); store.save(); applyPresence(client);
    notice = 'Activity updated.';
  } else if (kind === 'aitest') {
    page = 'ai';
    const v = await ai.classify(f('text'));
    notice = v
      ? `**Violation:** ${v.violation ? 'yes' : 'no'} | **Category:** ${v.category} | **Severity:** ${v.severity}/3 | **Via:** ${v.provider}${v.reason ? `\n${v.reason}` : ''}`
      : 'No AI provider answered. Check your API keys in .env.';
  } else if (kind === 'mod') {
    page = 'mod';
    try { notice = await runMod(i, arg); } catch (err) { notice = `Failed: ${err.message}`; }
  } else if (kind === 'tkclose') {
    page = 'tickets';
    try { notice = await closeTicket(client, arg, f('reason') || 'Closed by the owner', i.user.id); } catch (err) { notice = `Failed: ${err.message}`; }
  } else if (kind === 'say') {
    page = 'panels';
    try {
      const ch = await client.channels.fetch(idOf(f('channel')) || i.channelId);
      if (!ch?.isTextBased()) throw new Error('that is not a text channel');
      await ch.send({ content: f('text'), allowedMentions: { parse: ['users', 'roles', 'everyone'] } });
      notice = `Message sent in <#${ch.id}>.`;
    } catch (err) { notice = `Could not send: ${err.message}`; }
  }

  return finish(i, page, notice);
}

async function handle(i) {
  if (!i.customId?.startsWith('own:')) return;
  if (!isOwner(i.user.id, i.guild)) return i.reply({ content: '🔒 This panel is **view only** for you - only the owner can use it.', flags: EPH }).catch(() => {});
  const parts = i.customId.split(':');
  try {
    if (i.isModalSubmit()) return await onModal(i, parts);
    if (i.isButton() || i.isStringSelectMenu()) return await onComponent(i, parts);
  } catch (err) {
    console.error('[ownerpanel]', err);
    const msg = { content: `Something went wrong: ${clip(err.message, 200)}`, flags: EPH };
    if (i.deferred || i.replied) i.followUp(msg).catch(() => {}); else i.reply(msg).catch(() => {});
  }
}

let hooked = false;
function hook(client) {
  if (hooked) return;
  hooked = true;
  client.on(Events.InteractionCreate, (i) => { handle(i); });
}

module.exports = {
  hook,
  data: new SlashCommandBuilder()
    .setName('ownerpanel')
    .setDescription('Post the Owner Panel - everyone can see it, only owners can use it')
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator),

  async execute(i) {
    if (!isOwner(i.user.id, i.guild)) return i.reply({ content: 'Only owners can post this panel.', flags: EPH });
    hook(i.client);
    return i.reply(render('home', i, '', false));
  },
};
