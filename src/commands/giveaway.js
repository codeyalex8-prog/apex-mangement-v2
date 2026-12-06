const { SlashCommandBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle, MessageFlags, PermissionFlagsBits } = require('discord.js');
const store = require('../store');
const { e, t, withEmoji } = require('../emojis');
const { txt, sep, makePanel } = require('../ui');

const EPH = MessageFlags.Ephemeral;

function parseDuration(str) {
  const units = { s: 1, m: 60, h: 3600, d: 86400, w: 604800 };
  let total = 0;
  for (const [, n, u] of str.toLowerCase().matchAll(/(\d+)\s*([smhdw])/g)) total += Number(n) * units[u];
  return total * 1000;
}

function payload(g) {
  const ts = Math.floor(g.endsAt / 1000);
  const winners = g.ended
    ? g.winnerIds.length ? g.winnerIds.map((id) => `<@${id}>`).join(', ') : 'No valid entries'
    : `${g.winners}`;
  return makePanel((c) => {
    c.addTextDisplayComponents(txt(`## ${t('gift', g.prize)}`));
    c.addTextDisplayComponents(txt(`${g.requirement || 'Click the button below to enter!'}\nThis prize has been sponsored by <@${g.sponsor}>`));
    c.addSeparatorComponents(sep());
    c.addTextDisplayComponents(txt(
      `${t('party', `**Winners:** ${winners}`)}\n${t('calendar', `**${g.ended ? 'Ended' : 'Ends'}:** <t:${ts}:R> (<t:${ts}:f>)`)}`,
    ));
    c.addActionRowComponents(new ActionRowBuilder().addComponents(
      withEmoji(new ButtonBuilder().setCustomId(`gw:join:${g.id}`).setLabel('Join Giveaway').setStyle(ButtonStyle.Primary).setDisabled(g.ended), 'gift'),
      new ButtonBuilder().setCustomId(`gw:count:${g.id}`).setLabel(`${g.participants.length} Participants`).setStyle(ButtonStyle.Secondary).setDisabled(true),
    ));
  }, { banner: false });
}

function pick(g) {
  const pool = [...g.participants];
  const out = [];
  while (out.length < g.winners && pool.length) out.push(pool.splice(Math.floor(Math.random() * pool.length), 1)[0]);
  return out;
}

async function getMessage(client, g) {
  const ch = await client.channels.fetch(g.channelId);
  return { ch, msg: await ch.messages.fetch(g.messageId) };
}

async function finish(client, g, reroll = false) {
  g.ended = true;
  g.winnerIds = pick(g);
  store.save();
  try {
    const { ch, msg } = await getMessage(client, g);
    await msg.edit(payload(g));
    const text = g.winnerIds.length
      ? `${t('party', `${reroll ? 'New winner(s)' : 'Congratulations'} ${g.winnerIds.map((id) => `<@${id}>`).join(', ')}! You won **${g.prize}**`)}\n-# Sponsored by <@${g.sponsor}>`
      : `No valid entries for **${g.prize}**, so no winner could be picked.`;
    await ch.send({ ...makePanel((c) => c.addTextDisplayComponents(txt(text)), { banner: false, footer: false }), allowedMentions: { users: g.winnerIds } });
  } catch (err) {
    console.warn('[giveaway] finish failed:', err.message);
  }
}

/** called every 10s from index.js */
async function tick(client) {
  for (const g of Object.values(store.data.giveaways)) if (!g.ended && Date.now() >= g.endsAt) await finish(client, g);
}

async function handleButton(i) {
  const [, action, id] = i.customId.split(':');
  const g = store.data.giveaways[id];
  if (!g || g.ended) return i.reply({ content: 'This giveaway has ended.', flags: EPH });
  if (action !== 'join') return;
  if (g.participants.includes(i.user.id)) return i.reply({ content: `${t('check', "You're already entered - good luck!")}`, flags: EPH });
  g.participants.push(i.user.id);
  store.save();
  return i.update(payload(g));
}

module.exports = {
  tick, handleButton, finish,
  data: new SlashCommandBuilder()
    .setName('giveaway')
    .setDescription('Manage giveaways')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .addSubcommand((s) => s.setName('start').setDescription('Start a giveaway')
      .addStringOption((o) => o.setName('prize').setDescription('Prize').setRequired(true))
      .addStringOption((o) => o.setName('duration').setDescription('e.g. 30m, 2h, 1d12h').setRequired(true))
      .addIntegerOption((o) => o.setName('winners').setDescription('Number of winners').setMinValue(1).setMaxValue(20))
      .addUserOption((o) => o.setName('sponsor').setDescription('Sponsor (defaults to you)'))
      .addStringOption((o) => o.setName('requirement').setDescription('Requirement text shown on the giveaway')))
    .addSubcommand((s) => s.setName('end').setDescription('End a giveaway early')
      .addStringOption((o) => o.setName('id').setDescription('Giveaway ID').setRequired(true)))
    .addSubcommand((s) => s.setName('reroll').setDescription('Reroll winners of an ended giveaway')
      .addStringOption((o) => o.setName('id').setDescription('Giveaway ID').setRequired(true))),

  async execute(i) {
    const sub = i.options.getSubcommand();

    if (sub === 'start') {
      const ms = parseDuration(i.options.getString('duration'));
      if (!ms) return i.reply({ content: 'Invalid duration. Try `30m`, `2h` or `1d12h`.', flags: EPH });
      const g = {
        id: Date.now().toString(36), prize: i.options.getString('prize'), winners: i.options.getInteger('winners') ?? 1,
        sponsor: (i.options.getUser('sponsor') ?? i.user).id, requirement: i.options.getString('requirement'),
        endsAt: Date.now() + ms, participants: [], ended: false, winnerIds: [], channelId: i.channelId,
      };
      const msg = await i.channel.send(payload(g));
      g.messageId = msg.id;
      store.data.giveaways[g.id] = g;
      store.save();
      return i.reply({ content: `Giveaway started! ID: \`${g.id}\``, flags: EPH });
    }

    const g = store.data.giveaways[i.options.getString('id')];
    if (!g) return i.reply({ content: 'Giveaway not found.', flags: EPH });

    if (sub === 'end') {
      if (g.ended) return i.reply({ content: 'Already ended.', flags: EPH });
      await finish(i.client, g);
      return i.reply({ content: 'Giveaway ended.', flags: EPH });
    }
    if (sub === 'reroll') {
      if (!g.ended) return i.reply({ content: 'End it first.', flags: EPH });
      await finish(i.client, g, true);
      return i.reply({ content: 'Rerolled.', flags: EPH });
    }
  },
};
