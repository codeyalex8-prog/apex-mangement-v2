const { SlashCommandBuilder } = require('discord.js');
const prison = require('../prison');
const { quick } = require('../ui');
const { t } = require('../emojis');
const { isOwner } = require('../util');

const denied = (i) => i.reply(quick('Only the owner can use this command.'));

module.exports = {
  commands: [
    {
      data: new SlashCommandBuilder().setName('jail').setDescription('Put a user in prison (owner only)')
        .addUserOption((o) => o.setName('user').setDescription('User').setRequired(true))
        .addStringOption((o) => o.setName('reason').setDescription('Reason (shown in their appeal)').setRequired(true).setMaxLength(500))
        .addAttachmentOption((o) => o.setName('proof').setDescription('Proof / screenshot (shown in their appeal)')),
      async execute(i) {
        if (!isOwner(i.user.id, i.guild)) return denied(i);
        await i.deferReply({ flags: 64 });
        const u = i.options.getUser('user');
        const proof = i.options.getAttachment('proof');
        const res = await prison.jail(i.guild, u.id, { reason: i.options.getString('reason'), evidence: { attachments: proof ? [proof.url] : [] }, by: i.user.id });
        return i.editReply(res.ok ? `Imprisoned <@${u.id}> - ${res.roles} roles removed${res.stripped ? '' : ' (FAILED to strip - move my role higher)'}.` : res.error);
      },
    },
    {
      data: new SlashCommandBuilder().setName('unjail').setDescription('Release a user from prison and restore their roles (owner only)')
        .addUserOption((o) => o.setName('user').setDescription('User').setRequired(true)),
      async execute(i) {
        if (!isOwner(i.user.id, i.guild)) return denied(i);
        await i.deferReply({ flags: 64 });
        const u = i.options.getUser('user');
        const res = await prison.unjail(i.guild, u.id, i.user.id);
        return i.editReply(res.ok ? `Released <@${u.id}> - ${res.restored} roles restored.` : res.error);
      },
    },
  ],
};
