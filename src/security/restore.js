const { ChannelType, PermissionFlagsBits: P } = require('discord.js');
const store = require('../store');

const cap = (arr) => { if (arr.length > 150) arr.splice(0, arr.length - 150); };

function snapshotRole(role) {
  if (role.managed) return;
  store.data.deleted.roles.push({
    oldId: role.id, name: role.name, color: role.color, hoist: role.hoist, mentionable: role.mentionable,
    permissions: role.permissions.bitfield.toString(), memberIds: [...role.members.keys()], deletedAt: Date.now(),
  });
  cap(store.data.deleted.roles); store.save();
}

function snapshotChannel(ch) {
  if (ch.isThread?.() || store.data.tickets[ch.id] || store.data.appeals[ch.id]) return; // bot-managed channels
  store.data.deleted.channels.push({
    oldId: ch.id, name: ch.name, type: ch.type, parentId: ch.parentId, position: ch.rawPosition,
    topic: ch.topic ?? null, nsfw: ch.nsfw ?? false, rateLimitPerUser: ch.rateLimitPerUser ?? 0,
    bitrate: ch.bitrate ?? null, userLimit: ch.userLimit ?? null,
    overwrites: ch.permissionOverwrites.cache.map((o) => ({ id: o.id, type: o.type, allow: o.allow.bitfield.toString(), deny: o.deny.bitfield.toString() })),
    deletedAt: Date.now(),
  });
  cap(store.data.deleted.channels); store.save();
}

/** "Fix Raid": recreate every deleted role + channel (categories first) and re-add role members */
async function restoreDeleted(guild) {
  const d = store.data.deleted;
  const idMap = new Map();
  const out = { roles: 0, channels: 0, members: 0, failed: 0 };

  for (const r of d.roles) {
    try {
      const role = await guild.roles.create({ name: r.name, color: r.color, hoist: r.hoist, mentionable: r.mentionable, permissions: BigInt(r.permissions), reason: 'Fix Raid restore' });
      idMap.set(r.oldId, role.id); out.roles++;
      for (const uid of r.memberIds) {
        const m = guild.members.cache.get(uid);
        if (m) { await m.roles.add(role).then(() => out.members++).catch(() => {}); }
      }
    } catch { out.failed++; }
  }

  const sorted = [...d.channels].sort((a, b) => (a.type === ChannelType.GuildCategory ? -1 : 0) - (b.type === ChannelType.GuildCategory ? -1 : 0));
  for (const c of sorted) {
    try {
      const parent = c.parentId ? (idMap.get(c.parentId) || (guild.channels.cache.has(c.parentId) ? c.parentId : null)) : null;
      const opts = {
        name: c.name, type: c.type, parent, reason: 'Fix Raid restore',
        permissionOverwrites: c.overwrites
          .map((o) => ({ id: idMap.get(o.id) || o.id, type: o.type, allow: BigInt(o.allow), deny: BigInt(o.deny) }))
          .filter((o) => o.type !== 0 || o.id === guild.id || guild.roles.cache.has(o.id)),
      };
      if (c.type === ChannelType.GuildText || c.type === ChannelType.GuildAnnouncement) { opts.topic = c.topic || undefined; opts.nsfw = c.nsfw; opts.rateLimitPerUser = c.rateLimitPerUser; }
      if (c.type === ChannelType.GuildVoice || c.type === ChannelType.GuildStageVoice) { if (c.bitrate) opts.bitrate = Math.min(c.bitrate, guild.maximumBitrate); opts.userLimit = c.userLimit || 0; }
      const ch = await guild.channels.create(opts);
      idMap.set(c.oldId, ch.id); out.channels++;
    } catch { out.failed++; }
  }

  d.channels = []; d.roles = []; store.save();
  return out;
}

/** lock/unlock every text channel for @everyone */
async function setLockdown(guild, on) {
  let n = 0;
  if (on) {
    store.data.lockedChannels = [];
    for (const ch of guild.channels.cache.values()) {
      if (ch.type !== ChannelType.GuildText && ch.type !== ChannelType.GuildAnnouncement) continue;
      if (ch.permissionsFor(guild.id)?.has(P.SendMessages) === false) continue; // already locked
      try { await ch.permissionOverwrites.edit(guild.id, { SendMessages: false }, { reason: 'Lockdown' }); store.data.lockedChannels.push(ch.id); n++; } catch {}
    }
  } else {
    for (const id of store.data.lockedChannels) {
      const ch = guild.channels.cache.get(id);
      if (ch) { try { await ch.permissionOverwrites.edit(guild.id, { SendMessages: null }, { reason: 'Lockdown lifted' }); n++; } catch {} }
    }
    store.data.lockedChannels = [];
  }
  store.data.settings.lockdown = on;
  store.save();
  return n;
}

module.exports = { snapshotRole, snapshotChannel, restoreDeleted, setLockdown };
