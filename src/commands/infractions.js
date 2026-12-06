const { SlashCommandBuilder, MessageFlags } = require('discord.js');
const config = require('../config');
const store = require('../store');
const { t } = require('../emojis');
const { txt, sep, makePanel, quick } = require('../ui');
const { log } = require('../logs');
const { clip, ids, isOwner } = require('../util');
const sm = require('../staffmgmt');

const EPH = MessageFlags.Ephemeral;
const NOPING = { allowedMentions: { parse: [] } };
const types = config.infractionTypes;

/** the role the type hands out, or null when it is not set in .env */
const roleFor = (guild, key) => (types[key].roleId && guild.roles.cache.get(types[key].roleId)) || null;

/** panel posted in the infraction channel + sent to the member (infraction.png on top, footer on bottom) */
const card = (title, lines) => makePanel((c) => {
  c.addTextDisplayComponents(txt(`## ${title}`));
  c.addSeparatorComponents(sep());
  c.addTextDisplayComponents(txt(lines.join('\n')));
}, { bannerFile: 'infraction.png' });

async function applyRoles(guild, member, key, reason) {
  const info = types[key], notes = [];
  const botMember = guild.members.me;
  const manageable = (r) => r && !r.managed && r.id !== guild.id && r.position < botMember.roles.highest.position;
  const newRole = roleFor(guild, key);

  if (info.strip) {
    // terminated / blacklisted: remove every role except the member role (+ unremovable ones), then add the new role
    const keep = new Set(ids(config.roles.member));
    const toRemove = member.roles.cache.filter((r) => r.id !== guild.id && !r.managed && !keep.has(r.id) && r.id !== newRole?.id);
    const removable = toRemove.filter(manageable);
    const saved = toRemove.map((r) => r.id);
    try { if (removable.size) await member.roles.remove([...removable.keys()], `Infraction: ${info.label} - ${reason}`); }
    catch (e) { notes.push(`Could not strip roles: ${e.message}`); }
    if (removable.size < toRemove.size) notes.push(`${toRemove.size - removable.size} role(s) are above my role and were not removed - move my role higher.`);
    for (const mid of keep) { const mr = guild.roles.cache.get(mid); if (mr && !member.roles.cache.has(mid) && manageable(mr)) await member.roles.add(mr, 'Keep member role').catch(() => {}); }
    notes.saved = saved;
  } else if (newRole) {
    // escalating within a family (Strike 1 -> Strike 2) swaps the lower role out
    const lower = Object.entries(types).filter(([k, v]) => k !== key && v.family === info.family && v.level < info.level).map(([k]) => roleFor(guild, k)).filter(Boolean);
    const rm = lower.filter((r) => member.roles.cache.has(r.id) && manageable(r));
    if (rm.length) await member.roles.remove(rm, `Escalated to ${info.label}`).catch(() => {});
  }

  if (newRole) {
    if (!manageable(newRole)) notes.push(`I can't give <@&${newRole.id}> - move my role above it.`);
    else await member.roles.add(newRole, `Infraction: ${info.label} - ${reason}`).catch((e) => notes.push(`Could not add role: ${e.message}`));
  } else notes.push(`No role is set in .env for **${info.label}** - the infraction was logged but no role was given.`);
  return notes;
}

module.exports = {
  commands: [
    {
      data: new SlashCommandBuilder().setName('infract').setDescription('Give a staff member an infraction (strike, warning, termination...)')
        .addUserOption((o) => o.setName('user').setDescription('Staff member').setRequired(true))
        .addStringOption((o) => o.setName('type').setDescription('Infraction type').setRequired(true)
          .addChoices(...Object.entries(types).map(([value, v]) => ({ name: v.label, value }))))
        .addStringOption((o) => o.setName('reason').setDescription('Reason').setRequired(true).setMaxLength(800))
        .addAttachmentOption((o) => o.setName('evidence').setDescription('Optional evidence (image)')),
      async execute(i) {
        const key = i.options.getString('type');
        if (!types[key]) return i.reply({ ...quick('Unknown infraction type.'), flags: EPH });
        if (!sm.canInfract(i.member)) return i.reply({ ...quick('You are not allowed to issue infractions.'), flags: EPH });
        if (types[key].strip && !sm.canInfractSevere(i.member)) return i.reply({ ...quick(`Only management can issue **${types[key].label}**.`), flags: EPH });

        const user = i.options.getUser('user');
        const member = await i.guild.members.fetch(user.id).catch(() => null);
        if (!member) return i.reply({ ...quick('That user is not in the server.'), flags: EPH });
        if (user.bot) return i.reply({ ...quick('You cannot infract a bot.'), flags: EPH });
        if (user.id === i.user.id) return i.reply({ ...quick('You cannot infract yourself.'), flags: EPH });
        if (isOwner(user.id, i.guild)) return i.reply({ ...quick('Owners cannot be infracted.'), flags: EPH });
        // hierarchy: you can only infract someone whose highest role is BELOW yours
        if (!isOwner(i.user.id, i.guild) && member.roles.highest.position >= i.member.roles.highest.position)
          return i.reply({ ...quick('You cannot infract someone with the same or a higher role than you.'), flags: EPH });

        await i.deferReply({ flags: EPH });
        const reason = i.options.getString('reason');
        const ev = i.options.getAttachment('evidence');
        const notes = await applyRoles(i.guild, member, key, reason);
        const id = sm.rec('infractions', user.id, { type: key, label: types[key].label, reason, by: i.user.id, evidence: ev?.url || null, savedRoles: notes.saved || [] });

        const lines = [
          `**Staff member:** <@${user.id}>`, `**Infraction:** ${types[key].label}`, `**Issued by:** <@${i.user.id}>`,
          `**Reason:** ${clip(reason, 800)}`, `**Date:** <t:${Math.floor(Date.now() / 1000)}:F>`, `**ID:** \`${id}\``,
          ...(types[key].strip ? ['\n-# All staff roles have been removed.'] : []),
        ];
        const dest = config.channels.infractions || config.channels.mod;
        if (!dest) notes.push('No INFRACTION_CHANNEL_ID / MOD_LOG_CHANNEL_ID set in .env - nothing was posted.');
        if (dest) { const ch = await i.client.channels.fetch(dest).catch(() => null); await ch?.send({ ...card(`${t('shield', 'Staff Infraction')}`, [`<@${user.id}>`, ...lines]), allowedMentions: { users: [user.id] } }).catch((e) => console.error('[post failed]', e.message)); }
        await user.send(card(`${t('shield', `You received an infraction - ${config.brand.name}`)}`, lines)).catch(() => {});
        await log(i.client, 'mod', 'Infraction issued', `**User:** <@${user.id}>\n**Type:** ${types[key].label}\n**By:** <@${i.user.id}>\n**Reason:** ${clip(reason, 500)}`, { icon: 'mod' });
        return i.editReply({ ...quick(`${t('check', `**${types[key].label}** given to <@${user.id}>.`)}${notes.length ? `\n${notes.map((n) => `- ${n}`).join('\n')}` : ''}\n-# ID \`${id}\``), ...NOPING });
      },
    },
    {
      data: new SlashCommandBuilder().setName('revokeinfraction').setDescription('Revoke an infraction by its ID and remove its role')
        .addUserOption((o) => o.setName('user').setDescription('Staff member').setRequired(true))
        .addStringOption((o) => o.setName('id').setDescription('Infraction ID (see /staffhistory)').setRequired(true)),
      async execute(i) {
        if (!sm.canInfractSevere(i.member)) return i.reply({ ...quick('Only management can revoke infractions.'), flags: EPH });
        const user = i.options.getUser('user');
        const list = store.data.infractions?.[user.id] || [];
        const x = list.find((e) => e.id === i.options.getString('id').trim() && !e.revoked);
        if (!x) return i.reply({ ...quick('No active infraction with that ID for this user.'), flags: EPH });
        if (user.id === i.user.id && !isOwner(i.user.id, i.guild)) return i.reply({ ...quick('You cannot revoke your own infraction.'), flags: EPH });
        x.revoked = { by: i.user.id, at: Date.now() }; store.save();
        const member = await i.guild.members.fetch(user.id).catch(() => null);
        const role = member && roleFor(i.guild, x.type);
        if (member && role) await member.roles.remove(role, `Infraction ${x.id} revoked`).catch(() => {});
        // restore stripped roles after a revoked termination / blacklist
        let restored = 0;
        if (member && types[x.type]?.strip) for (const rid of x.savedRoles || []) { const r = i.guild.roles.cache.get(rid); if (r && !r.managed && r.position < i.guild.members.me.roles.highest.position) { await member.roles.add(r).catch(() => {}); restored++; } }
        await log(i.client, 'mod', 'Infraction revoked', `**User:** <@${user.id}>\n**Type:** ${x.label}\n**By:** <@${i.user.id}>`, { icon: 'mod' });
        return i.reply({ ...quick(`${t('check', `Revoked **${x.label}** for <@${user.id}>.`)}${restored ? ` Restored ${restored} role(s).` : ''}`, false), ...NOPING });
      },
    },
  ],
};
