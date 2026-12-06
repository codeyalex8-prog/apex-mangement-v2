const { SlashCommandBuilder } = require('discord.js');
const store = require('../store');
const { quick, isStaff } = require('../ui');

module.exports = {
  data: new SlashCommandBuilder().setName('escalate').setDescription('Escalate this ticket to HR or Senior HR (staff)')
    .addStringOption((o) => o.setName('level').setDescription('Where to send it').setRequired(true).addChoices({ name: 'HR', value: 'HR' }, { name: 'Senior HR (SHR)', value: 'SHR' })),
  async execute(i) {
    const tk = store.data.tickets[i.channelId];
    if (!tk || tk.status !== 'open') return i.reply(quick('This is not an open ticket.'));
    if (!isStaff(i.member)) return i.reply(quick('Staff only.'));
    await i.reply(quick(`Escalating to **${i.options.getString('level')}**...`));
    return require('../handlers/order').escalate(i, tk, i.options.getString('level'));
  },
};
