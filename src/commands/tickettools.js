const { SlashCommandBuilder } = require('discord.js');
const store = require('../store');
const { quick, isStaff } = require('../ui');
const { t } = require('../emojis');
const { parseDuration, clip } = require('../util');
const tp = require('../handlers/ticketpanel');

/** shared guard: must be in an open ticket + staff */
function ctx(i) {
  const tk = store.data.tickets[i.channelId];
  if (!tk || tk.status !== 'open') { i.reply(quick('This is not an open ticket.')); return null; }
  if (!isStaff(i.member)) { i.reply(quick('Staff only.')); return null; }
  return tk;
}
const canHandle = (i, tk) => tk.claimedBy === i.user.id || i.member.permissions.has('ManageGuild');

module.exports = {
  commands: [
    /* 2 - priority */
    {
      data: new SlashCommandBuilder().setName('priority').setDescription('Set the priority of this ticket (staff)')
        .addStringOption((o) => o.setName('level').setDescription('Priority').setRequired(true)
          .addChoices(...Object.entries(tp.PRIORITIES).map(([value, name]) => ({ name, value })))),
      async execute(i) {
        const tk = ctx(i); if (!tk) return;
        tk.priority = i.options.getString('level'); store.save();
        await tp.refresh(i.channel, tk);
        return i.reply(quick(`${t('check', `Priority set to **${tp.PRIORITIES[tk.priority]}**.`)}`, false));
      },
    },

    /* 3 - ETA */
    {
      data: new SlashCommandBuilder().setName('eta').setDescription('Set when the client can expect a reply (staff)')
        .addStringOption((o) => o.setName('time').setDescription('From now, e.g. 2d 6h, 90m, 1w - or "clear"').setRequired(true)),
      async execute(i) {
        const tk = ctx(i); if (!tk) return;
        const raw = i.options.getString('time');
        if (raw.toLowerCase() === 'clear') tk.eta = null;
        else {
          const ms = parseDuration(raw);
          if (!ms) return i.reply(quick('Use a duration like `2d 6h`, `90m` or `1w`.'));
          tk.eta = Date.now() + ms;
        }
        store.save();
        await tp.refresh(i.channel, tk);
        return i.reply(quick(tk.eta ? `${t('check', `Expected reply: <t:${Math.floor(tk.eta / 1000)}:F> (<t:${Math.floor(tk.eta / 1000)}:R>)`)}` : 'ETA cleared.', false));
      },
    },

    /* 4 - transfer */
    {
      data: new SlashCommandBuilder().setName('transfer').setDescription('Hand this ticket over to another staff member')
        .addUserOption((o) => o.setName('staff').setDescription('New handler').setRequired(true)),
      async execute(i) {
        const tk = ctx(i); if (!tk) return;
        if (tk.claimedBy && !canHandle(i, tk)) return i.reply(quick(`Only <@${tk.claimedBy}> or a manager can transfer this ticket.`));
        const u = i.options.getUser('staff');
        const m = await i.guild.members.fetch(u.id).catch(() => null);
        if (!m || !isStaff(m)) return i.reply(quick('That user is not a staff member.'));
        tk.claimedBy = u.id;
        store.data.stats[u.id] ||= { claimed: 0, completed: 0 };
        store.data.stats[u.id].claimed++;
        store.save();
        await i.channel.permissionOverwrites.edit(u.id, { ViewChannel: true, SendMessages: true, ReadMessageHistory: true, AttachFiles: true }).catch(() => {});
        await tp.refresh(i.channel, tk);
        return i.reply({ ...quick(`${t('check', `Ticket transferred to <@${u.id}> by <@${i.user.id}>.`)}`, false), allowedMentions: { users: [u.id] } });
      },
    },

    /* 6 - unclaim */
    {
      data: new SlashCommandBuilder().setName('unclaim').setDescription('Release your claim on this ticket so someone else can take it'),
      async execute(i) {
        const tk = ctx(i); if (!tk) return;
        if (!tk.claimedBy) return i.reply(quick('This ticket is not claimed.'));
        if (!canHandle(i, tk)) return i.reply(quick(`Only <@${tk.claimedBy}> or a manager can unclaim this.`));
        tk.claimedBy = null; tk.progress = 0; store.save();
        await tp.refresh(i.channel, tk);
        return i.reply({ ...quick(`${t('check', 'Ticket unclaimed - it is open for another staff member to claim.')}`, false), allowedMentions: { parse: [] } });
      },
    },

    /* 7 - ticket info */
    {
      data: new SlashCommandBuilder().setName('ticketinfo').setDescription('Show details about this ticket (staff)'),
      async execute(i) {
        const tk = ctx(i); if (!tk) return;
        const last = tk.lastMsg || tk.createdAt;
        return i.reply({ ...quick(`## ${t('ticket', `Ticket #${String(tk.number).padStart(4, '0')}`)}\n**Client:** <@${tk.userId}>\n**Category:** ${tk.service}\n**Opened:** <t:${Math.floor(tk.createdAt / 1000)}:R>\n**Last activity:** <t:${Math.floor(last / 1000)}:R>\n**Handler:** ${tk.claimedBy ? `<@${tk.claimedBy}>` : 'Unclaimed'}\n**Priority:** ${tp.PRIORITIES[tk.priority || 'normal']}\n**Reason:** ${clip(tk.reason, 300)}`), allowedMentions: { parse: [] } });
      },
    },

    /* 5 - staff stats / leaderboard */
    {
      data: new SlashCommandBuilder().setName('stats').setDescription('Staff leaderboard and ticket statistics (staff)'),
      async execute(i) {
        if (!isStaff(i.member)) return i.reply(quick('Staff only.'));
        const all = Object.values(store.data.tickets);
        const open = all.filter((x) => x.status === 'open');
        const board = Object.entries(store.data.stats).sort((a, b) => b[1].completed - a[1].completed || b[1].claimed - a[1].claimed).slice(0, 10)
          .map(([id, s], n) => `**${n + 1}.** <@${id}> - ${s.completed} completed, ${s.claimed} claimed`).join('\n') || 'No claimed tickets yet.';
        const unclaimed = open.filter((x) => !x.claimedBy).length;
        return i.reply({ ...quick(`## ${t('badge', 'Staff stats')}\n**Tickets:** ${all.length} total - ${open.length} open (${unclaimed} unclaimed)\n\n### Leaderboard\n${clip(board, 1500)}`), allowedMentions: { parse: [] } });
      },
    },
  ],
};
