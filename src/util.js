const config = require('./config');

function parseDuration(str = '') {
  const units = { s: 1, m: 60, h: 3600, d: 86400, w: 604800 };
  let total = 0;
  for (const [, n, u] of str.toLowerCase().matchAll(/(\d+)\s*([smhdw])/g)) total += Number(n) * units[u];
  return total * 1000;
}
function fmtDur(ms) {
  const s = Math.round(ms / 1000);
  const d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600), m = Math.floor((s % 3600) / 60);
  return [d && `${d}d`, h && `${h}h`, m && `${m}m`].filter(Boolean).join(' ') || `${s}s`;
}
const hasAny = (member, ids) => ids.some((id) => member.roles.cache.has(id));
const isOwner = (id, guild) => config.ownerIds.includes(id) || guild?.ownerId === id;
const isMod = (m) => isOwner(m.id, m.guild) || hasAny(m, config.roles.mod) || hasAny(m, config.roles.senior);
const isSenior = (m) => isOwner(m.id, m.guild) || hasAny(m, config.roles.senior);
const isAppealStaff = (m) => isOwner(m.id, m.guild) || hasAny(m, config.roles.appealStaff) || hasAny(m, config.roles.appealAccept);
const canAccept = (m) => isOwner(m.id, m.guild) || hasAny(m, config.roles.appealAccept);
const trusted = (id, guild) => isOwner(id, guild) || config.whitelist.includes(id) || id === guild.client.user.id;
/** "id", "id1,id2" or an array -> clean array of valid IDs. A comma list in a single-role .env var can no longer crash anything. */
const ids = (v) => (Array.isArray(v) ? v : String(v || '').split(/[,\s]+/)).map((x) => String(x).trim()).filter((x) => /^\d{15,22}$/.test(x));
const roleMentions = (v) => ids(v).map((id) => `<@&${id}>`).join(' ');
const who = (v) => (/^\d+$/.test(String(v)) ? `<@${v}>` : v || 'Unknown');
const clip = (s, n = 900) => (s && s.length > n ? s.slice(0, n - 3) + '...' : s || '');

/** can `mod` act on `target`? (hierarchy + protected users) */
function canAct(mod, target) {
  if (target.id === mod.id) return false;
  if (isOwner(target.id, mod.guild) || target.id === mod.client.user.id) return false;
  if (isOwner(mod.id, mod.guild)) return true;
  return mod.roles.highest.position > target.roles.highest.position;
}

module.exports = { ids, roleMentions, parseDuration, fmtDur, isOwner, isMod, isSenior, isAppealStaff, canAccept, trusted, who, clip, canAct };
