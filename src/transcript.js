const { AttachmentBuilder, FileBuilder } = require('discord.js');
const config = require('./config');
const store = require('./store');
const { txt, makePanel } = require('./ui');
const { clip } = require('./util');

const walk = (o, out) => {
  if (!o || typeof o !== 'object') return;
  if (typeof o.content === 'string') out.push(o.content);
  for (const v of Object.values(o)) if (v && typeof v === 'object') walk(v, out);
};

async function build(channel, header) {
  const all = [];
  let before;
  for (let n = 0; n < 10; n++) {
    const batch = await channel.messages.fetch({ limit: 100, before }).catch(() => null);
    if (!batch?.size) break;
    all.push(...batch.values());
    before = batch.last().id;
  }
  all.reverse();
  const lines = all.map((m) => {
    const parts = [];
    if (m.content) parts.push(m.content);
    try { const out = []; walk(m.components?.map((c) => c.toJSON()), out); if (out.length) parts.push(out.join(' | ').replace(/\n/g, ' / ')); } catch {}
    for (const a of m.attachments.values()) parts.push(`[attachment: ${a.url}]`);
    return `[${m.createdAt.toISOString()}] ${m.author.tag}: ${parts.join(' ') || '[no text]'}`;
  });
  return `${header}\n${'='.repeat(50)}\n${lines.join('\n')}\n`;
}

const nextNumber = (slug) => {
  store.data.counters ||= {};
  store.data.counters[slug] = (store.data.counters[slug] || 0) + 1;
  store.save();
  return store.data.counters[slug];
};
const pad = (n) => String(n).padStart(4, '0');

/**
 * Sends a branded "ticket closed" transcript to the staff transcript channel AND the user's DMs.
 * kind: 'ticket' | 'appeal'
 */
async function send(client, { channel, kind, slug, number, type, userId, closedBy, reason }) {
  const name = `transcript-${slug}-${pad(number)}.txt`;
  const text = await build(channel, `${config.brand.name} transcript\nType: ${type}\nOpened by: ${userId}\nClosed by: ${closedBy}\nReason: ${reason}\nClosed: ${new Date().toISOString()}`);
  const label = kind === 'appeal' ? 'prison appeal' : 'ticket';

  const make = (forUser) => {
    const p = makePanel((c) => {
      c.addTextDisplayComponents(txt(
        `## ${forUser ? `Your ${label} was closed` : `${label[0].toUpperCase() + label.slice(1)} closed`}\n` +
        `> **Type:** ${type}\n${forUser ? '' : `> **Opened by:** <@${userId}>\n`}> **Closed by:** <@${closedBy}>\n> **Reason:** ${clip(reason, 300)}\n\n` +
        (forUser ? 'Thank you for contacting us! A copy of the conversation is attached below. We hope to see you again soon.' : 'Full conversation attached below.'),
      ));
      c.addFileComponents(new FileBuilder().setURL(`attachment://${name}`));
    });
    p.files.push(new AttachmentBuilder(Buffer.from(text, 'utf8'), { name }));
    p.allowedMentions = { parse: [] };
    return p;
  };

  const destId = kind === 'appeal' ? config.channels.appealTranscripts : config.channels.transcripts;
  if (destId) {
    try { await (await client.channels.fetch(destId)).send(make(false)); } catch (err) { console.warn('[transcript] channel send failed:', err.message); }
  }
  try { await (await client.users.fetch(userId)).send(make(true)); } catch {} // DMs closed
}

module.exports = { send, nextNumber, pad };
