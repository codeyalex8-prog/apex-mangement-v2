const { SlashCommandBuilder, ActivityType, MessageFlags } = require('discord.js');
const config = require('../config');
const store = require('../store');
const restore = require('../security/restore');
const { e, t } = require('../emojis');
const { quick } = require('../ui');
const { isOwner } = require('../util');
const { log } = require('../logs');

const ACT = { playing: ActivityType.Playing, watching: ActivityType.Watching, listening: ActivityType.Listening, competing: ActivityType.Competing };

function applyPresence(client) {
  const p = store.data.settings.presence;
  client.user.setPresence({
    status: p.status,
    activities: p.activity ? [{ name: p.activity, type: ACT[p.type] ?? ActivityType.Playing }] : [],
  });
}

/** PANIC: lockdown + high alert + close every service, with an alert to the owners */
async function panic(client, guild, by) {
  const s = store.data.settings;
  s.level = 'high'; s.antinuke = true; s.automod = true;
  store.save();
  let n = 0;
  if (!s.lockdown) n = await restore.setLockdown(guild, true);
  await log(client, 'alerts', 'PANIC MODE ACTIVATED', `Triggered by <@${by}>.\n**High Alert** on, **${n}** channels locked.`, { icon: 'alert', ping: true });
  return n;
}

const denied = (i) => i.reply(quick('Only the owner can use this command.'));

module.exports = {
  applyPresence,
  commands: [
    {
      data: new SlashCommandBuilder().setName('panic').setDescription('Emergency: lock the server and set High Alert (owner only)'),
      async execute(i) {
        if (!isOwner(i.user.id, i.guild)) return denied(i);
        await i.deferReply({ flags: MessageFlags.Ephemeral });
        const n = await panic(i.client, i.guild, i.user.id);
        return i.editReply(`${t('alert', 'Panic mode on.')} ${n} channels locked, High Alert set, all services closed. Undo with \`/lockdown off\` and \`/status\`.`);
      },
    },
    {
      data: new SlashCommandBuilder().setName('lockdown').setDescription('Lock or unlock the whole server (owner only)')
        .addStringOption((o) => o.setName('state').setDescription('on or off').setRequired(true).addChoices({ name: 'On', value: 'on' }, { name: 'Off', value: 'off' })),
      async execute(i) {
        if (!isOwner(i.user.id, i.guild)) return denied(i);
        const on = i.options.getString('state') === 'on';
        await i.deferReply({ flags: MessageFlags.Ephemeral });
        const n = await restore.setLockdown(i.guild, on);
        await log(i.client, 'alerts', on ? 'SERVER LOCKDOWN ENABLED' : 'Lockdown lifted', `${n} channels ${on ? 'locked' : 'unlocked'} by <@${i.user.id}>`, { icon: 'alert', ping: on });
        return i.editReply(`Lockdown **${on ? 'on' : 'off'}** - ${n} channels ${on ? 'locked' : 'unlocked'}.`);
      },
    },
    {
      data: new SlashCommandBuilder().setName('fixraid').setDescription('Restore channels / roles deleted by a raid or nuke (owner only)'),
      async execute(i) {
        if (!isOwner(i.user.id, i.guild)) return denied(i);
        await i.deferReply({ flags: MessageFlags.Ephemeral });
        const r = await restore.restoreDeleted(i.guild);
        await log(i.client, 'alerts', 'Fix Raid executed', `Restored **${r.channels}** channels, **${r.roles}** roles, re-added **${r.members}** role members${r.failed ? ` (${r.failed} failed)` : ''}.\nBy <@${i.user.id}>`, { icon: 'shield' });
        return i.editReply(`${e('check')} Restored **${r.channels}** channels and **${r.roles}** roles (${r.members} members re-added)${r.failed ? `, ${r.failed} failed` : ''}.\n-# Message history can't be restored - only the structure.`);
      },
    },
    {
      data: new SlashCommandBuilder().setName('securitylevel').setDescription('Set the anti-nuke security level (owner only)')
        .addStringOption((o) => o.setName('level').setDescription('Security level').setRequired(true)
          .addChoices(...Object.entries(config.securityLevels).map(([value, l]) => ({ name: l.name, value })))),
      async execute(i) {
        if (!isOwner(i.user.id, i.guild)) return denied(i);
        store.data.settings.level = i.options.getString('level'); store.save();
        await log(i.client, 'alerts', 'Security level changed', `Now **${config.securityLevels[store.data.settings.level].name}** (by <@${i.user.id}>)`, { icon: 'alert' });
        return i.reply(quick(`Security level set to **${config.securityLevels[store.data.settings.level].name}**.`));
      },
    },
  ],
};
