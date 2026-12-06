// Arcane-style leveling: 1 message = 1 point (3s anti-spam), 50 levels, level-up posts in the levels channel.
const { SlashCommandBuilder } = require('discord.js');
const store = require('../store');
const { t } = require('../emojis');
const { quick } = require('../ui');
const { ids } = require('../util');

const CH = process.env.LEVEL_CHANNEL_ID || '1574136875017314496';
const MAX = 50;
// messages needed: level 1 = 1 msg, 5 = 20, 10 = 45, 20 = 100, 30 = 200, 40 = 350, 50 = 600 (in-between levels are smoothly interpolated)
const MILE = [[1, 1], [5, 20], [10, 45], [20, 100], [30, 200], [40, 350], [50, 600]];
const req = (L) => { if (L <= 0) return 0; for (let k = 1; k < MILE.length; k++) { const [l1, m1] = MILE[k - 1], [l2, m2] = MILE[k]; if (L <= l2) return Math.ceil(m1 + ((L - l1) / (l2 - l1)) * (m2 - m1)); } return MILE[MILE.length - 1][1]; };
const levelFor = (n) => { for (let L = MAX; L >= 1; L--) if (n >= req(L)) return L; return 0; };
// optional role rewards: LEVEL_ROLES=5:roleId,10:roleId,20:roleId
const rewards = Object.fromEntries((process.env.LEVEL_ROLES || '').split(',').map((x) => x.trim().split(':')).filter((p) => p[0] && ids(p[1]).length).map(([l, r]) => [Number(l), r]));

const D = () => (store.data.levels ||= {});
const last = new Map();
const NOPING = { allowedMentions: { parse: [] } };
const bar = (p) => `${'█'.repeat(Math.round(p * 10))}${'░'.repeat(10 - Math.round(p * 10))}`;

async function onMessage(m) {
  if (m.author.bot || !m.guild) return;
  if (Date.now() - (last.get(m.author.id) || 0) < 3000) return;
  last.set(m.author.id, Date.now());
  const u = (D()[m.author.id] ||= { msgs: 0, level: 0 });
  u.msgs++;
  const lvl = levelFor(u.msgs);
  if (lvl > u.level) {
    u.level = lvl;
    const ch = await m.client.channels.fetch(CH).catch(() => null);
    ch?.send({ ...quick(`${t('star', `<@${m.author.id}> just reached **Level ${lvl}**!`)}${lvl === MAX ? ' You hit the max level!' : `\n-# ${req(lvl + 1) - u.msgs} more messages to Level ${lvl + 1}`}`, false), allowedMentions: { users: [m.author.id] } }).catch(() => {});
    if (rewards[lvl]) { await m.member?.roles.add(rewards[lvl], `Reached level ${lvl}`).catch(() => {}); }
  }
  if (u.msgs % 25 === 0) store.save();
}

const commands = [
  {
    data: new SlashCommandBuilder().setName('rank').setDescription('Show your level').addUserOption((o) => o.setName('user').setDescription('Member (default: you)')),
    async execute(i) {
      const user = i.options.getUser('user') || i.user, u = D()[user.id] || { msgs: 0 }, L = levelFor(u.msgs);
      const rank = Object.entries(D()).sort((a, b) => b[1].msgs - a[1].msgs).findIndex(([id]) => id === user.id) + 1;
      const body = L >= MAX ? `${bar(1)} **MAX**` : `${bar((u.msgs - req(L)) / (req(L + 1) - req(L)))} **${u.msgs - req(L)}/${req(L + 1) - req(L)}** to Level ${L + 1}`;
      return i.reply({ ...quick(`## ${t('stats', user.displayName)}\n**Level ${L}** / ${MAX}  -  **${u.msgs}** messages${rank ? `  -  Rank **#${rank}**` : ''}\n${body}`, false), ...NOPING });
    },
  },
  {
    data: new SlashCommandBuilder().setName('levels').setDescription('Level leaderboard (top 10)'),
    async execute(i) {
      const rows = Object.entries(D()).sort((a, b) => b[1].msgs - a[1].msgs).slice(0, 10), medal = ['🥇', '🥈', '🥉'];
      return i.reply({ ...quick(`## ${t('stats', 'Level Leaderboard')}\n${rows.map(([id, u], k) => `${medal[k] || `**${k + 1}.**`} <@${id}> - Level **${levelFor(u.msgs)}** (${u.msgs} msgs)`).join('\n') || 'Nobody has a level yet.'}`, false), ...NOPING });
    },
  },
];
function register(client) { client.on('messageCreate', (m) => onMessage(m).catch((e) => console.warn('[levels]', e.message))); }
module.exports = { commands, register };
