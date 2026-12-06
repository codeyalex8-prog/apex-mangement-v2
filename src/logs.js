const config = require('./config');
const { t } = require('./emojis');
const { txt, makePanel } = require('./ui');

/** key: general | mod | message | alerts | tickets  (falls back to the general log channel) */
async function log(client, key, title, body, { icon = 'log', ping = false } = {}) {
  const id = config.channels[key] || config.channels.general;
  if (!id) return;
  try {
    const ch = await client.channels.fetch(id);
    const pings = ping ? [...config.ownerIds.map((u) => `<@${u}>`), require('./util').roleMentions(config.roles.alertPing)].filter(Boolean).join(' ') : '';
    const text = `### ${t(icon, title)}\n${body}${pings ? `\n${pings}` : ''}`.slice(0, 3900);
    await ch.send({
      ...makePanel((c) => c.addTextDisplayComponents(txt(text)), { banner: false, footer: false }),
      allowedMentions: ping ? { users: config.ownerIds, roles: require('./util').ids(config.roles.alertPing) } : { parse: [] },
    });
  } catch (err) {
    console.warn(`[logs:${key}]`, err.message);
  }
}
module.exports = { log };
