const {
  ActionRowBuilder, ButtonBuilder, ButtonStyle, StringSelectMenuBuilder, StringSelectMenuOptionBuilder,
} = require('discord.js');
const config = require('./config');
const { t, withEmoji } = require('./emojis');
const { txt, sep, makePanel } = require('./ui');

const btn = (id, label, style = ButtonStyle.Secondary, emoji) => {
  const b = new ButtonBuilder().setCustomId(id).setLabel(label).setStyle(style);
  return emoji ? withEmoji(b, emoji) : b;
};
const linkBtn = (label, url, emoji) => {
  const b = new ButtonBuilder().setLabel(label).setStyle(ButtonStyle.Link).setURL(url);
  return emoji ? withEmoji(b, emoji) : b;
};
const opt = (label, desc, value, emoji) => withEmoji(new StringSelectMenuOptionBuilder().setLabel(label).setDescription(desc).setValue(value), emoji);

/** SUPPORT / TICKET PANEL (support.png on top, footer.png on the bottom) */
function support() {
  return makePanel((c) => {
    c.addTextDisplayComponents(txt(`## ${t('support', 'Support')}\n-# ${config.brand.name} - ${config.brand.tagline}`));
    c.addTextDisplayComponents(txt(
      `> Need a hand? Pick the type of ticket you need from the menu below - **General Support**, **High Rank Support** or **Senior High Rank Support** - and tell us why you're opening it. A private channel will be created that only you and our team can see.\n> ${t('steps', 'Please do not ping staff - we will get to you as soon as we can.')}`,
    ));
    c.addSeparatorComponents(sep());
    c.addActionRowComponents(new ActionRowBuilder().addComponents(
      new StringSelectMenuBuilder().setCustomId('support:select').setPlaceholder('Open a ticket - choose a category').addOptions(
        config.ticketTypes.map((x) => opt(x.label, x.desc, x.id, x.emoji)),
      ),
    ));
    c.addSeparatorComponents(sep());
    c.addActionRowComponents(new ActionRowBuilder().addComponents(
      btn('support:open', 'Get Assistance', ButtonStyle.Primary, 'support'),
      linkBtn('Roblox Group', config.robloxGroup, 'globe'),
    ));
  }, { bannerFile: 'support.png' });
}

/** DASHBOARD / WELCOME PANEL (dashboard.png on top) */
function welcome() {
  return makePanel((c) => {
    c.addTextDisplayComponents(txt(`## ${t('logo', `Welcome to ${config.brand.name}`)}\n-# ${config.brand.tagline}`));
    c.addTextDisplayComponents(txt(
      `${t('wave', `**${config.brand.name}** - ${config.brand.tagline.toLowerCase()}`)}\nWe help servers **grow** through quality advertising, partnerships and exposure. Use the dashboard below to explore our mission, rules, services and commands. Need help? Head to our support channel and open a ticket.`,
    ));
    c.addSeparatorComponents(sep());
    c.addActionRowComponents(new ActionRowBuilder().addComponents(
      new StringSelectMenuBuilder().setCustomId('info:select').setPlaceholder('View the Dashboard').addOptions(
        opt('Our Mission', 'Learn about our mission and values.', 'mission', 'mission'),
        opt('Server Rules', 'The rules every member must follow.', 'guidelines', 'guidelines'),
        opt('Advertising Rules', 'What you can and cannot advertise.', 'adrules', 'megaphone'),
        opt('Services', 'See what we offer.', 'services', 'badge'),
        opt('Everyone Commands', 'Commands every member can use.', 'commands', 'bot'),
        opt('Partners', 'View our official partners.', 'partners', 'partners'),
      ),
    ));
    c.addSeparatorComponents(sep());
    c.addActionRowComponents(new ActionRowBuilder().addComponents(
      linkBtn('Roblox Group', config.robloxGroup, 'link'),
    ));
  }, { bannerFile: 'dashboard.png' });
}

/** STAFF INFORMATION PANEL (footer only) */
function staffInfo() {
  return makePanel((c) => {
    c.addTextDisplayComponents(txt(`## ${t('badge', 'Staff Information')}\n-# For ${config.brand.name} staff members only`));
    c.addTextDisplayComponents(txt(
      `Everything you need to do your job well - our expectations, every command you can use, the staff guidelines, infraction & promotion rules and the chain of command. Pick a topic from the menu below; only you will see the answer.`,
    ));
    c.addSeparatorComponents(sep());
    c.addActionRowComponents(new ActionRowBuilder().addComponents(
      new StringSelectMenuBuilder().setCustomId('info:staff').setPlaceholder('Browse staff information').addOptions(
        opt('Staff Expectations', 'What we expect from you.', 'staffexpect', 'star'),
        opt('Staff Commands', 'Tickets, moderation, verification.', 'staffcmds', 'support'),
        opt('Admin Commands', 'Management and setup commands.', 'admincmds', 'guidelines'),
        opt('Owner Commands', 'Owner-only controls.', 'ownercmds', 'owner'),
        opt('Infractions & Promotions', 'How staff discipline and ranks work.', 'infpromo', 'badge'),
        opt('Staff Guidelines', 'The rules staff follow.', 'staffguide', 'shield'),
        opt('Chain of Command', 'Who reports to who.', 'chain', 'partners'),
      ),
    ));
  });
}

module.exports = { staffInfo, support, welcome, btn, linkBtn };
