const { SlashCommandBuilder } = require('discord.js');
const store = require('../store');
const moderation = require('../moderation');
const { quick } = require('../ui');
const { t } = require('../emojis');
const modlimit = require('../security/modlimit');
const { isMod, isSenior, canAct, parseDuration, fmtDur, who, clip } = require('../util');

const user = (b, d = 'User') => b.addUserOption((o) => o.setName('user').setDescription(d).setRequired(true));
const reason = (b, req = false) => b.addStringOption((o) => o.setName('reason').setDescription('Reason').setRequired(req).setMaxLength(400));

/** permission + hierarchy gate. returns {target(user), member} or null (already replied) */
async function gate(i, senior = false, needMember = true, limit = null) {
  if (!(senior ? isSenior(i.member) : isMod(i.member))) { await i.reply(quick('You do not have permission to use this command.')); return null; }
  const u = i.options.getUser('user');
  const member = await i.guild.members.fetch(u.id).catch(() => null);
  if (member && !canAct(i.member, member)) { await i.reply(quick('You cannot act on that user (hierarchy / protected).')); return null; }
  if (needMember && !member) { await i.reply(quick('That user is not in the server.')); return null; }
  if (limit && !(await modlimit.consume(i, limit.key, limit.weight))) return null;
  return { u, member };
}

const commands = [
  {
    data: reason(user(new SlashCommandBuilder().setName('warn').setDescription('Warn a user (no strike)')), true),
    async execute(i) {
      const g = await gate(i, false, false); if (!g) return;
      await moderation.warn(i.guild, g.u, i.options.getString('reason'), i.user.id);
      return i.reply(quick(`${t('check', `Warned <@${g.u.id}>.`)}`));
    },
  },
  {
    data: reason(user(new SlashCommandBuilder().setName('strike').setDescription('Give a user strike(s)')), true)
      .addIntegerOption((o) => o.setName('amount').setDescription('How many (default 1)').setMinValue(1).setMaxValue(5)),
    async execute(i) {
      const g = await gate(i, false, false, { key: 'strike', weight: i.options.getInteger('amount') ?? 1 }); if (!g) return;
      const r = await moderation.addStrike(i.guild, g.u, i.options.getInteger('amount') ?? 1, i.options.getString('reason'), i.user.id);
      return i.reply(quick(`${t('check', `<@${g.u.id}> now has **${r.after}/15** strikes.`)}${r.actionText ? `\n**Action:** ${r.actionText}` : ''}`));
    },
  },
  {
    data: reason(user(new SlashCommandBuilder().setName('removestrike').setDescription('Remove strike(s) from a user'))
      .addIntegerOption((o) => o.setName('amount').setDescription('How many (default 1)').setMinValue(1).setMaxValue(15))),
    async execute(i) {
      const g = await gate(i, false, false); if (!g) return;
      const after = await moderation.removeStrike(i.guild, g.u, i.options.getInteger('amount') ?? 1, i.options.getString('reason') || 'No reason', i.user.id);
      return i.reply(quick(`${t('check', `<@${g.u.id}> now has **${after}/15** strikes.`)}`));
    },
  },
  {
    data: reason(user(new SlashCommandBuilder().setName('mute').setDescription('Time out a user'))
      .addStringOption((o) => o.setName('duration').setDescription('e.g. 10m, 2h, 1d').setRequired(true)), true),
    async execute(i) {
      const g = await gate(i, false, true, { key: 'mute' }); if (!g) return;
      const ms = parseDuration(i.options.getString('duration'));
      if (!ms || ms > 28 * 86400000) return i.reply(quick('Duration must be between 1s and 28d (e.g. `30m`, `2h`).'));
      if (!g.member.moderatable) return i.reply(quick('I cannot time out that user.'));
      const why = i.options.getString('reason');
      await g.member.timeout(ms, why);
      moderation.record(g.u.id, { type: 'mute', reason: `${why} (${fmtDur(ms)})`, mod: i.user.id });
      await moderation.dm(g.u, `You were muted in **${i.guild.name}** for ${fmtDur(ms)}.\nReason: ${why}`);
      await moderation.logMod(i.client, 'User muted', `**User:** <@${g.u.id}>\n**By:** <@${i.user.id}>\n**Duration:** ${fmtDur(ms)}\n**Reason:** ${why}`);
      return i.reply(quick(`${t('check', `Muted <@${g.u.id}> for ${fmtDur(ms)}.`)}`));
    },
  },
  {
    data: reason(user(new SlashCommandBuilder().setName('unmute').setDescription('Remove a timeout'))),
    async execute(i) {
      const g = await gate(i); if (!g) return;
      await g.member.timeout(null, i.options.getString('reason') || 'Unmuted');
      moderation.record(g.u.id, { type: 'unmute', reason: i.options.getString('reason') || 'Unmuted', mod: i.user.id });
      await moderation.logMod(i.client, 'User unmuted', `**User:** <@${g.u.id}>\n**By:** <@${i.user.id}>`);
      return i.reply(quick(`${t('check', `Unmuted <@${g.u.id}>.`)}`));
    },
  },
  {
    data: reason(user(new SlashCommandBuilder().setName('kick').setDescription('Kick a user')), true),
    async execute(i) {
      const g = await gate(i, true, true, { key: 'kick' }); if (!g) return;
      if (!g.member.kickable) return i.reply(quick('I cannot kick that user.'));
      const why = i.options.getString('reason');
      await moderation.dm(g.u, `You were kicked from **${i.guild.name}**.\nReason: ${why}`);
      await g.member.kick(why);
      moderation.record(g.u.id, { type: 'kick', reason: why, mod: i.user.id });
      await moderation.logMod(i.client, 'User kicked', `**User:** <@${g.u.id}> (${g.u.tag})\n**By:** <@${i.user.id}>\n**Reason:** ${why}`);
      return i.reply(quick(`${t('check', `Kicked **${g.u.tag}**.`)}`));
    },
  },
  {
    data: reason(user(new SlashCommandBuilder().setName('ban').setDescription('Ban a user')), true)
      .addIntegerOption((o) => o.setName('delete_days').setDescription('Delete message history (days)').setMinValue(0).setMaxValue(7)),
    async execute(i) {
      const g = await gate(i, true, false, { key: 'ban' }); if (!g) return;
      const why = i.options.getString('reason');
      await moderation.dm(g.u, `You were banned from **${i.guild.name}**.\nReason: ${why}`);
      await i.guild.members.ban(g.u.id, { reason: why, deleteMessageSeconds: (i.options.getInteger('delete_days') ?? 0) * 86400 });
      moderation.record(g.u.id, { type: 'ban', reason: why, mod: i.user.id });
      await moderation.logMod(i.client, 'User banned', `**User:** <@${g.u.id}> (${g.u.tag})\n**By:** <@${i.user.id}>\n**Reason:** ${why}`);
      return i.reply(quick(`${t('check', `Banned **${g.u.tag}**.`)}`));
    },
  },
  {
    data: reason(new SlashCommandBuilder().setName('unban').setDescription('Unban a user by ID')
      .addStringOption((o) => o.setName('user_id').setDescription('User ID').setRequired(true))),
    async execute(i) {
      if (!isSenior(i.member)) return i.reply(quick('You do not have permission to use this command.'));
      const id = i.options.getString('user_id').trim();
      try { await i.guild.members.unban(id, i.options.getString('reason') || 'Unbanned'); } catch { return i.reply(quick('That user is not banned (or the ID is invalid).')); }
      delete store.data.tempbans[id]; store.save();
      moderation.record(id, { type: 'unban', reason: i.options.getString('reason') || 'Unbanned', mod: i.user.id });
      await moderation.logMod(i.client, 'User unbanned', `**User:** <@${id}>\n**By:** <@${i.user.id}>`);
      return i.reply(quick(`${t('check', `Unbanned <@${id}>.`)}`));
    },
  },
  {
    data: user(new SlashCommandBuilder().setName('history').setDescription('View a user\'s moderation history')),
    async execute(i) {
      if (!isMod(i.member)) return i.reply(quick('You do not have permission to use this command.'));
      const u = i.options.getUser('user');
      const h = store.data.history[u.id] || [];
      const lines = h.slice(-15).reverse().map((e) => `<t:${Math.floor(e.ts / 1000)}:d> **${e.type}**${e.amount ? ` x${e.amount}` : ''} - ${clip(e.reason, 90)} (${who(e.mod)})`);
      const jailed = store.data.jailed[u.id];
      return i.reply(quick(
        `## ${t('mod', `Moderation history - ${u.username}`)}\n**Strikes:** ${moderation.strikesOf(u.id)}/15 | **Entries:** ${h.length}${jailed ? ' | **IN PRISON**' : ''}\n\n${lines.join('\n') || 'No history.'}`.slice(0, 3800),
      ));
    },
  },
];

module.exports = { commands };
