/**
 * Emoji slots -> emoji NAMES (exactly as uploaded).
 * The bot looks them up at startup in your APPLICATION emojis (Developer Portal -> Emojis)
 * and then in any server the bot is in. Change a slot's name here to swap an icon anywhere.
 *
 * The long hex-named ones can't be identified from their names, so the slots using them
 * below (graphics, bot, star, ticket, queue, support, mission, partners) are best guesses -
 * just swap the names around to whatever icon you want where.
 */
// Your custom emojis (name -> id). The bot builds them straight from these IDs, no lookup needed.
const IDS = {
  Checkmark: '1578236288367337542', X_: '1578237960862695585', QuestionMark: '1578237292278059028', Shield: '1578237476521386095',
  Support: '1578238008304336896', Wrench: '1578237911516581929', Handshake: '1578240552724471938', ServerBoost: '1578240492179693618',
  Card: '1578238480541294692', Warning: '1578238143981821963', Wave: '1578238360424546314', Phone: '1578237221327208448',
  Stats: '1578236224441684020', Crown: '1578236494282236066', Discord: '1578235885663817789', ExternalLink: '1578236755805741197',
  Gift: '1578236688474443876', ID: '1578236001535664250',
};
const SLOTS = {
  check: 'Checkmark', x: 'X_', question: 'QuestionMark', shield: 'Shield', support: 'Support', wrench: 'Wrench',
  partners: 'Handshake', boost: 'ServerBoost', card: 'Card', alert: 'Warning', wave: 'Wave', phone: 'Phone',
  stats: 'Stats', owner: 'Crown', discord: 'Discord', link: 'ExternalLink', gift: 'Gift', id: 'ID',
  // aliases used all over the bot
  logo: 'Discord', price: 'Card', cart: 'Card', party: 'Gift', steps: 'QuestionMark', calendar: 'Stats', megaphone: 'Phone',
  designer: 'ID', badge: 'ID', rocket: 'ServerBoost', globe: 'ExternalLink', menu: 'Wrench', star: 'ServerBoost', bot: 'Wrench',
  ticket: 'Support', queue: 'Stats', mission: 'ServerBoost', guidelines: 'Shield', prison: 'Shield', mod: 'Shield',
  appeal: 'Support', log: 'ID', settings: 'Wrench', robux: 'Card', escalate: 'Warning', staff: 'Crown', clothing: 'ID', graphics: 'ID', liveries: 'ID',
};

const cache = new Map();

async function load(client) {
  try {
    const apps = await client.application.emojis.fetch();
    apps.forEach((e) => cache.set(e.name, e));
  } catch (err) {
    console.warn('[emojis] could not fetch application emojis:', err.message);
  }
  client.emojis.cache.forEach((e) => { if (!cache.has(e.name)) cache.set(e.name, e); });
  console.log(`[emojis] loaded ${cache.size} | ${Object.keys(IDS).length} built-in custom emojis ready`);
}

const real = (key) => { const n = SLOTS[key] ?? key; return cache.get(n) || (IDS[n] ? { id: IDS[n], name: n, animated: false } : undefined); };
/** inline text form: <:name:id> (empty string if emoji not found) */
const e = (key) => { const x = real(key); return x ? `<${x.animated ? 'a' : ''}:${x.name}:${x.id}>` : ''; };
/** emoji + text, trimmed */
const t = (key, text) => `${e(key)} ${text}`.trim();
/** component emoji object for buttons/selects (undefined if not found) */
const obj = (key) => { const x = real(key); return x ? { id: x.id, name: x.name, animated: !!x.animated } : undefined; };
/** attach emoji to a button/select option if it exists */
const withEmoji = (builder, key) => { const o = obj(key); if (o) builder.setEmoji(o); return builder; };

module.exports = { load, e, t, obj, withEmoji, SLOTS };
