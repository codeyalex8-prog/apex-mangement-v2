const fs = require('fs');
const path = require('path');
// data lives next to the bot (or in DATA_DIR if you set it - point that at a persistent volume on your host)
const DIR = process.env.DATA_DIR || path.join(__dirname, '..');
try { fs.mkdirSync(DIR, { recursive: true }); } catch {}
const FILE = path.join(DIR, 'data.json');

const defaults = () => ({
  giveaways: {}, tickets: {}, stats: {}, notes: {}, reminders: [], verify: {}, verified: {}, verifyPending: {}, counters: {}, infractions: {}, promotions: {},
  strikes: {}, history: {}, jailed: {}, appeals: {}, prison: {}, tempbans: {},
  deleted: { channels: [], roles: [] }, lockedChannels: [],
  settings: {
    automod: true, antinuke: true, ai: true, level: 'medium', lockdown: false,
    presence: { status: 'online', activity: '', type: 'playing' },
  },
});
const merge = (p) => { const d = defaults(); return { ...d, ...p, settings: { ...d.settings, ...p.settings, presence: { ...d.settings.presence, ...p.settings?.presence } } }; };

let data = defaults();
let loadedFromDisk = false;
for (const f of [FILE, FILE + '.bak']) {
  try { data = merge(JSON.parse(fs.readFileSync(f, 'utf8'))); loadedFromDisk = true; break; } catch {}
}

let dirty = false;
const save = () => {
  dirty = true;
  try {
    const tmp = FILE + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(data, null, 2));
    try { if (fs.existsSync(FILE)) fs.copyFileSync(FILE, FILE + '.bak'); } catch {}
    fs.renameSync(tmp, FILE);
  } catch (e) { console.error('[store] save failed:', e.message); }
};
/** replace everything in `data` in place (used when restoring from the Discord backup) */
const replace = (obj) => { const m = merge(obj); for (const k of Object.keys(data)) delete data[k]; Object.assign(data, m); save(); };
module.exports = { data, save, replace, FILE, loadedFromDisk, isDirty: () => { const d = dirty; dirty = false; return d; } };
