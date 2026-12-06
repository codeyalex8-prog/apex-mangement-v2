const { Events, AuditLogEvent, ChannelType } = require('discord.js');
const config = require('./config');
const store = require('./store');
const { log } = require('./logs');
const { clip } = require('./util');
const automod = require('./security/automod');
const antinuke = require('./security/antinuke');
const restore = require('./security/restore');
const prison = require('./prison');
const verification = require('./verification');

const joins = [];

/** find who performed an action (best effort) */
async function actor(guild, type, targetId) {
  try {
    await new Promise((r) => setTimeout(r, 1200));
    const logs = await guild.fetchAuditLogs({ type, limit: 5 });
    const e = logs.entries.find((x) => !targetId || x.targetId === targetId);
    return e?.executorId ? `<@${e.executorId}>` : 'Unknown';
  } catch { return 'Unknown'; }
}

const typeName = (t) => ({ [ChannelType.GuildText]: 'Text', [ChannelType.GuildVoice]: 'Voice', [ChannelType.GuildCategory]: 'Category', [ChannelType.GuildAnnouncement]: 'Announcement', [ChannelType.GuildForum]: 'Forum', [ChannelType.GuildStageVoice]: 'Stage' }[t] || 'Channel');

function register(client) {
  client.on(Events.MessageCreate, (m) => automod.handle(m).catch((e) => console.error('[automod]', e)));
  client.on(Events.GuildAuditLogEntryCreate, (entry, guild) => antinuke.onAudit(entry, guild).catch((e) => console.error('[antinuke]', e)));

  client.on(Events.GuildRoleCreate, async (r) => {
    log(client, 'general', 'Role created', `**Role:** ${r} (\`${r.name}\`)\n**By:** ${await actor(r.guild, AuditLogEvent.RoleCreate, r.id)}`, { icon: 'badge' });
  });
  client.on(Events.GuildRoleDelete, async (r) => {
    restore.snapshotRole(r);
    log(client, 'general', 'Role deleted', `**Role:** \`${r.name}\` (${r.id})\n**By:** ${await actor(r.guild, AuditLogEvent.RoleDelete, r.id)}\n-# Saved - restorable via Fix Raid`, { icon: 'alert' });
  });
  client.on(Events.ChannelCreate, async (c) => {
    if (!c.guild) return;
    prison.protect(c);
    verification.protect(c);
    log(client, 'general', 'Channel created', `**Channel:** <#${c.id}> (\`${c.name}\`, ${typeName(c.type)})\n**By:** ${await actor(c.guild, AuditLogEvent.ChannelCreate, c.id)}`, { icon: 'steps' });
  });
  client.on(Events.ChannelDelete, async (c) => {
    if (!c.guild) return;
    restore.snapshotChannel(c);
    log(client, 'general', 'Channel deleted', `**Channel:** \`${c.name}\` (${typeName(c.type)})\n**By:** ${await actor(c.guild, AuditLogEvent.ChannelDelete, c.id)}\n-# Saved - restorable via Fix Raid`, { icon: 'alert' });
  });

  client.on(Events.VoiceStateUpdate, (o, n) => {
    const u = `<@${n.id}>`;
    if (!o.channelId && n.channelId) log(client, 'general', 'Voice join', `${u} joined <#${n.channelId}>`, { icon: 'globe' });
    else if (o.channelId && !n.channelId) log(client, 'general', 'Voice leave', `${u} left <#${o.channelId}>`, { icon: 'globe' });
    else if (o.channelId !== n.channelId) log(client, 'general', 'Voice move', `${u} moved <#${o.channelId}> -> <#${n.channelId}>`, { icon: 'globe' });
  });

  client.on(Events.MessageDelete, (m) => {
    if (!m.guild || m.author?.bot) return;
    log(client, 'message', 'Message deleted', `**Author:** ${m.author ? `<@${m.author.id}>` : 'Unknown (not cached)'}\n**Channel:** <#${m.channelId}>\n**Content:** ${clip(m.content, 1200) || '[unknown / attachment only]'}${m.attachments?.size ? `\n**Attachments:** ${m.attachments.map((a) => a.url).join(' ')}` : ''}`, { icon: 'megaphone' });
  });
  client.on(Events.MessageUpdate, (o, n) => {
    if (!n.guild || n.author?.bot || o.content === n.content || !o.content) return;
    log(client, 'message', 'Message edited', `**Author:** <@${n.author.id}> in <#${n.channelId}> ([jump](${n.url}))\n**Before:** ${clip(o.content, 800)}\n**After:** ${clip(n.content, 800)}`, { icon: 'megaphone' });
  });

  client.on(Events.GuildMemberAdd, async (m) => {
    verification.onJoin(m);
    const ageDays = (Date.now() - m.user.createdTimestamp) / 86400000;
    log(client, 'general', 'Member joined', `<@${m.id}> (${m.user.tag})\n**Account age:** ${ageDays.toFixed(1)} days${ageDays < 3 ? '\n**New account - be careful**' : ''}`, { icon: 'wave' });

    // welcome message (clean: heading + quote + footer image)
    if (config.channels.welcome && !m.user.bot && !store.data.jailed[m.id]) {
      try {
        const { txt, makePanel } = require('./ui');
        const { t } = require('./emojis');
        const ch = await client.channels.fetch(config.channels.welcome);
        await ch.send({
          ...makePanel((c) => {
            c.addTextDisplayComponents(txt(`## ${t('wave', `Welcome to ${config.brand.name}`)}`));
            c.addTextDisplayComponents(txt(`> Hello <@${m.id}> - welcome to **${config.brand.name}**! We are ecstatic to have you in our community.`));
          }),
          allowedMentions: { users: [m.id] },
        });
      } catch (e) { console.warn('[welcome]', e.message); }
    }
    if (config.roles.autoRole && !m.user.bot) m.roles.add(config.roles.autoRole, 'Auto role on join').catch(() => {});

    // jailed users who leave & rejoin go straight back to prison
    const rec = store.data.jailed[m.id];
    if (rec && store.data.prison.roleId) m.roles.add(store.data.prison.roleId, 'Still imprisoned').catch(() => {});

    // join raid detection
    const lvl = config.securityLevels[store.data.settings.level];
    const now = Date.now();
    joins.push(now);
    while (joins.length && now - joins[0] > 15000) joins.shift();
    if (joins.length >= lvl.joinRaid && store.data.settings.antinuke) {
      joins.length = 0;
      let extra = '';
      if (store.data.settings.level === 'high' && !store.data.settings.lockdown) { await restore.setLockdown(m.guild, true); extra = '\n**Auto-lockdown enabled** (High Alert).'; }
      log(client, 'alerts', 'POSSIBLE JOIN RAID', `${lvl.joinRaid}+ members joined within 15 seconds.${extra}\nUse \`/lockdown on\` to lock the server down.`, { icon: 'alert', ping: true });
    }
  });
  client.on(Events.GuildMemberRemove, (m) => log(client, 'general', 'Member left', `<@${m.id}> (${m.user?.tag ?? 'unknown'})`, { icon: 'wave' }));
}

module.exports = { register };
