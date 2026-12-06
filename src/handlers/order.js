// Ticket handler (support panel, ticket buttons, dashboard dropdowns)
const {
  ActionRowBuilder, ModalBuilder, TextInputBuilder, TextInputStyle, ChannelType, PermissionFlagsBits, MessageFlags,
} = require('discord.js');
const config = require('../config');
const store = require('../store');
const { t } = require('../emojis');
const { txt, makePanel, isStaff, quick } = require('../ui');
const { log: sendLog } = require('../logs');
const info = require('../info');
const transcript = require('../transcript');
const ticketPanel = require('./ticketpanel');
const ticketAI = require('../ticketai');
const { clip, ids } = require('../util');
const { ActionRowBuilder: Row, ButtonBuilder, ButtonStyle, StringSelectMenuBuilder, StringSelectMenuOptionBuilder } = require('discord.js');
const { btn } = require('../panels');
const { withEmoji } = require('../emojis');

/** move a ticket to the HR / SHR category and give that team access */
async function escalate(i, tk, level) {
  const cat = level === 'SHR' ? config.channels.escalateSHR : config.channels.escalateHR;
  const roles = ids(level === 'SHR' ? config.roles.escalateSHR : config.roles.escalateHR);
  const ch = i.channel;
  if (cat && i.guild.channels.cache.has(cat)) await ch.setParent(cat, { lockPermissions: false }).catch((e) => console.warn('[escalate]', e.message));
  for (const r of roles) if (i.guild.roles.cache.has(r)) await ch.permissionOverwrites.edit(r, { ViewChannel: true, SendMessages: true, ReadMessageHistory: true, AttachFiles: true }).catch(() => {});
  tk.escalated = level; tk.claimedBy = null; tk.priority = tk.priority === 'urgent' ? 'urgent' : 'high'; store.save();
  await ticketPanel.refresh(ch, tk);
  await sendLog(i.client, 'tickets', 'Ticket escalated', `<#${ch.id}> escalated to **${level}** by <@${i.user.id}>`, { icon: 'alert' });
  return ch.send({ ...quick(`${t('alert', `Ticket escalated to **${level}** by <@${i.user.id}>`)}\n${roles.length ? roles.map((r) => `<@&${r}>`).join(' ') : ''}`, false), allowedMentions: { roles } });
}
const controlsPanel = (tk) => makePanel((c) => {
  c.addTextDisplayComponents(txt(`## ${t('wrench', 'Staff Controls')}\n-# Only staff can use these. Ticket handled by: ${tk.claimedBy ? `<@${tk.claimedBy}>` : 'nobody yet'}`));
  c.addActionRowComponents(new Row().addComponents(
    btn('ticket:claim', 'Claim', ButtonStyle.Success, 'check').setDisabled(!!tk.claimedBy),
    btn('ticket:unclaim', 'Unclaim', ButtonStyle.Secondary, 'x').setDisabled(!tk.claimedBy),
    btn('ticket:close', 'Close', ButtonStyle.Danger, 'shield'),
  ));
  c.addActionRowComponents(new Row().addComponents(
    new StringSelectMenuBuilder().setCustomId('ticket:escsel').setPlaceholder('Escalate this ticket').addOptions(
      withEmoji(new StringSelectMenuOptionBuilder().setLabel('Escalate to HR').setDescription('Move to the HR category').setValue('HR'), 'alert'),
      withEmoji(new StringSelectMenuOptionBuilder().setLabel('Escalate to SHR').setDescription('Move to the Senior HR category').setValue('SHR'), 'owner'),
    ),
  ));
}, { footer: false, ephemeral: true });


const EPH = MessageFlags.Ephemeral;
const type = (id) => config.ticketTypes.find((x) => x.id === id) || config.ticketTypes[0];

/* raw modal helpers (Label + TextInput need discord.js >= 14.22) */
const lbl = (label, component, description) => ({ type: 18, label, ...(description && { description }), component });
const input = (id, style, { required = true, min, max, placeholder } = {}) =>
  ({ type: 4, custom_id: id, style, required, ...(min && { min_length: min }), ...(max && { max_length: max }), ...(placeholder && { placeholder }) });
const reasonField = () => lbl('Reason for opening this ticket', input('reason', 2, { min: 5, max: 500, placeholder: 'Briefly tell us why you are opening this ticket.' }));
const rawModal = (custom_id, title, components) => ({ custom_id, title, components });

const existingTicket = (i) => Object.entries(store.data.tickets).find(
  ([id, tk]) => tk.userId === i.user.id && tk.status === 'open' && i.guild.channels.cache.has(id),
);
const alreadyOpen = (i) => { const o = existingTicket(i); return o ? i.reply({ content: `You already have an open ticket: <#${o[0]}>`, flags: EPH }) : null; };

async function createTicket(i, { label, slug, emoji, pingRole, category, private: priv }, fields, { reason = 'N/A', kind = 'ticket' } = {}) {
  const ex = existingTicket(i);
  if (ex) {
    const content = `You already have an open ticket: <#${ex[0]}>`;
    return i.deferred || i.replied ? i.editReply({ content }) : i.reply({ content, flags: EPH });
  }
  if (!i.deferred && !i.replied) await i.deferReply({ flags: EPH });

  const perms = [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory, PermissionFlagsBits.AttachFiles];
  const overwrites = [
    { id: i.guild.id, deny: [PermissionFlagsBits.ViewChannel] },
    { id: i.user.id, allow: perms },
    { id: i.client.user.id, allow: [...perms, PermissionFlagsBits.ManageChannels] },
  ];
  const seen = new Set([i.guild.id, i.user.id, i.client.user.id]);
  for (const rid of [...(priv ? [] : ids(config.roles.staff)), ...ids(pingRole)]) {
    if (seen.has(rid)) continue;
    seen.add(rid);
    if (i.guild.roles.cache.has(rid)) overwrites.push({ id: rid, allow: perms });
    else console.warn(`[tickets] role ${rid} from your .env was not found in this server - skipped`);
  }

  const number = transcript.nextNumber(slug);
  const ch = await i.guild.channels.create({
    name: `${slug}-${transcript.pad(number)}`,
    type: ChannelType.GuildText,
    topic: `${label} | opened by ${i.user.tag} (${i.user.id})`,
    parent: category || config.channels.ticketsCategory || null,
    permissionOverwrites: overwrites,
  });

  const tk = { userId: i.user.id, service: label, slug, number, status: 'open', createdAt: Date.now(), claimedBy: null, emoji, pingRole: pingRole || null, fields, reason, kind, priority: 'normal', eta: null };
  store.data.tickets[ch.id] = tk; store.save();

  const msg = await ch.send({
    ...ticketPanel.build(tk),
    allowedMentions: { users: [i.user.id], roles: ids(pingRole).length ? ids(pingRole) : ids(config.roles.staff) },
  });
  tk.panelId = msg.id; store.save();

  ticketAI.triage(ch, tk).catch((e) => console.warn('[triage]', e.message));
  await sendLog(i.client, 'tickets', 'Ticket opened', `<#${ch.id}> by <@${i.user.id}> (${label})\n**Reason:** ${clip(reason, 300)}`, { icon: 'ticket' });
  await i.editReply({ content: `Your ticket is ready: <#${ch.id}>` });
  return ch;
}

const openTypeModal = async (i, id) => {
  if (await alreadyOpen(i)) return;
  const tp = type(id);
  return i.showModal(rawModal(`support:modal:${tp.id}`, tp.label.slice(0, 45), [reasonField()]));
};

async function handle(i) {
  const [ns, action, extra] = i.customId.split(':');

  // ---- Support panel: dropdown / Get Assistance button -> reason modal ----
  if (ns === 'support' && action === 'select') return openTypeModal(i, i.values[0]);
  if (ns === 'support' && action === 'open') return openTypeModal(i, 'support');
  if (ns === 'support' && action === 'modal') {
    const tp = type(extra);
    return createTicket(i, { label: tp.label, slug: tp.id, emoji: tp.emoji, pingRole: config.pings[tp.pingKey] || config.pings.support, category: tp.category, private: tp.private && ids(config.pings[tp.pingKey]).length > 0 },
      [['User', `<@${i.user.id}>`], ['Category', tp.label]], { reason: i.fields.getTextInputValue('reason') });
  }

  // ---- Dashboard / staff info dropdowns ----
  if (ns === 'info') {
    const key = i.values[0];
    const titles = {
      mission: 'Our Mission', guidelines: 'Server Rules', adrules: 'Advertising Rules', services: 'Services', partners: 'Partners', commands: 'Everyone Commands',
      staffexpect: 'Staff Expectations', staffcmds: 'Staff Commands', admincmds: 'Admin Commands', ownercmds: 'Owner Commands', infpromo: 'Infractions & Promotions', staffguide: 'Staff Guidelines', chain: 'Chain of Command',
    };
    const icons = { adrules: 'megaphone', services: 'badge', commands: 'bot', staffexpect: 'star', staffcmds: 'support', admincmds: 'guidelines', ownercmds: 'owner', infpromo: 'badge', staffguide: 'shield', chain: 'partners' };
    const staffKeys = ['staffexpect', 'staffcmds', 'admincmds', 'ownercmds', 'infpromo', 'staffguide', 'chain'];
    if (staffKeys.includes(key) && !isStaff(i.member)) return i.reply({ content: 'Staff only.', flags: EPH });
    return i.reply(makePanel((c) => c.addTextDisplayComponents(txt(`## ${t(icons[key] || key, titles[key])}\n${info[key]()}\n\n-# Need more help? Open a ticket from the support panel.`)), { footer: false, ephemeral: true }));
  }

  // ---- Ticket buttons ----
  if (ns === 'ticket') {
    const tk = store.data.tickets[i.channelId];
    if (!tk) return i.reply({ content: 'This is not an active ticket.', flags: EPH });

    if (action === 'controls') {
      if (!isStaff(i.member)) return i.reply({ content: 'Staff only.', flags: EPH });
      return i.reply(controlsPanel(tk));
    }
    if (action === 'escsel') {
      if (!isStaff(i.member)) return i.reply({ content: 'Staff only.', flags: EPH });
      await i.update(quick(`${t('check', `Escalating to **${i.values[0]}**...`)}`));
      return escalate(i, tk, i.values[0]);
    }
    if (action === 'unclaim') {
      if (!isStaff(i.member)) return i.reply({ content: 'Staff only.', flags: EPH });
      if (!tk.claimedBy) return i.reply({ content: 'This ticket is not claimed.', flags: EPH });
      if (tk.claimedBy !== i.user.id && !i.member.permissions.has('ManageGuild')) return i.reply({ content: `Only <@${tk.claimedBy}> or a manager can unclaim this.`, flags: EPH });
      tk.claimedBy = null; store.save();
      await i.update(controlsPanel(tk));
      await ticketPanel.refresh(i.channel, tk);
      return i.channel.send({ ...quick(`${t('check', `Ticket unclaimed by <@${i.user.id}> - open for another staff member.`)}`, false), allowedMentions: { parse: [] } });
    }
    if (action === 'claim') {
      if (!isStaff(i.member)) return i.reply({ content: 'Staff only.', flags: EPH });
      if (tk.claimedBy) return i.reply({ content: `Already claimed by <@${tk.claimedBy}>. Use \`/transfer\` to hand it over.`, flags: EPH });
      tk.claimedBy = i.user.id;
      store.data.stats[i.user.id] ||= { claimed: 0, completed: 0 };
      store.data.stats[i.user.id].claimed++;
      store.save();
      await i.update(controlsPanel(tk));
      await ticketPanel.refresh(i.channel, tk);
      return i.channel.send({
        ...quick(`${t('check', `Ticket claimed by <@${i.user.id}>`)}\n<@${tk.userId}>, your ticket is now being handled.`, false),
        allowedMentions: { users: [tk.userId] },
      });
    }
    if (action === 'close') {
      if (!isStaff(i.member) && i.user.id !== tk.userId) return i.reply({ content: 'Only staff or the ticket owner can close this.', flags: EPH });
      return i.showModal(new ModalBuilder().setCustomId('ticket:closemodal').setTitle('Close Ticket').addComponents(
        new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId('reason').setLabel('Reason for closing').setStyle(TextInputStyle.Paragraph).setRequired(true).setMaxLength(300)),
      ));
    }
    if (action === 'closemodal') {
      if (!isStaff(i.member) && i.user.id !== tk.userId) return i.reply({ content: 'Only staff or the ticket owner can close this.', flags: EPH });
      const reason = i.fields.getTextInputValue('reason');
      tk.status = 'closed'; store.save();
      await i.reply(quick(`${t('steps', 'Saving transcript and closing this ticket...')}`, false));
      await transcript.send(i.client, { channel: i.channel, kind: 'ticket', slug: tk.slug || 'ticket', number: tk.number || 0, type: tk.slug || tk.service, userId: tk.userId, closedBy: i.user.id, reason });
      tk.closedAt = Date.now(); store.save();
      await sendLog(i.client, 'tickets', 'Ticket closed', `${tk.service} #${transcript.pad(tk.number || 0)} (<@${tk.userId}>) closed by <@${i.user.id}>\n**Reason:** ${reason}`, { icon: 'shield' });
      setTimeout(() => i.channel.delete().catch(() => {}), 3000);
    }
  }
}

module.exports = { handle, createTicket, escalate };
