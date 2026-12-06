const { SlashCommandBuilder, PermissionFlagsBits, MessageFlags } = require('discord.js');
const store = require('../store');
const config = require('../config');
const { t } = require('../emojis');
const { txt, sep, makePanel, quick, isStaff } = require('../ui');
const { isOwner, isMod, clip, who } = require('../util');
const mod = require('../moderation');

module.exports = {
  commands: [
    /* announcement panel */
    {
      data: new SlashCommandBuilder().setName('announce').setDescription('Post a branded announcement (owner / managers)')
        .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
        .addStringOption((o) => o.setName('title').setDescription('Title').setRequired(true).setMaxLength(100))
        .addStringOption((o) => o.setName('message').setDescription('Message (use \\n for a new line)').setRequired(true).setMaxLength(1800))
        .addChannelOption((o) => o.setName('channel').setDescription('Where to post (default: here)'))
        .addRoleOption((o) => o.setName('ping').setDescription('Role to ping')),
      async execute(i) {
        const ch = i.options.getChannel('channel') || i.channel;
        const role = i.options.getRole('ping');
        const body = i.options.getString('message').replace(/\\n/g, '\n');
        await ch.send({
          ...makePanel((c) => {
            c.addTextDisplayComponents(txt(`## ${t('megaphone', i.options.getString('title'))}`));
            c.addSeparatorComponents(sep());
            c.addTextDisplayComponents(txt(`${body}\n\n-# Announced by ${i.user.username} - ${config.brand.name}`));
          }, { top: role ? `<@&${role.id}>` : null }),
          allowedMentions: { roles: role ? [role.id] : [] },
        });
        return i.reply({ content: `Announcement posted in <#${ch.id}>.`, flags: MessageFlags.Ephemeral });
      },
    },

    /* member lookup */
    {
      data: new SlashCommandBuilder().setName('lookup').setDescription('Full overview of a member: strikes, record, prison status (mods)')
        .addUserOption((o) => o.setName('user').setDescription('User').setRequired(true)),
      async execute(i) {
        if (!isMod(i.member)) return i.reply(quick('Mods only.'));
        const u = i.options.getUser('user');
        const m = await i.guild.members.fetch(u.id).catch(() => null);
        const jailed = store.data.jailed[u.id];
        const hist = (store.data.history[u.id] || []).slice(-5).reverse().map((h) => `- <t:${Math.floor(h.ts / 1000)}:d> **${h.type}** - ${clip(h.reason, 70)}`).join('\n') || '- No record';
        const tickets = Object.values(store.data.tickets).filter((x) => x.userId === u.id).length;
        return i.reply({ ...quick(
          `## ${t('mod', u.tag)}\n**ID:** ${u.id}\n**Account created:** <t:${Math.floor(u.createdTimestamp / 1000)}:R>\n` +
          `**Joined server:** ${m ? `<t:${Math.floor(m.joinedTimestamp / 1000)}:R>` : 'Not in server'}\n` +
          `**Strikes:** ${mod.strikesOf(u.id)}/15 | **Tickets opened:** ${tickets}\n` +
          `**Prison:** ${jailed ? `IMPRISONED - ${clip(jailed.reason, 120)}` : 'Free'}\n\n**Recent record**\n${hist}`), allowedMentions: { parse: [] } });
      },
    },

    /* bulk delete */
    {
      data: new SlashCommandBuilder().setName('purge').setDescription('Bulk delete recent messages (mods)')
        .setDefaultMemberPermissions(PermissionFlagsBits.ManageMessages)
        .addIntegerOption((o) => o.setName('amount').setDescription('1-100').setRequired(true).setMinValue(1).setMaxValue(100))
        .addUserOption((o) => o.setName('user').setDescription('Only this user\'s messages')),
      async execute(i) {
        if (!isMod(i.member)) return i.reply(quick('Mods only.'));
        if (!(await require('../security/modlimit').consume(i, 'purge', i.options.getInteger('amount')))) return;
        await i.deferReply({ flags: MessageFlags.Ephemeral });
        const user = i.options.getUser('user');
        let msgs = await i.channel.messages.fetch({ limit: 100 });
        if (user) msgs = msgs.filter((m) => m.author.id === user.id);
        const del = await i.channel.bulkDelete([...msgs.values()].slice(0, i.options.getInteger('amount')), true).catch(() => null);
        await mod.logMod(i.client, 'Messages purged', `<@${i.user.id}> deleted **${del?.size ?? 0}** messages in <#${i.channelId}>${user ? ` from <@${user.id}>` : ''}`);
        return i.editReply(`Deleted **${del?.size ?? 0}** messages (messages older than 14 days can't be bulk deleted).`);
      },
    },

    /* open tickets list */
    {
      data: new SlashCommandBuilder().setName('tickets').setDescription('List every open ticket (staff)'),
      async execute(i) {
        if (!isStaff(i.member)) return i.reply(quick('Staff only.'));
        const open = Object.entries(store.data.tickets).filter(([id, tk]) => tk.status === 'open' && i.guild.channels.cache.has(id)).sort((a, b) => a[1].createdAt - b[1].createdAt);
        const lines = open.slice(0, 25).map(([id, tk]) =>
          `<#${id}> - ${tk.service} - <@${tk.userId}> - ${tk.claimedBy ? `<@${tk.claimedBy}>` : '**unclaimed**'} - opened <t:${Math.floor(tk.createdAt / 1000)}:R>`).join('\n');
        return i.reply({ ...quick(`## ${t('ticket', `Open tickets (${open.length})`)}\n${lines || 'No open tickets.'}`), allowedMentions: { parse: [] } });
      },
    },
  ],
};
