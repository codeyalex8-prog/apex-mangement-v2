const { SlashCommandBuilder, PermissionFlagsBits, MessageFlags } = require('discord.js');
const store = require('../store');
const ai = require('../ai');
const { t } = require('../emojis');
const { quick, isStaff } = require('../ui');
const { isMod, isSenior, canAct, clip } = require('../util');
const mod = require('../moderation');

const modlimit = require('../security/modlimit');
const NOPING = { allowedMentions: { parse: [] } };
const deny = (i, lvl = 'Mods') => i.reply(quick(`${lvl} only.`));

/** AI helper for staff - replies privately */
async function staffAI(i, system, user, title) {
  if (!isStaff(i.member)) return deny(i, 'Staff');
  if (!ai.available().length) return i.reply(quick('AI is not configured - set `GEMINI_API_KEY` or `GROK_API_KEY`.'));
  await i.deferReply({ flags: MessageFlags.Ephemeral });
  const out = await ai.ask(system, user);
  if (!out) return i.editReply(quick(`The AI hit a problem (${ai.stats.lastError || 'unknown'}). Check your API key is valid and has quota.`));
  return i.editReply({ ...quick(`## ${title}\n${clip(out, 3600)}\n-# AI generated - review before using`), ...NOPING });
}
async function convo(channel, n = 60) {
  const msgs = await channel.messages.fetch({ limit: n });
  return [...msgs.values()].reverse().filter((m) => m.content).map((m) => `${m.author.bot ? 'BOT' : m.author.displayName}: ${m.content}`).join('\n');
}

module.exports = {
  commands: [
    /* ---------- AI staff tools ---------- */
    {
      data: new SlashCommandBuilder().setName('ticketsummary').setDescription('AI summary of this ticket so far (staff)'),
      async execute(i) {
        if (!store.data.tickets[i.channelId]) return i.reply(quick('Use this inside a ticket.'));
        return staffAI(i, 'Summarize this ticket for a staff member taking over. Use short bullets: what the member wants, key details, what was agreed, what is still outstanding.', clip(await convo(i.channel), 12000), `${t('queue', 'Ticket summary')}`);
      },
    },
    {
      data: new SlashCommandBuilder().setName('aireply').setDescription('AI drafts a professional reply to the member (staff)')
        .addStringOption((o) => o.setName('goal').setDescription('What should the reply achieve? e.g. ask for the logo file').setMaxLength(200)),
      async execute(i) {
        if (!store.data.tickets[i.channelId]) return i.reply(quick('Use this inside a ticket.'));
        return staffAI(i, 'You write replies on behalf of Apex Advertising, a friendly professional Discord advertising server. Draft ONE short reply (max 90 words) the staff member can paste to the member. Never promise guaranteed results or exact prices.', `Goal: ${i.options.getString('goal') || 'move the ticket forward'}\n\nConversation:\n${clip(await convo(i.channel, 30), 8000)}`, `${t('steps', 'Suggested reply')}`);
      },
    },
    {
      data: new SlashCommandBuilder().setName('modassist').setDescription('AI reviews a member\'s record and suggests an action (mods)')
        .addUserOption((o) => o.setName('user').setDescription('Member').setRequired(true)),
      async execute(i) {
        if (!isMod(i.member)) return deny(i);
        const u = i.options.getUser('user');
        const hist = (store.data.history[u.id] || []).slice(-15).map((h) => `${new Date(h.ts).toISOString().slice(0, 10)} ${h.type}: ${h.reason}`).join('\n') || 'No record';
        return staffAI(i, 'You advise Discord moderators. Given a member\'s record and the strike ladder (3 strikes 30m timeout, 6 24h timeout, 9 kick, 12 temp ban, 15 ban), give: 1) a one-line pattern assessment, 2) a recommended action, 3) a short reason. Be fair and concise; this is advice only.', `Strikes: ${mod.strikesOf(u.id)}\nAccount age days: ${Math.floor((Date.now() - u.createdTimestamp) / 86400000)}\nRecord:\n${hist}`, `${t('mod', 'Mod assist')}`);
      },
    },

    /* ---------- moderation / utility ---------- */
    {
      data: new SlashCommandBuilder().setName('lock').setDescription('Lock this channel for @everyone (mods)')
        .addStringOption((o) => o.setName('reason').setDescription('Reason')),
      async execute(i) {
        if (!isMod(i.member)) return deny(i);
        await i.channel.permissionOverwrites.edit(i.guild.id, { SendMessages: false }, { reason: `Locked by ${i.user.tag}` });
        await mod.logMod(i.client, 'Channel locked', `<#${i.channelId}> by <@${i.user.id}>`);
        return i.reply({ ...quick(`${t('shield', `Channel locked${i.options.getString('reason') ? `: ${i.options.getString('reason')}` : '.'}`)}`, false), ...NOPING });
      },
    },
    {
      data: new SlashCommandBuilder().setName('unlock').setDescription('Unlock this channel (mods)'),
      async execute(i) {
        if (!isMod(i.member)) return deny(i);
        await i.channel.permissionOverwrites.edit(i.guild.id, { SendMessages: null }, { reason: `Unlocked by ${i.user.tag}` });
        await mod.logMod(i.client, 'Channel unlocked', `<#${i.channelId}> by <@${i.user.id}>`);
        return i.reply(quick(`${t('check', 'Channel unlocked.')}`, false));
      },
    },
    {
      data: new SlashCommandBuilder().setName('slowmode').setDescription('Set slowmode for this channel (mods)')
        .addIntegerOption((o) => o.setName('seconds').setDescription('0 = off, max 21600').setRequired(true).setMinValue(0).setMaxValue(21600)),
      async execute(i) {
        if (!isMod(i.member)) return deny(i);
        const s = i.options.getInteger('seconds');
        await i.channel.setRateLimitPerUser(s);
        return i.reply(quick(`${t('check', s ? `Slowmode set to **${s}s**.` : 'Slowmode turned off.')}`, false));
      },
    },
    {
      data: new SlashCommandBuilder().setName('nick').setDescription('Change or reset a member\'s nickname (mods)')
        .addUserOption((o) => o.setName('user').setDescription('Member').setRequired(true))
        .addStringOption((o) => o.setName('nickname').setDescription('New nickname (blank = reset)').setMaxLength(32)),
      async execute(i) {
        if (!isMod(i.member)) return deny(i);
        const m = await i.guild.members.fetch(i.options.getUser('user').id).catch(() => null);
        if (!m) return i.reply(quick('Member not found.'));
        if (!canAct(i.member, m)) return i.reply(quick('You cannot act on that member.'));
        try { await m.setNickname(i.options.getString('nickname') || null, `By ${i.user.tag}`); } catch (e) { return i.reply(quick(`Failed: ${e.message}`)); }
        return i.reply({ ...quick(`${t('check', `Nickname updated for <@${m.id}>.`)}`, false), ...NOPING });
      },
    },
    {
      data: new SlashCommandBuilder().setName('role').setDescription('Add or remove a role from a member (senior mods)')
        .addStringOption((o) => o.setName('action').setDescription('Add or remove').setRequired(true).addChoices({ name: 'Add', value: 'add' }, { name: 'Remove', value: 'remove' }))
        .addUserOption((o) => o.setName('user').setDescription('Member').setRequired(true))
        .addRoleOption((o) => o.setName('role').setDescription('Role').setRequired(true)),
      async execute(i) {
        if (!isSenior(i.member)) return deny(i, 'Senior mods');
        if (!(await modlimit.consume(i, 'role'))) return;
        const m = await i.guild.members.fetch(i.options.getUser('user').id).catch(() => null);
        const role = i.options.getRole('role');
        if (!m) return i.reply(quick('Member not found.'));
        if (role.managed || role.id === i.guild.id) return i.reply(quick('That role can\'t be assigned.'));
        if (!i.member.permissions.has(PermissionFlagsBits.Administrator) && i.guild.ownerId !== i.user.id && role.position >= i.member.roles.highest.position) return i.reply(quick('That role is above your highest role.'));
        const add = i.options.getString('action') === 'add';
        try { await (add ? m.roles.add(role, `By ${i.user.tag}`) : m.roles.remove(role, `By ${i.user.tag}`)); } catch (e) { return i.reply(quick(`Failed: ${e.message} (move my role above it)`)); }
        await mod.logMod(i.client, 'Role changed', `<@${i.user.id}> ${add ? 'added' : 'removed'} <@&${role.id}> ${add ? 'to' : 'from'} <@${m.id}>`);
        return i.reply({ ...quick(`${t('check', `${add ? 'Added' : 'Removed'} <@&${role.id}> ${add ? 'to' : 'from'} <@${m.id}>.`)}`, false), ...NOPING });
      },
    },
    {
      data: new SlashCommandBuilder().setName('clearstrikes').setDescription('Reset a member\'s strikes to 0 (senior mods)')
        .addUserOption((o) => o.setName('user').setDescription('Member').setRequired(true)),
      async execute(i) {
        if (!isSenior(i.member)) return deny(i, 'Senior mods');
        const u = i.options.getUser('user');
        store.data.strikes[u.id] = 0; store.save();
        mod.record(u.id, { type: 'strikes-cleared', reason: 'Strikes reset', mod: i.user.id });
        await mod.logMod(i.client, 'Strikes cleared', `<@${u.id}> reset by <@${i.user.id}>`);
        return i.reply({ ...quick(`${t('check', `Strikes cleared for <@${u.id}>.`)}`, false), ...NOPING });
      },
    },
    {
      data: new SlashCommandBuilder().setName('say').setDescription('Make the bot send a message (senior mods)')
        .addStringOption((o) => o.setName('message').setDescription('Message').setRequired(true).setMaxLength(1900))
        .addChannelOption((o) => o.setName('channel').setDescription('Channel (default: here)')),
      async execute(i) {
        if (!isSenior(i.member)) return deny(i, 'Senior mods');
        const ch = i.options.getChannel('channel') || i.channel;
        await ch.send({ content: i.options.getString('message'), ...NOPING });
        await mod.logMod(i.client, 'Bot say', `<@${i.user.id}> used /say in <#${ch.id}>`);
        return i.reply({ content: 'Sent.', flags: MessageFlags.Ephemeral });
      },
    },
    {
      data: new SlashCommandBuilder().setName('note').setDescription('Private staff notes on a member (staff)')
        .addSubcommand((s) => s.setName('add').setDescription('Add a note').addUserOption((o) => o.setName('user').setDescription('Member').setRequired(true)).addStringOption((o) => o.setName('text').setDescription('Note').setRequired(true).setMaxLength(500)))
        .addSubcommand((s) => s.setName('view').setDescription('View notes').addUserOption((o) => o.setName('user').setDescription('Member').setRequired(true))),
      async execute(i) {
        if (!isStaff(i.member)) return deny(i, 'Staff');
        const u = i.options.getUser('user');
        const list = (store.data.notes ||= {})[u.id] ||= [];
        if (i.options.getSubcommand() === 'add') {
          list.push({ by: i.user.id, text: i.options.getString('text'), at: Date.now() }); store.save();
          return i.reply(quick(`${t('check', `Note saved for <@${u.id}>.`)}`));
        }
        const rows = list.slice(-10).reverse().map((n) => `- <t:${Math.floor(n.at / 1000)}:d> by <@${n.by}>: ${clip(n.text, 200)}`).join('\n') || 'No notes.';
        return i.reply({ ...quick(`## ${t('log', `Notes - ${u.displayName}`)}\n${rows}`), ...NOPING });
      },
    },
  ],
};
