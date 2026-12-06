const { ActionRowBuilder, ButtonStyle, ChannelType, PermissionFlagsBits: P, MessageFlags, ModalBuilder, TextInputBuilder, TextInputStyle } = require('discord.js');
const config = require('./config');
const store = require('./store');
const { t } = require('./emojis');
const { txt, sep, makePanel, quick } = require('./ui');
const { btn, linkBtn } = require('./panels');
const { log } = require('./logs');
const { clip } = require('./util');

const cfg = () => (store.data.verify ||= {});
const ready = () => !!(cfg().unverifiedId && cfg().verifiedId);

/* ---------------------------------------------------------------- Roblox (no third-party service) */
const WORDS = ['apple', 'river', 'cloud', 'tiger', 'maple', 'rocket', 'silver', 'garden', 'thunder', 'pencil', 'orange', 'island', 'monkey', 'candle', 'planet', 'violet', 'bridge', 'castle', 'dragon', 'forest', 'guitar', 'hammer', 'jungle', 'lemon', 'mirror', 'ocean', 'panda', 'quartz', 'sunset', 'turtle', 'wizard', 'yellow'];
const makeCode = () => Array.from({ length: 5 }, () => WORDS[Math.floor(Math.random() * WORDS.length)]).join(' ');
const PENDING_MS = 15 * 60e3;
const CODE_UNDER_DAYS = 30;
/** the profile-code step is only for suspicious Discord accounts: no profile picture AND younger than 30 days */
const needsCode = (user) => !user.avatar && Date.now() - user.createdTimestamp < CODE_UNDER_DAYS * 86400e3;
const pending = () => (store.data.verifyPending ||= {});

const rbxJson = async (url, opts) => { const r = await fetch(url, opts); if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); };
/** username -> { id, name } or null */
async function robloxUser(name) {
  const d = await rbxJson('https://users.roblox.com/v1/usernames/users', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ usernames: [name], excludeBannedUsers: true }),
  });
  const u = d.data?.[0];
  return u ? { id: String(u.id), name: u.name } : null;
}
/** is this Roblox user a member of our group? */
async function inGroup(robloxId) {
  const d = await rbxJson(`https://groups.roblox.com/v1/users/${robloxId}/groups/roles`);
  return !!d.data?.some((x) => String(x.group?.id) === String(config.robloxGroupId));
}
const profileDescription = async (robloxId) => (await rbxJson(`https://users.roblox.com/v1/users/${robloxId}`)).description || '';
/** { name, memberCount } of the configured group, or null - used by setup to warn about a wrong group ID */
async function groupInfo() { try { return await rbxJson(`https://groups.roblox.com/v1/groups/${config.robloxGroupId}`); } catch { return null; } }

/* ---------------------------------------------------------------- panel */
function panel() {
  return makePanel((c) => {
    c.addTextDisplayComponents(txt(`## ${t('shield', 'Verification')}\n-# Verify with our Roblox group`));
    c.addTextDisplayComponents(txt(
      `Welcome to **${config.brand.name}**! To protect our community from raids and alt accounts, every new member has to verify before they can see the rest of the server.\n\n` +
      `${t('steps', '**1.** Join our **Roblox group** with the button below.')}\n` +
      `${t('steps', '**2.** Press **Verify** and type your Roblox username.')}\n` +
      `${t('steps', '**3.** You instantly get the **Verified** role and your nickname is set to your Roblox name.')}\n\n` +
      `-# New Discord accounts with no profile picture have one extra step: adding a short code to their Roblox profile.\n\n` +
      `Each Roblox account can only be linked to **one** Discord account. If you run into any problems, ask a staff member for help.`,
    ));
    c.addSeparatorComponents(sep());
    c.addActionRowComponents(new ActionRowBuilder().addComponents(
      btn('verify:start', 'Verify', ButtonStyle.Success, 'check'),
      linkBtn('Join Roblox Group', config.robloxGroup, 'globe'),
    ));
  });
}

/* ---------------------------------------------------------------- setup */
async function setup(guild, { existing = true } = {}) {
  const v = cfg(); const made = [];
  const byName = (id, name) => (id && guild.roles.cache.get(id)) || guild.roles.cache.find((r) => !r.managed && r.name.toLowerCase() === name);
  let un = byName(v.unverifiedId, 'unverified');
  if (!un) { un = await guild.roles.create({ name: 'Unverified', color: 0x808080, permissions: [], reason: 'Verification setup' }); made.push('Unverified role'); }
  let ver = byName(v.verifiedId, 'verified');
  if (!ver) { ver = await guild.roles.create({ name: 'Verified', color: 0x2ecc71, permissions: [], reason: 'Verification setup' }); made.push('Verified role'); }
  v.unverifiedId = un.id; v.verifiedId = ver.id;

  let ch = (v.channelId && guild.channels.cache.get(v.channelId)) || guild.channels.cache.find((c) => c.type === ChannelType.GuildText && c.name === 'verify');
  if (!ch) {
    ch = await guild.channels.create({
      name: 'verify', type: ChannelType.GuildText, topic: 'Join the Roblox group and verify to unlock the server',
      permissionOverwrites: [
        { id: guild.id, deny: [P.ViewChannel] },
        { id: un.id, allow: [P.ViewChannel, P.ReadMessageHistory], deny: [P.SendMessages] },
        { id: ver.id, deny: [P.ViewChannel] }, // verified members can't see it any more
        { id: guild.client.user.id, allow: [P.ViewChannel, P.SendMessages, P.EmbedLinks, P.AttachFiles, P.ManageMessages] },
      ],
    });
    made.push('#verify channel');
  }
  v.channelId = ch.id;
  await ch.permissionOverwrites.edit(ver.id, { ViewChannel: false }).catch(() => {}); // verified members can't see it (old role's overwrite died with it)
  store.save();

  // Unverified can't see anything except #verify
  let hidden = 0;
  for (const c of guild.channels.cache.values()) {
    if (c.id === ch.id || c.isThread()) continue;
    try { await c.permissionOverwrites.edit(un.id, { ViewChannel: false }, { reason: 'Verification lockout' }); hidden++; } catch {}
  }

  const hasPanel = v.panelId && await ch.messages.fetch(v.panelId).then(() => true).catch(() => false);
  if (!hasPanel) { const m = await ch.send(panel()); v.panelId = m.id; store.save(); made.push('verification panel'); }

  // don't lock out people who are already here
  let granted = 0;
  if (existing) {
    for (const m of guild.members.cache.values()) {
      if (m.user.bot || m.roles.cache.has(ver.id) || store.data.jailed[m.id]) continue;
      if (await m.roles.add(ver, 'Verification setup (existing member)').then(() => true).catch(() => false)) granted++;
    }
  }
  return { made, hidden, granted, un, ver, ch };
}

/** new channels are automatically hidden from Unverified */
async function protect(channel) {
  const v = cfg();
  if (!v.unverifiedId || channel.id === v.channelId) return;
  await channel.permissionOverwrites.edit(v.unverifiedId, { ViewChannel: false }).catch(() => {});
}

/* ---------------------------------------------------------------- join / verify */
async function onJoin(member) {
  if (!ready() || member.user.bot) return;
  const rec = store.data.verified[member.id];
  // previously verified members get their role straight back (if their Roblox link is still the same one)
  if (rec) { await member.roles.add(cfg().verifiedId, 'Re-joined - previously verified').catch(() => {}); return; }
  await member.roles.add(cfg().unverifiedId, 'New member - needs verification').catch(() => {});
}

async function grant(guild, member, rbx, by = 'Roblox group') {
  const v = cfg();
  await member.roles.add(v.verifiedId, `Verified as ${rbx.name}`);
  await member.roles.remove(v.unverifiedId).catch(() => {});
  store.data.verified[member.id] = { robloxId: rbx.id, robloxName: rbx.name, at: Date.now(), by };
  store.save();
  let nick = null;
  if (v.nick !== false) { try { await member.setNickname(rbx.name.slice(0, 32), 'Verified nickname'); nick = rbx.name; } catch {} }
  await log(guild.client, 'general', 'Member verified', `<@${member.id}> verified as **${rbx.name}** ([profile](https://www.roblox.com/users/${rbx.id}/profile)) via ${by}`, { icon: 'check' });
  return nick;
}

/** give the roles + nickname and tell the member */
async function finish(i, rbx, note = '') {
  try {
    const nick = await grant(i.guild, i.member, rbx, 'Roblox group');
    delete pending()[i.user.id]; store.save();
    return i.editReply(quick(`## ${t('check', 'Verified!')}\nWelcome, **${rbx.name}**! The server is now unlocked for you.${nick ? `\nYour nickname was set to **${nick}**.` : ''}${note}`));
  } catch (err) { return i.editReply(quick(`I couldn't give you the role (${clip(err.message, 100)}). Please tell staff to move my role above **Verified**.`)); }
}

const withButtons = (text, ...buttons) => makePanel((c) => {
  c.addTextDisplayComponents(txt(text));
  if (buttons.length) c.addActionRowComponents(new ActionRowBuilder().addComponents(...buttons));
}, { banner: false, footer: false, ephemeral: true });

async function handle(i) {
  const [, action] = i.customId.split(':');
  if (!ready()) return i.reply(quick('Verification is not set up yet.'));
  const v = cfg();
  if (i.member.roles.cache.has(v.verifiedId)) return i.reply(quick('You are already verified!'));

  // step 1: ask for the Roblox username
  if (action === 'start') {
    return i.showModal(new ModalBuilder().setCustomId('verify:modal').setTitle('Verify with Roblox').addComponents(
      new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId('username').setLabel('Your Roblox username').setStyle(TextInputStyle.Short).setRequired(true).setMinLength(3).setMaxLength(20)),
    ));
  }

  // step 2: username submitted -> must be in the group -> give a code
  if (action === 'modal') {
    await i.deferReply({ flags: MessageFlags.Ephemeral });
    const name = i.fields.getTextInputValue('username').trim();
    if (!/^[A-Za-z0-9_]{3,20}$/.test(name)) return i.editReply(quick('That doesn\'t look like a Roblox username (letters, numbers and _ only). Press **Verify** and try again.'));
    let user; let member;
    try { user = await robloxUser(name); if (user) member = await inGroup(user.id); }
    catch (err) { return i.editReply(quick(`Roblox isn't responding right now (${clip(err.message, 60)}). Please try again in a minute.`)); }
    if (!user) return i.editReply(quick(`I couldn't find a Roblox user called **${clip(name, 30)}**. Check the spelling and press **Verify** again.`));
    if (!member)
      return i.editReply(withButtons(`## ${t('alert', 'Join our group first')}\n**${user.name}** isn't in the **${config.brand.name}** Roblox group yet.\n**1.** Press **Join Roblox Group** and join (if the group needs approval, wait until you're accepted).\n**2.** Come back and press **Verify** again.`, linkBtn('Join Roblox Group', config.robloxGroup, 'globe')));

    const dupe = Object.entries(store.data.verified).find(([uid, x]) => x.robloxId === user.id && uid !== i.user.id);
    if (dupe) {
      await log(i.client, 'alerts', 'Possible alt account', `<@${i.user.id}> tried to verify as **${user.name}**, which is already linked to <@${dupe[0]}>.`, { icon: 'alert', ping: true });
      return i.editReply(quick(`That Roblox account (**${user.name}**) is already verified on another Discord account. If this is a mistake, open a ticket and a staff member will help.`));
    }

    if (!needsCode(i.user)) return finish(i, { id: user.id, name: user.name });

    const code = makeCode();
    pending()[i.user.id] = { robloxId: user.id, name: user.name, code, at: Date.now() };
    store.save();
    return i.editReply(withButtons(
      `## ${t('steps', 'Almost there, ' + user.name + '!')}\nYou're in the group. Because your Discord account is new and has no profile picture, we need one extra step to prove this Roblox account is yours:\n**1.** Open your Roblox profile and paste this code anywhere in your **description (About)**:\n\`\`\`${code}\`\`\`\n**2.** Save it, then press **I've added it** below.\n-# The code expires in 15 minutes. You can remove it from your profile afterwards.`,
      btn('verify:confirm', 'I\'ve added it', ButtonStyle.Success, 'check'),
      linkBtn('Open my profile', 'https://www.roblox.com/my/profile', 'globe'),
    ));
  }

  // step 3: check the code is in the profile + still in the group -> verify
  if (action === 'confirm') {
    const p = pending()[i.user.id];
    if (!p || Date.now() - p.at > PENDING_MS) { delete pending()[i.user.id]; store.save(); return i.reply(quick('Your verification expired. Press **Verify** to start again.')); }
    await i.deferReply({ flags: MessageFlags.Ephemeral });
    let desc; let member;
    try { [desc, member] = await Promise.all([profileDescription(p.robloxId), inGroup(p.robloxId)]); }
    catch (err) { return i.editReply(quick(`Roblox isn't responding right now (${clip(err.message, 60)}). Wait a moment and press **I've added it** again.`)); }
    if (!member) return i.editReply(quick(`**${p.name}** is no longer in the Roblox group. Join it again, then press **Verify** to restart.`));
    if (!desc.toLowerCase().includes(p.code))
      return i.editReply(withButtons(`## ${t('alert', 'Code not found')}\nI couldn't see the code in **${p.name}**'s profile description. Make sure it's saved exactly like this, then press the button again (Roblox can take a few seconds to update):\n\`\`\`${p.code}\`\`\``, btn('verify:confirm', 'I\'ve added it', ButtonStyle.Success, 'check'), linkBtn('Open my profile', 'https://www.roblox.com/my/profile', 'globe')));

    const dupe = Object.entries(store.data.verified).find(([uid, x]) => x.robloxId === p.robloxId && uid !== i.user.id);
    if (dupe) return i.editReply(quick(`That Roblox account (**${p.name}**) is already verified on another Discord account. Open a ticket if this is a mistake.`));

    return finish(i, { id: p.robloxId, name: p.name }, '\n-# You can remove the code from your Roblox description now.');
  }
}

module.exports = { setup, protect, onJoin, handle, grant, groupInfo, panel, ready, cfg };
