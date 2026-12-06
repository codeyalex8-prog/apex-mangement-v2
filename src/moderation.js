const config = require('./config');
const store = require('./store');
const { log } = require('./logs');
const { fmtDur, who, clip } = require('./util');

const strikesOf = (id) => store.data.strikes[id] || 0;

function record(userId, entry) {
  (store.data.history[userId] ||= []).push({ ...entry, ts: Date.now() });
  store.save();
}

const logMod = (client, title, body, ping = false) => log(client, 'mod', title, body, { icon: 'mod', ping });

async function dm(user, text) {
  try { await user.send(text); } catch {}
}

async function applyStep(guild, user, step, reason, total) {
  const member = await guild.members.fetch(user.id).catch(() => null);
  const why = `Strike ${total}: ${clip(reason, 150)}`;
  try {
    if (step.action === 'timeout') {
      if (!member?.moderatable) return `Could not time out (missing permission / hierarchy)`;
      await member.timeout(step.ms, why);
    } else if (step.action === 'kick') {
      if (!member?.kickable) return 'Could not kick (missing permission / hierarchy)';
      await dm(user, `You were kicked from **${guild.name}** after reaching ${total} strikes.`);
      await member.kick(why);
    } else if (step.action === 'tempban') {
      await dm(user, `You were temporarily banned from **${guild.name}** (${fmtDur(step.ms)}) after reaching ${total} strikes.`);
      await guild.members.ban(user.id, { reason: why });
      store.data.tempbans[user.id] = Date.now() + step.ms;
      store.save();
    } else if (step.action === 'ban') {
      await dm(user, `You were permanently banned from **${guild.name}** after reaching ${total} strikes.`);
      await guild.members.ban(user.id, { reason: why });
    }
    record(user.id, { type: step.action, reason: `Strike ladder (${total} strikes): ${step.label}`, mod: 'Strike System' });
    return step.label;
  } catch (err) {
    return `Failed to apply ${step.label}: ${err.message}`;
  }
}

/** Adds strikes. Actions fire when the running total CROSSES a ladder threshold, so manual + auto strikes stack. */
async function addStrike(guild, user, amount, reason, mod, { extra = '' } = {}) {
  const before = strikesOf(user.id);
  const after = before + amount;
  store.data.strikes[user.id] = after;
  record(user.id, { type: 'strike', reason, mod, strikes: after, amount });

  const step = [...config.ladder].reverse().find((s) => before < s.at && after >= s.at);
  const actionText = step ? await applyStep(guild, user, step, reason, after) : null;

  const next = config.ladder.find((s) => s.at > after);
  await dm(user, `You received **${amount} strike${amount > 1 ? 's' : ''}** in **${guild.name}**.\nReason: ${clip(reason, 300)}\nTotal strikes: **${after}/15**${actionText ? `\nAction taken: **${actionText}**` : ''}${next ? `\nNext punishment at ${next.at} strikes: ${next.label}` : ''}`);
  await logMod(guild.client, `Strike added - ${amount > 1 ? amount + ' strikes' : '1 strike'}`,
    `**User:** <@${user.id}> (${user.tag ?? user.username})\n**By:** ${who(mod)}\n**Reason:** ${clip(reason, 500)}\n**Total:** ${before} -> **${after}**${actionText ? `\n**Action:** ${actionText}` : ''}${extra ? `\n${extra}` : ''}`);
  return { before, after, step, actionText };
}

async function removeStrike(guild, user, amount, reason, mod) {
  const before = strikesOf(user.id);
  const after = Math.max(0, before - amount);
  store.data.strikes[user.id] = after;
  record(user.id, { type: 'removestrike', reason, mod, strikes: after, amount: before - after });
  await logMod(guild.client, 'Strike removed', `**User:** <@${user.id}>\n**By:** ${who(mod)}\n**Reason:** ${clip(reason, 400)}\n**Total:** ${before} -> **${after}**`);
  return after;
}

async function warn(guild, user, reason, mod) {
  record(user.id, { type: 'warn', reason, mod });
  await dm(user, `You received a **warning** in **${guild.name}**.\nReason: ${clip(reason, 400)}`);
  await logMod(guild.client, 'Warning issued', `**User:** <@${user.id}>\n**By:** ${who(mod)}\n**Reason:** ${clip(reason, 500)}`);
}

/** unban people whose temp ban ran out - called on an interval */
async function tick(client) {
  const guild = client.guilds.cache.get(config.guildId);
  if (!guild) return;
  for (const [id, until] of Object.entries(store.data.tempbans)) {
    if (Date.now() < until) continue;
    delete store.data.tempbans[id];
    store.save();
    try {
      await guild.members.unban(id, 'Temporary ban expired');
      record(id, { type: 'unban', reason: 'Temporary ban expired', mod: 'Strike System' });
      await logMod(client, 'Temp ban expired', `<@${id}> was automatically unbanned.`);
    } catch {}
  }
}

module.exports = { addStrike, removeStrike, warn, record, strikesOf, logMod, tick, dm };
