const { SlashCommandBuilder, PermissionFlagsBits, MessageFlags } = require('discord.js');
const store = require('../store');
const v = require('../verification');
const { t } = require('../emojis');
const { quick, isStaff } = require('../ui');
const { isOwner, isMod } = require('../util');

const guard = (i) => (isOwner(i.user.id, i.guild) || i.member.permissions.has('ManageGuild'));

module.exports = {
  commands: [
    {
      data: new SlashCommandBuilder().setName('setupverification').setDescription('Create Verified / Unverified roles, the #verify channel and the panel')
        .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
        .addBooleanOption((o) => o.setName('existing').setDescription('Give current members the Verified role so they are not locked out (default: yes)')),
      async execute(i) {
        if (!guard(i)) return i.reply(quick('Managers only.'));
        await i.deferReply({ flags: MessageFlags.Ephemeral });
        await i.guild.members.fetch().catch(() => {});
        const r = await v.setup(i.guild, { existing: i.options.getBoolean('existing') ?? true });
        const g = await v.groupInfo();
        return i.editReply(`**Verification setup complete.**\nCreated: ${r.made.join(', ') || 'nothing new (already set up)'}\nHid **${r.hidden}** channels from <@&${r.un.id}>.\nGave <@&${r.ver.id}> to **${r.granted}** existing members.\nVerify channel: <#${r.ch.id}>\n**Roblox group:** ${g ? `${g.name} (${g.memberCount} members) - verification checks this group` : `COULD NOT LOAD group ${require('../config').robloxGroupId} - set ROBLOX_GROUP_ID in .env to the numeric group ID`}\n-# New members get **Unverified** automatically. Make sure my role is above both roles, and drag **Unverified** below any role that grants channel access.`);
      },
    },
    {
      data: new SlashCommandBuilder().setName('forceverify').setDescription('Manually verify a member (staff, e.g. if Roblox is down)')
        .addUserOption((o) => o.setName('user').setDescription('Member').setRequired(true))
        .addStringOption((o) => o.setName('roblox').setDescription('Roblox username to record / use as nickname')),
      async execute(i) {
        if (!isMod(i.member)) return i.reply(quick('Mods only.'));
        if (!v.ready()) return i.reply(quick('Run `/setupverification` first.'));
        const m = await i.guild.members.fetch(i.options.getUser('user').id).catch(() => null);
        if (!m) return i.reply(quick('Member not found.'));
        const name = i.options.getString('roblox') || m.user.username;
        await v.grant(i.guild, m, { id: `manual-${m.id}`, name }, `manual (by ${i.user.tag})`);
        return i.reply(quick(`${t('check', `<@${m.id}> was verified manually.`)}`, false));
      },
    },
    {
      data: new SlashCommandBuilder().setName('unverify').setDescription('Remove a member\'s verification (staff)')
        .addUserOption((o) => o.setName('user').setDescription('Member').setRequired(true)),
      async execute(i) {
        if (!isMod(i.member)) return i.reply(quick('Mods only.'));
        const m = await i.guild.members.fetch(i.options.getUser('user').id).catch(() => null);
        if (!m) return i.reply(quick('Member not found.'));
        const c = v.cfg();
        await m.roles.remove(c.verifiedId).catch(() => {});
        await m.roles.add(c.unverifiedId).catch(() => {});
        delete store.data.verified[m.id]; store.save();
        return i.reply(quick(`${t('check', `<@${m.id}> is now unverified and must verify again.`)}`, false));
      },
    },
    {
      data: new SlashCommandBuilder().setName('robloxinfo').setDescription('See which Roblox account a member verified with (staff)')
        .addUserOption((o) => o.setName('user').setDescription('Member').setRequired(true)),
      async execute(i) {
        if (!isStaff(i.member)) return i.reply(quick('Staff only.'));
        const u = i.options.getUser('user');
        const rec = store.data.verified[u.id];
        if (!rec) return i.reply(quick(`<@${u.id}> has not verified through the bot.`));
        const link = /^\d+$/.test(rec.robloxId) ? `[profile](https://www.roblox.com/users/${rec.robloxId}/profile)` : 'manual';
        return i.reply({ ...quick(`## ${t('shield', 'Roblox account')}\n**Discord:** <@${u.id}>\n**Roblox:** ${rec.robloxName} (${link})\n**Verified:** <t:${Math.floor(rec.at / 1000)}:R> via ${rec.by}`), allowedMentions: { parse: [] } });
      },
    },
    {
      data: new SlashCommandBuilder().setName('verifystats').setDescription('Verification statistics (staff)'),
      async execute(i) {
        if (!isStaff(i.member)) return i.reply(quick('Staff only.'));
        const c = v.cfg();
        const total = Object.keys(store.data.verified).length;
        const week = Object.values(store.data.verified).filter((x) => Date.now() - x.at < 7 * 86400e3).length;
        const pending = c.unverifiedId ? i.guild.roles.cache.get(c.unverifiedId)?.members.size ?? 0 : 0;
        return i.reply(quick(`## ${t('shield', 'Verification stats')}\n**Verified members:** ${total}\n**Verified this week:** ${week}\n**Waiting to verify:** ${pending}`));
      },
    },
  ],
};
