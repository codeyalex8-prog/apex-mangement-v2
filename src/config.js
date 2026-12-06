require('dotenv').config();
const env = process.env;
const list = (v) => (v || '').split(',').map((s) => s.trim()).filter(Boolean);
const tempBanDays = Number(env.TEMPBAN_DAYS) || 7;

module.exports = {
  token: env.DISCORD_TOKEN,
  clientId: env.CLIENT_ID,
  guildId: env.GUILD_ID,
  ownerIds: list(env.OWNER_IDS),
  brand: { name: 'Apex Advertising', tagline: 'Elevate Your Server. Expand Your Reach.' },
  robloxGroup: env.ROBLOX_GROUP_URL || 'https://www.roblox.com/share/g/153634943',
  msaUrl: env.MSA_URL,
  commandsChannel: env.COMMANDS_CHANNEL_ID, // everyone-commands only work here
  commandsBypassRole: env.COMMANDS_BYPASS_ROLE_ID, // this ONE role (plus the owner) can use everyone-commands in any channel
  robloxGroupId: env.ROBLOX_GROUP_ID || (env.ROBLOX_GROUP_URL || 'https://www.roblox.com/share/g/153634943').match(/(\d+)\/?$/)?.[1] || '153634943', // numeric group id verification checks
  verifyKickDays: Number(env.VERIFY_KICK_DAYS) || 0, // 0 = never kick unverified members

  channels: {
    general: env.LOG_CHANNEL_ID,
    mod: env.MOD_LOG_CHANNEL_ID,
    message: env.MESSAGE_LOG_CHANNEL_ID,
    alerts: env.ALERTS_CHANNEL_ID,
    tickets: env.TICKET_LOG_CHANNEL_ID,
    transcripts: env.TRANSCRIPT_CHANNEL_ID,
    appealTranscripts: env.APPEAL_TRANSCRIPT_CHANNEL_ID,
    ticketsCategory: env.TICKETS_CATEGORY_ID,
    welcome: env.WELCOME_CHANNEL_ID,
    escalateHR: env.ESCALATE_CATEGORY_HR,
    escalateSHR: env.ESCALATE_CATEGORY_SHR,
    infractions: env.INFRACTION_CHANNEL_ID,
    promotions: env.PROMOTION_CHANNEL_ID,
  },
  roles: {
    staff: env.STAFF_ROLE_ID,
    autoRole: env.AUTO_ROLE_ID,
    escalateHR: list(env.ESCALATE_ROLE_HR),
    escalateSHR: list(env.ESCALATE_ROLE_SHR),
    member: env.MEMBER_ROLE_ID,
    infract: list(env.INFRACTION_ROLE_IDS),
    infractSevere: list(env.INFRACTION_SEVERE_ROLE_IDS),
    promote: list(env.PROMOTE_PERMISSION_ROLE_IDS),
    promotionLadder: list(env.PROMOTION_ROLE_IDS),
    mod: list(env.MOD_ROLE_IDS),
    senior: list(env.SENIOR_MOD_ROLE_IDS),
    bypass: env.AUTOMOD_BYPASS_ROLE_ID,
    inviteAllowed: list(env.INVITE_ALLOWED_ROLE_IDS),
    alertPing: env.ALERT_PING_ROLE_ID,
    appealPing: env.APPEAL_PING_ROLE_ID,
    appealStaff: list(env.APPEAL_STAFF_ROLE_IDS),
    appealAccept: list(env.APPEAL_ACCEPT_ROLE_IDS),
  },
  pings: { support: env.SUPPORT_PING_ROLE_ID, hr: env.HR_SUPPORT_PING_ROLE_ID || env.ESCALATE_ROLE_HR, shr: env.SHR_SUPPORT_PING_ROLE_ID || env.ESCALATE_ROLE_SHR },
  // infraction types -> the role given automatically (ids come from .env)
  infractionTypes: {
    warning_1: { label: 'Warning 1', roleId: env.ROLE_WARNING_1, family: 'warning', level: 1 },
    warning_2: { label: 'Warning 2', roleId: env.ROLE_WARNING_2, family: 'warning', level: 2 },
    strike_1: { label: 'Strike 1', roleId: env.ROLE_STRIKE_1, family: 'strike', level: 1 },
    strike_2: { label: 'Strike 2', roleId: env.ROLE_STRIKE_2, family: 'strike', level: 2 },
    terminated: { label: 'Terminated', roleId: env.ROLE_TERMINATED, family: 'severe', level: 3, strip: true },
    blacklisted: { label: 'Staff Blacklisted', roleId: env.ROLE_STAFF_BLACKLISTED, family: 'severe', level: 4, strip: true },
  },
  whitelist: list(env.SECURITY_WHITELIST_IDS),

  ticketTypes: [
    { id: 'support', label: 'General Support', desc: 'Questions, help and anything else', emoji: 'support', pingKey: 'support', category: env.TICKETS_CATEGORY_ID },
    { id: 'hr', label: 'High Rank Support', desc: 'Serious issues for High Rank (HR) staff', emoji: 'shield', pingKey: 'hr', category: env.HR_TICKETS_CATEGORY_ID || env.ESCALATE_CATEGORY_HR, private: true },
    { id: 'shr', label: 'Senior High Rank Support', desc: 'Sensitive issues for Senior High Rank (SHR)', emoji: 'owner', pingKey: 'shr', category: env.SHR_TICKETS_CATEGORY_ID || env.ESCALATE_CATEGORY_SHR, private: true },
  ],

  // Per-moderator limits (per rolling window; senior mods get double). Owners + whitelist are exempt.
  modLimits: {
    windowMs: (Number(env.MODLIMIT_WINDOW_MIN) || 10) * 60e3,
    ban: Number(env.MODLIMIT_BAN) || 5,
    kick: Number(env.MODLIMIT_KICK) || 6,
    strike: Number(env.MODLIMIT_STRIKES) || 15,   // counts strikes handed out, not commands
    mute: Number(env.MODLIMIT_MUTE) || 10,
    role: Number(env.MODLIMIT_ROLE) || 10,
    purge: Number(env.MODLIMIT_PURGE) || 300,     // counts messages deleted
  },

  // Strike ladder - triggers when a user's total CROSSES the threshold
  ladder: [
    { at: 3, action: 'timeout', ms: 30 * 60e3, label: '30-minute timeout' },
    { at: 6, action: 'timeout', ms: 24 * 3600e3, label: '24-hour timeout' },
    { at: 9, action: 'kick', label: 'Kick from the server' },
    { at: 12, action: 'tempban', ms: tempBanDays * 86400e3, label: `${tempBanDays}-day temporary ban` },
    { at: 15, action: 'ban', label: 'Permanent ban' },
  ],

  // Anti-nuke thresholds per security level (count within `window` ms triggers prison)
  securityLevels: {
    low: { name: 'Low Security', window: 60e3, roleDelete: 6, channelDelete: 6, webhookCreate: 2, massBan: 5, massKick: 5, create: 10, joinRaid: 15, minAiSeverity: 2 },
    medium: { name: 'Medium Security', window: 60e3, roleDelete: 3, channelDelete: 3, webhookCreate: 1, massBan: 3, massKick: 3, create: 6, joinRaid: 10, minAiSeverity: 1 },
    high: { name: 'High Alert', window: 60e3, roleDelete: 1, channelDelete: 1, webhookCreate: 1, massBan: 1, massKick: 1, create: 3, joinRaid: 6, minAiSeverity: 1 },
  },

  ai: {
    primary: (env.AI_PRIMARY || 'gemini').toLowerCase(),
    geminiKey: env.GEMINI_API_KEY, geminiModel: env.GEMINI_MODEL || 'gemini-2.0-flash',
    grokKey: env.GROK_API_KEY || env.XAI_API_KEY, grokModel: env.GROK_MODEL || 'grok-3-mini',
  },
  badWords: [
    'fuck', 'shit', 'bitch', 'bastard', 'asshole', 'cunt', 'whore', 'slut', 'dickhead',
    'motherfucker', 'wanker', 'twat', 'retard', ...list(env.BAD_WORDS).map((w) => w.toLowerCase()),
  ],
};
