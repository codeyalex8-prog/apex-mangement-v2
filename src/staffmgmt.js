// Shared helpers for infractions + promotions
const config = require('./config');
const store = require('./store');
const { ids, isOwner } = require('./util');

const hasAny = (m, list) => ids(list).some((id) => m.roles.cache.has(id));
const top = (m) => (isOwner(m.id, m.guild) ? Infinity : m.roles.highest.position);

/** server owner / OWNER_IDS always count as allowed to use staff-management commands */
const fallback = (m) => hasAny(m, [process.env.QUOTA_ROLE_ID || '1567315859117047898', ...ids(config.roles.staff), ...config.roles.senior]) || m.permissions.has('ManageRoles');
const canInfract = (m) => isOwner(m.id, m.guild) || (config.roles.infract.length ? hasAny(m, config.roles.infract) : fallback(m));
const canInfractSevere = (m) => isOwner(m.id, m.guild) || (ids(config.roles.infractSevere).length ? hasAny(m, config.roles.infractSevere) : canInfract(m));
const canPromote = (m) => isOwner(m.id, m.guild) || (config.roles.promote.length ? hasAny(m, config.roles.promote) : fallback(m));

/** the promotion ladder from .env (lowest -> highest), only roles that exist in the guild */
const ladder = (guild) => {
  const set = ids(config.roles.promotionLadder).map((id) => guild.roles.cache.get(id)).filter(Boolean);
  // PROMOTION_ROLE_IDS empty -> every normal role the bot can actually manage (so the list is never empty)
  const roles = set.length ? set : [...guild.roles.cache.filter((r) => r.id !== guild.id && !r.managed && r.position < guild.members.me.roles.highest.position).values()];
  return roles.sort((a, b) => a.position - b.position);
};

/** the member's current highest ladder role (or null) */
const currentRank = (guild, member) => ladder(guild).filter((r) => member.roles.cache.has(r.id)).pop() || null;

const rec = (bucket, userId, entry) => {
  const list = ((store.data[bucket] ||= {})[userId] ||= []);
  const id = `${Date.now().toString(36)}${Math.floor(Math.random() * 1296).toString(36)}`;
  list.push({ id, at: Date.now(), ...entry });
  store.save();
  return id;
};

module.exports = { canInfract, canInfractSevere, canPromote, ladder, currentRank, rec, top, hasAny };
