const fs = require('fs');
const path = require('path');
const { Client, Events, GatewayIntentBits, Partials, REST, Routes, Collection, MessageFlags } = require('discord.js');
const config = require('./config');
const emojis = require('./emojis');
const tickets = require('./handlers/order');
const giveaway = require('./commands/giveaway');
const owner = require('./commands/owner');
const prison = require('./prison');
const moderation = require('./moderation');
const events = require('./events');
const verification = require('./verification');
const { isOwner, clip, ids, roleMentions } = require('./util');
const { log } = require('./logs');
const fun = require('./commands/fun');
const extras = require('./commands/extras');
const extras2names = require('./commands/extras2').names || new Set();

if (!config.token || !config.clientId || !config.guildId) {
  console.error('Missing DISCORD_TOKEN / CLIENT_ID / GUILD_ID in .env');
  process.exit(1);
}

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds, GatewayIntentBits.GuildMembers, GatewayIntentBits.GuildModeration,
    GatewayIntentBits.GuildMessages, GatewayIntentBits.MessageContent, GatewayIntentBits.GuildVoiceStates,
    GatewayIntentBits.GuildWebhooks,
  ],
  partials: [Partials.Message, Partials.Channel],
});
client.commands = new Collection();

const dir = path.join(__dirname, 'commands');
for (const file of fs.readdirSync(dir).filter((f) => f.endsWith('.js'))) {
  const mod = require(path.join(dir, file));
  for (const cmd of mod.commands || [mod]) if (cmd.data) client.commands.set(cmd.data.name, cmd);
}

client.once(Events.ClientReady, async () => {
  console.log(`Logged in as ${client.user.tag}`);
  await emojis.load(client);
  const backup = require('./backup');
  await backup.restore(client);
  backup.start(client);
  const rest = new REST().setToken(config.token);
  const first = ['promote', 'demote', 'infract', 'revokeinfraction', 'staffhistory', 'qotd', 'blacklist', 'paidads', 'ourad', 'partnerships', 'media', 'que', 'quota', 'bump', 'leaderboard', 'adreview', 'blacklistcheck', 'unblacklist', 'counting', 'aicheck', 'rank', 'levels'];
  // Discord allows max 100 commands per server: staff/new ones first, joke commands last (those are dropped if over the limit)
  const low = ['hug', 'ship', 'mock', 'compliment', '8ball', 'rps', 'coinflip', 'roll', 'wyr', 'joke', 'fact', 'pick', 'choose', 'rate', 'randommember', 'qr', 'palette'];
  const rank = (n) => (first.includes(n) ? 0 : low.includes(n) ? 2 : 1);
  let list = [...client.commands.values()].sort((a, b) => rank(a.data.name) - rank(b.data.name));
  if (list.length > 100) { console.warn(`[commands] ${list.length} commands but Discord allows 100 per server - dropping: ${list.slice(100).map((c) => c.data.name).join(', ')}`); list = list.slice(0, 100); }
  try {
    await rest.put(Routes.applicationGuildCommands(config.clientId, config.guildId), { body: list.map((c) => c.data.toJSON()) });
  } catch (e) { console.error('[commands] REGISTRATION FAILED:', e.message, JSON.stringify(e.rawError?.errors || {}).slice(0, 600)); }
  console.log(`Registered ${client.commands.size} commands`);
  log(client, 'alerts', 'Bot online', `**${client.user.tag}** started and is ready.\n**Commands:** ${client.commands.size} | **Servers:** ${client.guilds.cache.size} | **Ping:** ${client.ws.ping}ms`, { icon: 'check' });
  try { await client.guilds.cache.get(config.guildId)?.members.fetch(); } catch (e) { console.warn('[members] fetch failed:', e.message); }
  owner.applyPresence(client);
  require('./commands/ownerpanel').hook(client); // keeps already-posted owner panels working after restarts
  events.register(client);
  require('./heal').run(client).catch((e) => console.warn('[heal]', e.message));
  extras.register(client);
  require('./commands/apexextras').register(client);
  require('./commands/levels').register(client);
  setInterval(() => giveaway.tick(client), 10_000);
  setInterval(() => moderation.tick(client), 30_000);
  setInterval(() => housekeeping(client), 60_000);
  setInterval(() => fun.tickReminders(client), 10_000);
});

/** every minute: drop tickets whose channel was deleted, remind about idle tickets, keep the live counter correct */
async function housekeeping(client) {
  const guild = client.guilds.cache.get(config.guildId);
  if (!guild) return;
  const store = require('./store');
  for (const [id, tk] of Object.entries(store.data.tickets)) {
    if (tk.status !== 'open') continue;
    if (!guild.channels.cache.has(id)) { tk.status = 'closed'; store.save(); continue; }
    const idle = Date.now() - (tk.lastMsg || tk.createdAt);
    if (idle > 24 * 3600e3 && !tk.reminded) {
      tk.reminded = true; store.save();
      const target = tk.lastBy === 'staff' ? `<@${tk.userId}>` : tk.claimedBy ? `<@${tk.claimedBy}>` : roleMentions(config.roles.staff);
      guild.channels.cache.get(id)?.send({ content: `${target} This ticket has had **no activity for 24 hours**. Please reply or close it if it's no longer needed.`, allowedMentions: { parse: ['users', 'roles'] } }).catch(() => {});
    }
  }

  // optional: kick members who never verified
  const v = store.data.verify;
  if (config.verifyKickDays && v?.unverifiedId) {
    for (const m of guild.members.cache.values()) {
      if (m.user.bot || !m.roles.cache.has(v.unverifiedId) || !m.kickable) continue;
      if (Date.now() - m.joinedTimestamp > config.verifyKickDays * 86400e3) {
        await m.send(`You were removed from **${guild.name}** for not verifying within ${config.verifyKickDays} days. You're welcome to rejoin and verify.`).catch(() => {});
        await m.kick('Did not verify in time').catch(() => {});
      }
    }
  }
}

client.on(Events.MessageCreate, (m) => {
  const tk = require('./store').data.tickets[m.channelId];
  if (!tk || tk.status !== 'open' || m.author.bot) return;
  tk.lastMsg = Date.now(); tk.reminded = false; tk.lastBy = m.author.id === tk.userId ? 'client' : 'staff';
  if (m.author.id === tk.userId) require('./ticketai').watchMood(m, tk).catch(() => {});
});

client.on(Events.InteractionCreate, async (i) => {
  try {
    if (i.isAutocomplete()) return await client.commands.get(i.commandName)?.autocomplete?.(i);
    if (i.isChatInputCommand()) {
      if ((require('./store').data.disabledCommands || []).includes(i.commandName) && !isOwner(i.user.id, i.guild)) return await i.reply({ content: 'This command is currently disabled by the owner.', flags: MessageFlags.Ephemeral });
      // everyone-commands only work in the commands channel (owner + the one bypass role are exempt)
      if ((fun.names.has(i.commandName) || extras.names.has(i.commandName) || extras2names.has(i.commandName)) && config.commandsChannel && i.channelId !== config.commandsChannel && !isOwner(i.user.id, i.guild) && !ids(config.commandsBypassRole).some((id) => i.member?.roles?.cache?.has(id)))
        return await i.reply({ content: `Please use this command in <#${config.commandsChannel}>.`, flags: MessageFlags.Ephemeral });
      return await client.commands.get(i.commandName)?.execute(i);
    }
    const ns = i.customId?.split(':')[0];
    if (ns === 'gw') return await giveaway.handleButton(i);
    if (ns === 'verify') return await verification.handle(i);
    if (ns === 'appeal') return await prison.handleAppeal(i);
    if (['support', 'info', 'ticket'].includes(ns)) return await tickets.handle(i);
  } catch (err) {
    console.error(err);
    log(client, 'alerts', 'Bot error', `**Where:** ${i.isChatInputCommand() ? `/${i.commandName}` : i.customId} by <@${i.user.id}> in <#${i.channelId}>\n\`\`\`${clip(err.stack || String(err), 1500)}\`\`\``, { icon: 'alert', ping: true });
    const msg = { content: 'Something went wrong - please try again.', flags: MessageFlags.Ephemeral };
    if (i.deferred || i.replied) i.followUp(msg).catch(() => {}); else i.reply(msg).catch(() => {});
  }
});

/* ---- alerts: errors, crashes, start / stop ---- */
process.on('unhandledRejection', (e) => {
  console.error('[unhandled]', e);
  log(client, 'alerts', 'Unhandled error', `\`\`\`${clip(e?.stack || String(e), 1700)}\`\`\``, { icon: 'alert', ping: true });
});
client.on(Events.Error, (e) => { console.error('[client]', e); log(client, 'alerts', 'Client error', `\`\`\`${clip(e?.stack || String(e), 1700)}\`\`\``, { icon: 'alert', ping: true }); });
client.on(Events.ShardDisconnect, (ev, id) => console.warn(`[shard ${id}] disconnected (${ev?.code})`));
client.on(Events.ShardResume, () => log(client, 'alerts', 'Connection restored', 'The bot reconnected to Discord.', { icon: 'check' }));

let stopping = false;
async function shutdown(reason, code = 0) {
  if (stopping) return; stopping = true;
  try { await Promise.race([log(client, 'alerts', 'Bot stopping', `**Reason:** ${reason}`, { icon: 'alert', ping: code !== 0 }), new Promise((r) => setTimeout(r, 4000))]); } catch {}
  try { await client.destroy(); } catch {}
  process.exit(code);
}
process.on('SIGINT', () => shutdown('Manual stop (SIGINT)'));
process.on('SIGTERM', () => shutdown('Process terminated (SIGTERM / host restart)'));
process.on('uncaughtException', (e) => { console.error('[fatal]', e); shutdown(`CRASH - ${clip(e?.stack || String(e), 1500)}`, 1); });

client.login(config.token);
