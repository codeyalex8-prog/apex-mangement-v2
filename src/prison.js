const {
  ActionRowBuilder, ButtonStyle, ChannelType, PermissionFlagsBits: P, MessageFlags, ModalBuilder, TextInputBuilder,
  TextInputStyle, MediaGalleryBuilder, MediaGalleryItemBuilder,
} = require('discord.js');
const config = require('./config');
const store = require('./store');
const { t } = require('./emojis');
const { txt, sep, makePanel, quick } = require('./ui');
const { btn } = require('./panels');
const { log } = require('./logs');
const mod = require('./moderation');
const { isAppealStaff, canAccept, clip, who, ids, roleMentions } = require('./util');
const transcript = require('./transcript');

const EPH = MessageFlags.Ephemeral;

/* ---------------------------------------------------------------- setup */
function overwrites(guild, extra = []) {
  const cfg = store.data.prison;
  const staff = config.roles.appealStaff.map((id) => ({ id, allow: [P.ViewChannel, P.SendMessages, P.ReadMessageHistory, P.ManageMessages] }));
  return [
    { id: guild.id, deny: [P.ViewChannel] },
    { id: guild.client.user.id, allow: [P.ViewChannel, P.SendMessages, P.ReadMessageHistory, P.ManageChannels, P.EmbedLinks, P.AttachFiles] },
    ...staff, ...extra,
  ];
}

async function setupSecurity(guild) {
  const cfg = store.data.prison;
  const made = [];

  let role = (cfg.roleId && guild.roles.cache.get(cfg.roleId)) || guild.roles.cache.find((r) => !r.managed && r.name.toLowerCase() === 'prisoner');
  if (!role) { role = await guild.roles.create({ name: 'Prisoner', color: 0x010101, permissions: [], hoist: false, reason: 'Apex security setup' }); made.push('Prisoner role'); }
  cfg.roleId = role.id;

  // as high as the bot can go (directly under the bot's own highest role)
  try {
    const top = guild.members.me.roles.highest.position - 1;
    if (top > 0) await role.setPosition(top, { reason: 'Prisoner role placed at the top' });
  } catch (err) { made.push(`could not move Prisoner role to the top (${err.message})`); }

  const prisonerView = { id: role.id, allow: [P.ViewChannel, P.ReadMessageHistory], deny: [P.SendMessages] };

  let cat = (cfg.categoryId && guild.channels.cache.get(cfg.categoryId)) || guild.channels.cache.find((c) => c.type === ChannelType.GuildCategory && c.name === 'Prison Appeals');
  if (!cat) {
    cat = await guild.channels.create({ name: 'Prison Appeals', type: ChannelType.GuildCategory, permissionOverwrites: overwrites(guild, [prisonerView]) });
    made.push('Prison Appeals category');
  }
  cfg.categoryId = cat.id;

  let ch = (cfg.channelId && guild.channels.cache.get(cfg.channelId)) || guild.channels.cache.find((c) => c.type === ChannelType.GuildText && c.name === 'prison-appeal');
  if (!ch) {
    ch = await guild.channels.create({ name: 'prison-appeal', type: ChannelType.GuildText, parent: cat.id, permissionOverwrites: overwrites(guild, [prisonerView]) });
    made.push('#prison-appeal channel');
  }
  cfg.channelId = ch.id;
  // the old role's overwrites were deleted with it - give the new role view-only access to the appeal channel again
  for (const target of [cat, ch]) await target.permissionOverwrites.edit(role.id, { ViewChannel: true, ReadMessageHistory: true, SendMessages: false }).catch(() => {});
  store.save();

  // hide everything else from prisoners
  let hidden = 0;
  for (const c of guild.channels.cache.values()) {
    if (c.id === cat.id || c.parentId === cat.id || c.isThread()) continue;
    try { await c.permissionOverwrites.edit(role.id, { ViewChannel: false }, { reason: 'Prisoner lockout' }); hidden++; } catch {}
  }

  const hasPanel = cfg.panelId && await ch.messages.fetch(cfg.panelId).then(() => true).catch(() => false);
  if (!hasPanel) {
    const m = await ch.send(appealPanel());
    cfg.panelId = m.id;
    store.save();
    made.push('appeal panel');
  }
  return { made, hidden, role, cat, ch };
}

/** new channels automatically get hidden from prisoners */
async function protect(channel) {
  const cfg = store.data.prison;
  if (!cfg.roleId || channel.id === cfg.categoryId || channel.parentId === cfg.categoryId) return;
  await channel.permissionOverwrites.edit(cfg.roleId, { ViewChannel: false }).catch(() => {});
}

/* ---------------------------------------------------------------- panel */
function appealPanel() {
  return makePanel((c) => {
    c.addTextDisplayComponents(txt(`## ${t('prison', 'Prison Appeal')}`));
    c.addTextDisplayComponents(txt(
      `You are seeing this channel because your account has been placed in **prison** by Apex Advertising's security systems or a member of our management team. While imprisoned your roles are removed and you can only view this channel - this is a **temporary** measure designed to protect the server, not a permanent punishment.\n\n` +
      `Prison is used when an action looks like it could harm the server or its members - for example deleting roles or channels, creating unauthorised webhooks, adding bots, handing out administrator permissions without authority, or other serious rule violations. Our automated protections act first and ask questions later, so mistakes can happen, and that's exactly what this appeal is for.\n\n` +
      `**How it works**\n` +
      `${t('steps', 'Press **Open Appeal** below and write a clear, honest statement explaining what happened.')}\n` +
      `${t('steps', 'A private appeal channel is created for you. It shows **exactly what you were jailed for**, who or what triggered it, and any evidence we captured.')}\n` +
      `${t('steps', 'Our appeal team reviews your statement and the evidence. This can take some time - please be patient and do not open multiple appeals.')}\n` +
      `${t('steps', 'If your appeal is accepted, **all of your roles are restored automatically** and you regain full access.')}\n\n` +
      `**Before you appeal** - be honest, be respectful, and stick to the facts. Lying, abusing staff or attempting to evade prison with another account will result in your appeal being denied and may lead to a ban. Every appeal is read by a real member of our team, so a calm and detailed statement gives you the best chance of a quick decision.`,
    ));
    c.addSeparatorComponents(sep());
    c.addActionRowComponents(new ActionRowBuilder().addComponents(btn('appeal:open', 'Open Appeal', ButtonStyle.Primary, 'appeal')));
  });
}

/* ---------------------------------------------------------------- jail / unjail */
async function jail(guild, userId, { reason, evidence = {}, by = 'Anti-Nuke' }) {
  const cfg = store.data.prison;
  if (!cfg.roleId) return { ok: false, error: 'Prison is not set up - run `/setup panel:Security` first.' };
  if (store.data.jailed[userId]) return { ok: false, error: 'That user is already in prison.' };
  const member = await guild.members.fetch(userId).catch(() => null);
  if (!member) return { ok: false, error: 'That user is not in the server.' };

  const roles = member.roles.cache.filter((r) => r.id !== guild.id && !r.managed && r.id !== cfg.roleId).map((r) => r.id);
  const managed = member.roles.cache.filter((r) => r.managed).map((r) => r.id);
  store.data.jailed[userId] = { roles, reason, evidence, by, at: Date.now() };
  store.save();

  let stripped = true;
  try { await member.roles.set([...managed, cfg.roleId], `Prisoned: ${clip(reason, 100)}`); }
  catch (err) {
    stripped = false;
    await member.roles.add(cfg.roleId).catch(() => {});
    await log(guild.client, 'alerts', 'Could not strip roles', `Failed to remove roles from <@${userId}>: ${err.message}\nMove the bot's role **above** theirs.`, { icon: 'alert', ping: true });
  }
  if (member.voice.channel) member.voice.disconnect().catch(() => {});

  mod.record(userId, { type: 'jail', reason, mod: by });
  await mod.dm(member.user, `You have been placed in **prison** in **${guild.name}**.\nReason: ${clip(reason, 400)}\nYou can appeal in the prison appeal channel.`);
  await mod.logMod(guild.client, 'User imprisoned', `**User:** <@${userId}>\n**By:** ${who(by)}\n**Reason:** ${clip(reason, 600)}\n**Roles removed:** ${stripped ? roles.length : 'FAILED (hierarchy)'}`);
  for (const oid of config.ownerIds) {
    try {
      const o = await guild.client.users.fetch(oid);
      await o.send(quick(`## ${t('prison', 'User imprisoned')}\n**User:** <@${userId}> (${member.user.tag}, ${userId})\n**By:** ${who(by)}\n**Reason:** ${clip(reason, 700)}\n**Roles removed:** ${stripped ? roles.length : 'FAILED (hierarchy)'}\n**Server:** ${guild.name}${evidence.text ? `\n\`\`\`${clip(evidence.text, 600)}\`\`\`` : ''}`, false));
    } catch {}
  }
  return { ok: true, stripped, roles: roles.length };
}

async function unjail(guild, userId, by) {
  const rec = store.data.jailed[userId];
  const cfg = store.data.prison;
  if (!rec) return { ok: false, error: 'That user is not in prison.' };
  const member = await guild.members.fetch(userId).catch(() => null);
  if (member) {
    const managed = member.roles.cache.filter((r) => r.managed).map((r) => r.id);
    const restore = rec.roles.filter((id) => guild.roles.cache.has(id));
    try { await member.roles.set([...managed, ...restore], `Released by ${by}`); }
    catch (err) { return { ok: false, error: `Could not restore roles: ${err.message}` }; }
  }
  delete store.data.jailed[userId];
  for (const [id, a] of Object.entries(store.data.appeals)) if (a.userId === userId && a.status === 'open') a.status = 'released';
  store.save();
  mod.record(userId, { type: 'unjail', reason: 'Released from prison', mod: by });
  if (member) await mod.dm(member.user, `You have been **released from prison** in **${guild.name}**. Your roles have been restored.`);
  await mod.logMod(guild.client, 'User released', `**User:** <@${userId}>\n**By:** ${who(by)}\n**Roles restored:** ${rec.roles.length}`);
  return { ok: true, restored: rec.roles.length };
}

/* ---------------------------------------------------------------- appeals */
async function openAppeal(i) {
  if (!store.data.jailed[i.user.id]) return i.reply(quick('You are not currently in prison.'));
  const open = Object.entries(store.data.appeals).find(([id, a]) => a.userId === i.user.id && a.status === 'open' && i.guild.channels.cache.has(id));
  if (open) return i.reply(quick(`You already have an open appeal: <#${open[0]}>`));
  const modal = new ModalBuilder().setCustomId('appeal:modal').setTitle('Prison Appeal').addComponents(
    new ActionRowBuilder().addComponents(
      new TextInputBuilder().setCustomId('statement').setLabel('Why should we release you?').setStyle(TextInputStyle.Paragraph)
        .setPlaceholder('Explain what happened in detail. Be honest.').setMinLength(30).setMaxLength(1500).setRequired(true),
    ),
  );
  return i.showModal(modal);
}

async function submitAppeal(i) {
  await i.deferReply({ flags: EPH });
  const rec = store.data.jailed[i.user.id];
  if (!rec) return i.editReply({ content: 'You are not in prison.' });
  const cfg = store.data.prison;
  const statement = i.fields.getTextInputValue('statement');

  const ch = await i.guild.channels.create({
    name: `appeal-${i.user.username}`.toLowerCase().replace(/[^a-z0-9-_]/g, '').slice(0, 90),
    type: ChannelType.GuildText, parent: cfg.categoryId,
    permissionOverwrites: overwrites(i.guild, [{ id: i.user.id, allow: [P.ViewChannel, P.SendMessages, P.ReadMessageHistory, P.AttachFiles] }]),
  });
  store.data.appeals[ch.id] = { userId: i.user.id, status: 'open', at: Date.now(), number: transcript.nextNumber('appeal') };
  store.save();

  const ev = rec.evidence || {};
  const images = (ev.attachments || []).filter((u) => /\.(png|jpe?g|gif|webp)(\?|$)/i.test(u)).slice(0, 4);
  const files = (ev.attachments || []).filter((u) => !images.includes(u));
  const strikes = mod.strikesOf(i.user.id);
  const hist = (store.data.history[i.user.id] || []).slice(-4).reverse()
    .map((h) => `- <t:${Math.floor(h.ts / 1000)}:d> **${h.type}** - ${clip(h.reason, 80)}`).join('\n') || '- No prior record';

  const ping = roleMentions(config.roles.appealPing);
  await ch.send({
    ...makePanel((c) => {
      c.addTextDisplayComponents(txt(`## ${t('appeal', 'Prison Appeal')} - <@${i.user.id}>\n${ping}\nOur appeal team will review your case shortly - please stay in this channel and do not ping staff while you wait.`));
      c.addSeparatorComponents(sep());
      c.addTextDisplayComponents(txt(
        `### ${t('alert', 'What happened')}\n**Reason:** ${clip(rec.reason, 700)}\n**Triggered by:** ${who(rec.by)}\n**When:** <t:${Math.floor(rec.at / 1000)}:F> (<t:${Math.floor(rec.at / 1000)}:R>)\n**Roles removed:** ${rec.roles.length} (will be restored on release)` +
        (ev.text ? `\n\n**Details / audit log:**\n\`\`\`${clip(ev.text, 900)}\`\`\`` : '') +
        (files.length ? `\n**Evidence files:**\n${files.map((u) => `- ${u}`).join('\n')}` : ''),
      ));
      if (images.length) c.addMediaGalleryComponents(new MediaGalleryBuilder().addItems(images.map((u) => new MediaGalleryItemBuilder().setURL(u))));
      c.addSeparatorComponents(sep());
      c.addTextDisplayComponents(txt(`### ${t('steps', "Prisoner's statement")}\n${clip(statement, 1500)}\n\n**Strikes:** ${strikes}/15\n**Recent record:**\n${hist}`));
      c.addSeparatorComponents(sep());
      c.addActionRowComponents(new ActionRowBuilder().addComponents(
        btn('appeal:claim', 'Claim', ButtonStyle.Primary),
        btn('appeal:accept', 'Accept & Release', ButtonStyle.Success),
        btn('appeal:deny', 'Deny', ButtonStyle.Danger),
        btn('appeal:close', 'Close', ButtonStyle.Secondary),
      ));
    }, {}),
    allowedMentions: { roles: ids(config.roles.appealPing), users: [] },
  });
  await mod.logMod(i.client, 'Appeal opened', `<@${i.user.id}> opened <#${ch.id}>`);
  return i.editReply({ content: `Your appeal has been opened: <#${ch.id}>` });
}

async function handleAppeal(i) {
  const [, action] = i.customId.split(':');
  if (action === 'open') return openAppeal(i);
  if (action === 'modal') return submitAppeal(i);

  const a = store.data.appeals[i.channelId];
  if (!a) return i.reply(quick('This is not an active appeal.'));
  const done = (text) => i.reply(quick(text, false));
  const closeSoon = async (reason) => {
    await transcript.send(i.client, { channel: i.channel, kind: 'appeal', slug: 'appeal', number: a.number || 0, type: 'prison appeal', userId: a.userId, closedBy: i.user.id, reason });
    setTimeout(() => i.channel.delete().catch(() => {}), 8000);
  };

  if (action === 'accept') {
    if (!canAccept(i.member)) return i.reply(quick('Only the owner or accept-roles can release prisoners.'));
    const res = await unjail(i.guild, a.userId, i.user.id);
    if (!res.ok) return i.reply(quick(res.error));
    a.status = 'accepted'; store.save();
    await done(`${t('check', `Appeal **accepted** by <@${i.user.id}>`)} - <@${a.userId}> was released and **${res.restored}** roles restored.\nThe transcript is being saved and this channel will close shortly.`);
    return closeSoon('Appeal accepted - user released');
  }
  if (!isAppealStaff(i.member)) return i.reply(quick('Appeal staff only.'));
  if (action === 'claim') {
    if (a.claimedBy && a.claimedBy !== i.user.id) return i.reply(quick(`This appeal is already being handled by <@${a.claimedBy}>.`));
    a.claimedBy = i.user.id; store.save();
    return i.reply({ ...quick(`${t('check', `Appeal claimed by <@${i.user.id}>`)} - they are now reviewing <@${a.userId}>'s case.`, false), allowedMentions: { users: [a.userId] } });
  }
  if (action === 'deny') {
    a.status = 'denied'; store.save();
    mod.record(a.userId, { type: 'appeal-denied', reason: 'Appeal denied', mod: i.user.id });
    await mod.dm(await i.client.users.fetch(a.userId), `Your prison appeal in **${i.guild.name}** was **denied**.`);
    await mod.logMod(i.client, 'Appeal denied', `<@${a.userId}> denied by <@${i.user.id}>`);
    await done(`${t('shield', `Appeal **denied** by <@${i.user.id}>`)}. The transcript is being saved and this channel will close shortly.`);
    return closeSoon('Appeal denied');
  }
  if (action === 'close') {
    a.status = a.status === 'open' ? 'closed' : a.status; store.save();
    await done('Saving transcript and closing this appeal...');
    return closeSoon('Closed by staff');
  }
}

module.exports = { setupSecurity, protect, appealPanel, jail, unjail, handleAppeal };
