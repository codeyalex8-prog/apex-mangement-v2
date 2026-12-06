const { AuditLogEvent: A, PermissionFlagsBits } = require('discord.js');
const config = require('../config');
const store = require('../store');
const { log } = require('../logs');
const prison = require('../prison');
const { trusted, fmtDur } = require('../util');
const moderation = require('../moderation');

const hits = new Map();
function hit(key, windowMs) {
  const now = Date.now();
  const arr = (hits.get(key) || []).filter((x) => now - x < windowMs);
  arr.push(now);
  hits.set(key, arr);
  return arr.length;
}

// ---- mass-ban victim tracking: who each (untrusted) executor banned recently, so we can undo it ----
const victims = new Map();   // executorId -> [{ id, t }]
const reverting = new Map(); // executorId -> timestamp until which every further ban they make is undone instantly
const REVERT_FOR = 2 * 60e3;

function trackBan(uid, targetId, windowMs) {
  const now = Date.now();
  const arr = (victims.get(uid) || []).filter((x) => now - x.t < windowMs);
  arr.push({ id: targetId, t: now });
  victims.set(uid, arr);
}

async function unbanVictims(guild, ids, offender) {
  let ok = 0;
  for (const id of new Set(ids)) {
    try {
      await guild.members.unban(id, 'Anti-Nuke: mass ban reverted');
      moderation.record(id, { type: 'unban', reason: `Anti-Nuke reverted a mass ban by ${offender}`, mod: 'Anti-Nuke' });
      ok++;
    } catch { /* already unbanned / unknown */ }
  }
  return ok;
}

const LIMITS = {
  [A.RoleDelete]: ['roleDelete', 'roles deleted'],
  [A.ChannelDelete]: ['channelDelete', 'channels deleted'],
  [A.WebhookCreate]: ['webhookCreate', 'webhooks created'],
  [A.MemberBanAdd]: ['massBan', 'members banned'],
  [A.MemberKick]: ['massKick', 'members kicked'],
  [A.RoleCreate]: ['create', 'roles created'],
  [A.ChannelCreate]: ['create', 'channels created'],
};

const summary = (entry) => `Action: ${A[entry.action]}\nExecutor: ${entry.executor?.tag ?? entry.executorId} (${entry.executorId})\nTarget ID: ${entry.targetId ?? 'n/a'}\nChanges: ${entry.changes?.map((c) => `${c.key}`).join(', ') || 'n/a'}\nLogged at: ${new Date().toISOString()}`;

async function punish(guild, userId, reason, entry, extraTargets = []) {
  const level = store.data.settings.level;
  const evidence = { text: summary(entry), attachments: [] };
  const res = await prison.jail(guild, userId, { reason, evidence, by: 'Anti-Nuke' });
  const lines = [`**Offender:** <@${userId}> (${userId})`, `**Reason:** ${reason}`, `**Level:** ${config.securityLevels[level].name}`,
    `**Result:** ${res.ok ? `Imprisoned, ${res.roles} roles removed${res.stripped ? '' : ' (STRIP FAILED - hierarchy)'}` : res.error}`];

  for (const target of extraTargets) {
    if (!target || trusted(target, guild)) continue;
    const r = await prison.jail(guild, target, { reason: `${reason} (recipient of the permissions)`, evidence, by: 'Anti-Nuke' });
    lines.push(`**Recipient:** <@${target}> - ${r.ok ? 'imprisoned' : r.error}`);
  }
  lines.push('Use `/fixraid` to restore deleted roles/channels.');
  await log(guild.client, 'alerts', 'ANTI-NUKE TRIGGERED', lines.join('\n'), { icon: 'alert', ping: true });
}

async function onAudit(entry, guild) {
  if (!store.data.settings.antinuke) return;
  const uid = entry.executorId;
  if (!uid || trusted(uid, guild)) return;
  const lvl = config.securityLevels[store.data.settings.level];

  // ---- permission escalation (instant on every level) ----
  if (entry.action === A.MemberRoleUpdate) {
    const added = entry.changes?.find((c) => c.key === '$add')?.new || [];
    const admin = added.map((r) => guild.roles.cache.get(r.id)).filter((r) => r?.permissions.has(PermissionFlagsBits.Administrator));
    if (admin.length) return punish(guild, uid, `Gave administrator role(s) (${admin.map((r) => r.name).join(', ')}) without authorisation`, entry, [entry.targetId]);
  }
  if (entry.action === A.RoleUpdate) {
    const ch = entry.changes?.find((c) => c.key === 'permissions');
    if (ch && ch.new !== undefined && (BigInt(ch.new) & PermissionFlagsBits.Administrator) && !(BigInt(ch.old || 0) & PermissionFlagsBits.Administrator))
      return punish(guild, uid, 'Granted Administrator permission to a role without authorisation', entry);
  }
  if (entry.action === A.BotAdd) {
    const bot = await guild.members.fetch(entry.targetId).catch(() => null);
    if (bot) await bot.kick('Unauthorised bot add').catch(() => {});
    return punish(guild, uid, `Added an unauthorised bot (${bot?.user.tag ?? entry.targetId})`, entry);
  }

  // ---- rate based ----
  const lim = LIMITS[entry.action];
  if (!lim) return;
  const [key, label] = lim;
  const isBan = entry.action === A.MemberBanAdd && entry.targetId;

  // after a mass ban was caught, anything else this person bans in the next 2 minutes is undone straight away
  if (isBan && (reverting.get(uid) || 0) > Date.now()) {
    const n = await unbanVictims(guild, [entry.targetId], uid);
    if (n) await log(guild.client, 'alerts', 'Ban reverted', `<@${uid}> banned <@${entry.targetId}> after being flagged - **unbanned automatically**.`, { icon: 'shield' });
    return;
  }
  if (isBan) trackBan(uid, entry.targetId, lvl.window);

  const count = hit(`${key}:${uid}`, lvl.window);
  if (count >= lvl[key]) {
    hits.delete(`${key}:${uid}`);
    const banned = isBan ? (victims.get(uid) || []).map((x) => x.id) : [];
    if (isBan) { victims.delete(uid); reverting.set(uid, Date.now() + REVERT_FOR); }
    await punish(guild, uid, `${count} ${label} within ${fmtDur(lvl.window)}`, entry);
    if (banned.length) {
      const n = await unbanVictims(guild, banned, uid);
      await log(guild.client, 'alerts', 'Mass ban reverted', `Unbanned **${n}/${new Set(banned).size}** member(s) that <@${uid}> banned.\nFurther bans by them are undone automatically for 2 minutes.`, { icon: 'shield' });
    }
  }
}

module.exports = { onAudit };
