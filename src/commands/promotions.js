const { SlashCommandBuilder, MessageFlags } = require('discord.js');
const config = require('../config');
const store = require('../store');
const { t } = require('../emojis');
const { txt, sep, makePanel, quick } = require('../ui');
const { log } = require('../logs');
const { clip, isOwner } = require('../util');
const sm = require('../staffmgmt');

const EPH = MessageFlags.Ephemeral;
const NOPING = { allowedMentions: { parse: [] } };

const card = (title, lines) => makePanel((c) => {
  c.addTextDisplayComponents(txt(`## ${title}`));
  c.addSeparatorComponents(sep());
  c.addTextDisplayComponents(txt(lines.join('\n')));
}, { bannerFile: 'promotion.png' });

/** roles this promoter is ALLOWED to hand out: below their own highest role (owners: all) */
const allowedRoles = (guild, promoter) => sm.ladder(guild).filter((r) => isOwner(promoter.id, guild) || r.position < promoter.roles.highest.position);

async function autocomplete(i) {
  try {
    const q = i.options.getFocused().toLowerCase();
    const m = i.member || await i.guild.members.fetch(i.user.id);
    if (!sm.canPromote(m)) return await i.respond([]);
    const uid = i.options.get('user')?.value;
    const target = uid ? (i.guild.members.cache.get(uid) || await i.guild.members.fetch(uid).catch(() => null)) : null;
    const owner = isOwner(i.user.id, i.guild);
    const mine = m.roles.highest.position;
    let roles = sm.ladder(i.guild).filter((r) => owner || r.position < mine);
    // demote: only roles the target actually has. promote: roles they don't have yet (execute() checks it is really a promotion)
    if (i.commandName === 'demote') roles = roles.filter((r) => target?.roles.cache.has(r.id));
    else if (target) roles = roles.filter((r) => !target.roles.cache.has(r.id));
    const out = roles.filter((r) => r.name.toLowerCase().includes(q)).sort((a, b) => b.position - a.position).slice(0, 25).map((r) => ({ name: r.name.slice(0, 100), value: r.id }));
    return await i.respond(out);
  } catch (e) { console.error('[promote autocomplete]', e); return i.respond([]).catch(() => {}); }
}

async function resolve(i, needRole = true) {
  if (!sm.canPromote(i.member)) return { err: 'You are not allowed to use staff management commands.' };
  const user = i.options.getUser('user');
  const member = await i.guild.members.fetch(user.id).catch(() => null);
  if (!member) return { err: 'That user is not in the server.' };
  if (user.bot) return { err: 'You cannot do that to a bot.' };
  if (user.id === i.user.id) return { err: 'You cannot promote or demote yourself.' };
  const role = i.guild.roles.cache.get(i.options.getString('role'));
  if (needRole && (!role || !sm.ladder(i.guild).some((r) => r.id === role.id))) return { err: 'Pick a role from the list - only promotion roles set in .env can be used.' };
  const owner = isOwner(i.user.id, i.guild);
  if (!owner && member.roles.highest.position >= i.member.roles.highest.position) return { err: 'You cannot manage someone with the same or a higher role than you.' };
  if (!owner && role && role.position >= i.member.roles.highest.position) return { err: 'You cannot give or remove a role that is the same as or above your own highest role.' };
  if (role && (role.managed || role.position >= i.guild.members.me.roles.highest.position)) return { err: `I can't manage <@&${role.id}> - move my role above it.` };
  return { user, member, role };
}

module.exports = {
  commands: [
    {
      data: new SlashCommandBuilder().setName('promote').setDescription('Promote a staff member to a higher rank')
        .addUserOption((o) => o.setName('user').setDescription('Staff member').setRequired(true))
        .addStringOption((o) => o.setName('role').setDescription('New rank').setRequired(true).setAutocomplete(true))
        .addStringOption((o) => o.setName('reason').setDescription('Reason / notes').setMaxLength(500))
        .addBooleanOption((o) => o.setName('keep_old').setDescription('Keep their old rank roles (default: remove them)')),
      autocomplete,
      async execute(i) {
        const r = await resolve(i); if (r.err) return i.reply({ ...quick(r.err), flags: EPH });
        const { user, member, role } = r;
        if (member.roles.cache.has(role.id)) return i.reply({ ...quick('They already have that role.'), flags: EPH });
        const cur = sm.currentRank(i.guild, member);
        if (cur && role.position <= cur.position) return i.reply({ ...quick(`That is not a promotion - they are already <@&${cur.id}> or higher.`), flags: EPH });
        await i.deferReply({ flags: EPH });
        const reason = i.options.getString('reason') || 'No reason provided';
        try {
          await member.roles.add(role, `Promoted by ${i.user.tag}: ${reason}`);
          if (!i.options.getBoolean('keep_old')) {
            const old = sm.ladder(i.guild).filter((x) => x.id !== role.id && x.position < role.position && member.roles.cache.has(x.id) && x.position < i.guild.members.me.roles.highest.position);
            if (old.length) await member.roles.remove(old, 'Replaced by promotion').catch(() => {});
          }
        } catch (e) { return i.editReply({ ...quick(`Failed: ${e.message}`) }); }
        sm.rec('promotions', user.id, { roleId: role.id, from: cur?.id || null, by: i.user.id, reason });
        const lines = [`**Staff member:** <@${user.id}>`, `**New rank:** <@&${role.id}>`, ...(cur ? [`**Previous rank:** <@&${cur.id}>`] : []), `**Promoted by:** <@${i.user.id}>`, `**Notes:** ${clip(reason, 500)}`, `**Date:** <t:${Math.floor(Date.now() / 1000)}:F>`];
        const dest = config.channels.promotions || config.channels.mod;
        if (dest) { const ch = await i.client.channels.fetch(dest).catch(() => null); await ch?.send({ ...card(`${t('star', 'Staff Promotion')}`, [`<@${user.id}>`, ...lines]), allowedMentions: { users: [user.id] } }).catch((e) => console.error('[post failed]', e.message)); }
        await user.send(card(`${t('star', `Congratulations - ${config.brand.name}`)}`, lines)).catch(() => {});
        await log(i.client, 'mod', 'Staff promoted', `**User:** <@${user.id}> -> <@&${role.id}>\n**By:** <@${i.user.id}>\n**Reason:** ${clip(reason, 400)}`, { icon: 'badge' });
        return i.editReply({ ...quick(`${t('check', `Promoted <@${user.id}> to <@&${role.id}>.`)}`), ...NOPING });
      },
    },
    {
      data: new SlashCommandBuilder().setName('demote').setDescription('Remove a rank from a staff member')
        .addUserOption((o) => o.setName('user').setDescription('Staff member').setRequired(true))
        .addStringOption((o) => o.setName('role').setDescription('Rank to remove').setRequired(true).setAutocomplete(true))
        .addStringOption((o) => o.setName('reason').setDescription('Reason').setRequired(true).setMaxLength(500)),
      autocomplete,
      async execute(i) {
        const r = await resolve(i); if (r.err) return i.reply({ ...quick(r.err), flags: EPH });
        const { user, member, role } = r;
        if (!member.roles.cache.has(role.id)) return i.reply({ ...quick('They do not have that role.'), flags: EPH });
        await i.deferReply({ flags: EPH });
        const reason = i.options.getString('reason');
        try { await member.roles.remove(role, `Demoted by ${i.user.tag}: ${reason}`); } catch (e) { return i.editReply({ ...quick(`Failed: ${e.message}`) }); }
        sm.rec('promotions', user.id, { roleId: role.id, demoted: true, by: i.user.id, reason });
        const lines = [`**Staff member:** <@${user.id}>`, `**Rank removed:** <@&${role.id}>`, `**By:** <@${i.user.id}>`, `**Reason:** ${clip(reason, 500)}`, `**Date:** <t:${Math.floor(Date.now() / 1000)}:F>`];
        const dest = config.channels.promotions || config.channels.mod;
        if (dest) { const ch = await i.client.channels.fetch(dest).catch(() => null); await ch?.send({ ...card(`${t('alert', 'Staff Demotion')}`, lines), allowedMentions: { parse: [] } }).catch(() => {}); }
        await log(i.client, 'mod', 'Staff demoted', `**User:** <@${user.id}> lost <@&${role.id}>\n**By:** <@${i.user.id}>\n**Reason:** ${clip(reason, 400)}`, { icon: 'badge' });
        return i.editReply({ ...quick(`${t('check', `Removed <@&${role.id}> from <@${user.id}>.`)}`), ...NOPING });
      },
    },
    {
      data: new SlashCommandBuilder().setName('staffhistory').setDescription('Infractions and promotions of a staff member')
        .addUserOption((o) => o.setName('user').setDescription('Staff member (default: you)')),
      async execute(i) {
        const u = i.options.getUser('user') || i.user;
        if (u.id !== i.user.id && !sm.canInfract(i.member) && !sm.canPromote(i.member)) return i.reply({ ...quick('You can only view your own history.'), flags: EPH });
        const inf = (store.data.infractions?.[u.id] || []).slice(-8).reverse().map((x) => `- \`${x.id}\` **${x.label}**${x.revoked ? ' (revoked)' : ''} - ${clip(x.reason, 80)} - <t:${Math.floor(x.at / 1000)}:d>`).join('\n') || 'None.';
        const pro = (store.data.promotions?.[u.id] || []).slice(-8).reverse().map((x) => `- ${x.demoted ? 'Demoted from' : 'Promoted to'} <@&${x.roleId}> - <t:${Math.floor(x.at / 1000)}:d>`).join('\n') || 'None.';
        return i.reply({ ...quick(`## ${t('badge', `Staff history - ${u.displayName}`)}\n**Infractions**\n${inf}\n\n**Promotions**\n${pro}`), flags: EPH, ...NOPING });
      },
    },
  ],
};
