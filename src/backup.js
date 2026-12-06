// Keeps data.json safe even on hosts that wipe the disk on restart:
// it is uploaded to a Discord channel every few minutes and restored automatically when the file is missing.
const fs = require('fs');
const config = require('./config');
const store = require('./store');
const NAME = 'apex-data.json';
const chanId = () => process.env.BACKUP_CHANNEL_ID || config.channels.alerts || config.channels.general;

async function channel(client) { const id = chanId(); return id ? client.channels.fetch(id).catch(() => null) : null; }

async function restore(client) {
  if (store.loadedFromDisk) return false;
  const ch = await channel(client); if (!ch) return false;
  const msgs = await ch.messages.fetch({ limit: 50 }).catch(() => null); if (!msgs) return false;
  const m = [...msgs.values()].find((x) => x.author.id === client.user.id && x.attachments.some((a) => a.name === NAME));
  if (!m) return false;
  try {
    const url = m.attachments.find((a) => a.name === NAME).url;
    store.replace(await (await fetch(url)).json());
    console.log('[backup] restored data from Discord backup'); return true;
  } catch (e) { console.warn('[backup] restore failed:', e.message); return false; }
}

let busy = false;
async function backup(client, force = false) {
  if (busy || (!force && !store.isDirty())) return;
  busy = true;
  try {
    const ch = await channel(client); if (!ch) return;
    const old = await ch.messages.fetch({ limit: 30 }).catch(() => null);
    await ch.send({ content: `Data backup <t:${Math.floor(Date.now() / 1000)}:R>`, files: [{ attachment: Buffer.from(JSON.stringify(store.data)), name: NAME }], allowedMentions: { parse: [] } });
    if (old) for (const m of [...old.values()].filter((x) => x.author.id === client.user.id && x.attachments.some((a) => a.name === NAME)).slice(2)) m.delete().catch(() => {});
  } catch (e) { console.warn('[backup]', e.message); } finally { busy = false; }
}
function start(client) { setInterval(() => backup(client), 10 * 60e3); process.on('SIGTERM', () => backup(client, true)); }
module.exports = { restore, backup, start };
