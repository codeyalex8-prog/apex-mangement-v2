/**
 * Per-moderator rate limits.
 * Moderation commands run AS THE BOT, so the audit log shows the bot (trusted) as the actor and Anti-Nuke
 * can never see a rogue or hacked moderator abusing /ban, /kick, /strike etc. This closes that gap:
 * every moderator gets a budget per rolling window; past it the action is refused and the owners are pinged.
 * Owners, the server owner and the security whitelist are exempt. Senior mods get double the budget.
 */
const config = require('../config');
const { trusted, isSenior } = require('../util');
const { log } = require('../logs');
const { quick } = require('../ui');

const used = new Map();     // `${userId}:${key}` -> [{ t, w }]
const alerted = new Map();  // `${userId}:${key}` -> last alert timestamp

/** returns true if allowed (and counts it). Otherwise replies, alerts the owners and returns false. */
async function consume(i, key, weight = 1) {
  const L = config.modLimits;
  const base = L[key];
  if (!base || trusted(i.user.id, i.guild)) return true;

  const limit = isSenior(i.member) ? base * 2 : base;
  const now = Date.now();
  const id = `${i.user.id}:${key}`;
  const list = (used.get(id) || []).filter((x) => now - x.t < L.windowMs);
  const total = list.reduce((a, x) => a + x.w, 0);

  if (total + weight > limit) {
    used.set(id, list);
    if (now - (alerted.get(id) || 0) > L.windowMs) {
      alerted.set(id, now);
      log(i.client, 'alerts', 'MODERATOR RATE LIMIT HIT',
        `<@${i.user.id}> tried to use **${key}** past their limit (**${total}/${limit}** used in the last ${Math.round(L.windowMs / 60000)} min).\n` +
        `Command: \`/${i.commandName || 'panel'}\` in <#${i.channelId}>\nThe action was **blocked**. If this is not expected, their account may be compromised.`,
        { icon: 'alert', ping: true });
    }
    await i.reply(quick(`You have hit the moderation limit for **${key}** (${limit} per ${Math.round(L.windowMs / 60000)} minutes). The owners were notified. Ask an owner if you need to do more.`)).catch(() => {});
    return false;
  }
  list.push({ t: now, w: weight });
  used.set(id, list);
  return true;
}

module.exports = { consume };
