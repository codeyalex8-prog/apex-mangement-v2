const { SlashCommandBuilder, PermissionFlagsBits: P } = require('discord.js');
const store = require('../store');
const { quick, isStaff } = require('../ui');
const { t } = require('../emojis');

module.exports = {
  data: new SlashCommandBuilder().setName('ticket').setDescription('Ticket tools (staff)')
    .addSubcommand((s) => s.setName('add').setDescription('Add a user to this ticket').addUserOption((o) => o.setName('user').setDescription('User').setRequired(true)))
    .addSubcommand((s) => s.setName('remove').setDescription('Remove a user from this ticket').addUserOption((o) => o.setName('user').setDescription('User').setRequired(true)))
    .addSubcommand((s) => s.setName('rename').setDescription('Rename this ticket').addStringOption((o) => o.setName('name').setDescription('New name').setRequired(true).setMaxLength(60))),

  async execute(i) {
    const tk = store.data.tickets[i.channelId];
    if (!tk || tk.status !== 'open') return i.reply(quick('This is not an open ticket.'));
    if (!isStaff(i.member)) return i.reply(quick('Staff only.'));
    const sub = i.options.getSubcommand();
    if (sub === 'rename') {
      await i.channel.setName(i.options.getString('name').toLowerCase().replace(/[^a-z0-9-_]/g, '-'));
      return i.reply(quick(`${t('check', 'Ticket renamed.')}`, false));
    }
    const u = i.options.getUser('user');
    if (sub === 'add') await i.channel.permissionOverwrites.edit(u.id, { ViewChannel: true, SendMessages: true, ReadMessageHistory: true, AttachFiles: true });
    else await i.channel.permissionOverwrites.delete(u.id);
    return i.reply({ ...quick(`${t('check', `${sub === 'add' ? 'Added' : 'Removed'} <@${u.id}>.`)}`, false), allowedMentions: { users: [u.id] } });
  },
};
