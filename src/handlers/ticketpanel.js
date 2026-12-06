const { ActionRowBuilder, ButtonStyle } = require('discord.js');
const config = require('../config');
const { t } = require('../emojis');
const { txt, sep, makePanel } = require('../ui');
const { btn } = require('../panels');
const { clip, roleMentions } = require('../util');
const transcript = require('../transcript');

const PRIORITIES = { low: 'Low', normal: 'Normal', high: 'High', urgent: 'Urgent' };

/** Builds the ticket panel from stored ticket data (re-rendered on claim / priority / etc.) */
function build(tk) {
  const pingRole = tk.pingRole || config.roles.staff;
  const top = `${t('ticket', '')} <@${tk.userId}> ${roleMentions(pingRole)}`.trim();
  return makePanel((c) => {
    c.addTextDisplayComponents(txt(`## We're here to help!`));
    c.addTextDisplayComponents(txt(
      `Our team here at **${config.brand.name}** will be with you shortly. Please include any extra details or images that help us. We kindly ask you to **refrain** from pinging our team. Your ticket is private, so only you and our staff can see it.`,
    ));
    c.addSeparatorComponents(sep());
    const fields = [...(tk.fields || []), ['Reason', tk.reason]];
    c.addTextDisplayComponents(txt(clip(
      `${t(tk.emoji || 'ticket', `**${tk.service}** - Ticket #${transcript.pad(tk.number)}`)}\n-# Opened <t:${Math.floor(tk.createdAt / 1000)}:R>\n${fields.map(([k, v]) => `**${k}:** ${clip(v, 700) || 'N/A'}`).join('\n')}` +
      (tk.aiSummary ? `\n-# AI summary: ${tk.aiSummary}` : ''), 3800)));

    if (tk.claimedBy || tk.escalated || (tk.priority && tk.priority !== 'normal')) {
      c.addSeparatorComponents(sep());
      const lines = [`### ${t('badge', 'Ticket status')}`];
      lines.push(`**Handled by:** ${tk.claimedBy ? `<@${tk.claimedBy}>` : 'Unclaimed'}`);
      lines.push(`**Priority:** ${PRIORITIES[tk.priority || 'normal']}`);
      if (tk.escalated) lines.push(`**Escalated to:** ${tk.escalated}`);
      if (tk.eta) lines.push(`**Expected reply:** <t:${Math.floor(tk.eta / 1000)}:R>`);
      c.addTextDisplayComponents(txt(lines.join('\n')));
    }

    c.addActionRowComponents(new ActionRowBuilder().addComponents(
      btn('ticket:controls', 'Staff Controls', ButtonStyle.Primary, 'wrench'),
      btn('ticket:close', 'Close', ButtonStyle.Danger, 'x'),
    ));
  }, { top, bannerFile: 'support.png' });
}

async function refresh(channel, tk) {
  if (!tk.panelId) return;
  const msg = await channel.messages.fetch(tk.panelId).catch(() => null);
  if (msg) await msg.edit({ ...build(tk), attachments: [] }).catch((e) => console.warn('[ticketpanel]', e.message));
}

module.exports = { build, refresh, PRIORITIES };
