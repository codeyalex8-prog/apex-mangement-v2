// On every start: if the saved verification / prison settings were lost, re-discover the existing roles, channels and panels
// (by name and by the bot's own messages) so nothing has to be set up again.
const { ChannelType } = require('discord.js');
const store = require('./store');
const config = require('./config');

async function findPanel(ch, client, marker) {
  const msgs = await ch.messages.fetch({ limit: 30 }).catch(() => null);
  const m = msgs && [...msgs.values()].find((x) => x.author.id === client.user.id && JSON.stringify(x.components.map((c) => c.toJSON?.() ?? c)).includes(marker));
  return m?.id;
}
async function run(client) {
  const guild = client.guilds.cache.get(config.guildId); if (!guild) return;
  const role = (n) => guild.roles.cache.find((r) => !r.managed && r.name.toLowerCase() === n)?.id;
  const text = (n) => guild.channels.cache.find((c) => c.type === ChannelType.GuildText && c.name === n);
  const v = (store.data.verify ||= {}), p = (store.data.prison ||= {});
  const found = [];
  if (!v.unverifiedId && role('unverified')) { v.unverifiedId = role('unverified'); found.push('Unverified role'); }
  if (!v.verifiedId && role('verified')) { v.verifiedId = role('verified'); found.push('Verified role'); }
  const vc = (v.channelId && guild.channels.cache.get(v.channelId)) || text('verify');
  if (vc) { v.channelId = vc.id; if (!v.panelId || !(await vc.messages.fetch(v.panelId).catch(() => null))) { const id = await findPanel(vc, client, 'verify:'); if (id) { v.panelId = id; found.push('verify panel'); } } }
  if (!p.roleId && role('prisoner')) { p.roleId = role('prisoner'); found.push('Prisoner role'); }
  const pc = (p.channelId && guild.channels.cache.get(p.channelId)) || text('prison-appeal');
  if (pc) { p.channelId = pc.id; p.categoryId ||= pc.parentId; if (!p.panelId || !(await pc.messages.fetch(p.panelId).catch(() => null))) { const id = await findPanel(pc, client, 'appeal:open'); if (id) { p.panelId = id; found.push('appeal panel'); } } }
  if (found.length) { store.save(); console.log('[heal] recovered:', found.join(', ')); }
}
module.exports = { run };
