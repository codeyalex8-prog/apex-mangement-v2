const config = require('./config');
const { fmtDur } = require('./util');

const ladder = () => config.ladder.map((s) => `- **${s.at} strikes** - ${s.label}`).join('\n');

const CMD_CH = () => (config.commandsChannel ? `<#${config.commandsChannel}>` : 'the commands channel');

module.exports = {
  commands: () => `Everyone can use these commands - but **only in ${CMD_CH()}**. Anywhere else they won't go through.

**AI**
- \`/ask\` - ask Apex AI anything
- \`/adwrite\` - turn a rough idea into a ready-to-post server ad
- \`/adidea\` - fresh advertising ideas for your server
- \`/namegen\` - brand / community name ideas
- \`/translate\` - translate text to any language
- \`/summarize\` - summary of recent messages in a channel

**Fun**
- \`/coinflip\`, \`/roll\`, \`/8ball\`, \`/rps\`
- \`/poll\` - quick poll with reaction voting
- \`/suggest\` - post a suggestion for the community to vote on
- \`/adtip\` - a random advertising tip

**Utility**
- \`/serverinfo\`, \`/userinfo\`, \`/avatar\`
- \`/remind\` - get a reminder later (e.g. 30m, 2h, 1d)
- \`/mytickets\`, \`/mystats\``,
  staffexpect: () => `**What we expect from every staff member**
- **Professionalism.** You represent Apex Advertising at all times. Be respectful, calm and fair with every member and fellow staff member.
- **Activity.** Stay active, respond to tickets promptly and tell your supervisor in advance if you will be away.
- **Ownership.** If you claim a ticket, see it through - or use \`/unclaim\` / \`/transfer\` so it never sits abandoned.
- **Communication.** Keep members updated with \`/eta\`. Never leave someone guessing.
- **Quality.** Check every advertisement and partnership against our rules before approving it.
- **Confidentiality.** Never share tickets, transcripts or staff discussions outside the team.
- **Integrity.** No favouritism, no abusing permissions, no leaking and no taking payment outside tickets.
- **Teamwork.** Help newer staff, escalate what you can't solve, and take feedback well.`,
  staffcmds: () => `**Tickets**
- \`/ticket add | remove | rename\` - manage the current ticket
- \`/priority\`, \`/eta\`, \`/transfer\`, \`/unclaim\`, \`/ticketinfo\`
- \`/tickets\` - list every open ticket
- \`/ticketsummary\` - AI summary of the ticket
- \`/aireply\` - AI drafts a reply to the client
- \`/note add | view\` - private notes on a member
- \`/stats\` - staff leaderboard
- \`/staffhistory\` - infractions and promotions of a staff member
- Buttons: **Claim** and **Close** on every ticket

**Moderation (mods)**
- \`/warn\`, \`/strike\`, \`/removestrike\`, \`/mute\`, \`/unmute\`, \`/history\`
- \`/lookup\` - full overview of a member
- \`/modassist\` - AI reviews a record and suggests an action
- \`/purge\` - bulk delete messages
- \`/lock\`, \`/unlock\`, \`/slowmode\`, \`/nick\`

**Verification**
- \`/forceverify\`, \`/unverify\`, \`/robloxinfo\`, \`/verifystats\`

**Automatic AI helpers**
- New tickets are **triaged** by AI (priority + one-line summary on the panel)
- Staff are warned if a client sounds **frustrated**

**Prison appeals**
- Claim, Deny and Close appeals (Accept needs an accept-role)`,
  admincmds: () => `**Senior moderation**
- \`/kick\`, \`/ban\`, \`/unban\`
- \`/role add | remove\`, \`/clearstrikes\`, \`/say\`

**Management**
- \`/setup\` - post panels (support, dashboard, staff info, verification, appeal)
- \`/infract\`, \`/revokeinfraction\` - staff discipline (role-checked)
- \`/promote\`, \`/demote\` - staff ranks (role-checked)
- \`/announce\` - post a branded announcement
- \`/setupverification\` - create the verification roles, channel and panel
- \`/giveaway start | end | reroll\`

-# Admin commands require **Manage Server** or an admin role.`,
  ownercmds: () => `**Owner only**
- \`/panic\` - lock the server and set High Alert
- \`/lockdown on | off\`, \`/fixraid\`, \`/securitylevel\` - security controls
- \`/jail\` and \`/unjail\` - imprison or release a user
- \`/setup panel:Security\` - create the prisoner role and appeal channel
- Accept & Release on prison appeals (and accept-roles)

-# These are protected - nobody else can run them, even with Administrator.`,
  staffguide: () => `**Staff guidelines**
**1.** Be fair and consistent. Every member is treated by the same rules, no exceptions and no favourites.
**2.** Warn first where it makes sense, strike when it's earned, and always include a clear reason.
**3.** Never punish someone you are in a dispute with - hand it to another staff member.
**4.** Handle tickets in order, keep them in the ticket, and never trade or take payment outside of one.
**5.** Do not promise guaranteed results, discounts or timelines you can't keep.
**6.** Never abuse your permissions: no deleting channels / roles, no unauthorised bots or webhooks. Anti-nuke will imprison you automatically.
**7.** Keep staff matters in staff channels and protect member privacy.
**8.** Escalate serious issues (threats, scams, raids) to a senior or the owner immediately.
**9.** Before every action: if you wouldn't be comfortable explaining it publicly, don't do it.
**10.** Misuse of staff powers leads to demotion or removal.`,
  chain: () => `**Chain of command**
Our staff ranks follow the promotion ladder, from the highest rank down to the lowest. Report issues to the **next role above you**. If they are unavailable, go one higher.

- You can only infract, promote or demote someone **below** your own highest role.
- Nobody can promote or infract themselves.
- Management handles terminations, blacklists and anything serious.`,
  mission: () => `**Apex Advertising** exists to help Discord communities grow. We connect servers with the right audience through honest, high-quality advertising and partnerships - ${config.brand.tagline.toLowerCase()}

**What we stand for**
- **Quality first.** Every advertisement and partnership is reviewed so members see content worth their time.
- **Transparency.** Clear rules, clear communication and no hidden surprises.
- **Growth.** We give every server a fair chance to be seen and to build an active community.
- **Community.** Our members, partners and staff are one team.
- **Integrity.** No scams, no misleading ads and no fake promises.

Thank you for being part of Apex Advertising. Whatever you're building, we're here to help you reach further.`,
  guidelines: () => `**General Conduct**
**1.** Treat every member and staff member with respect. Harassment, hate speech, slurs, discrimination and targeted insults are never tolerated.
**2.** Keep it appropriate. No NSFW, gore, sexual or otherwise inappropriate content anywhere in the server.
**3.** No swearing or directed profanity, and no bypassing the filter with spacing or symbols.
**4.** Follow staff instructions. If you disagree with a decision, open a support ticket - never argue publicly.

**Spam & Mentions**
**5.** No message spam, duplicate messages, mass mentions, @everyone/@here abuse, or emoji and caps flooding.
**6.** No unsolicited DMs or advertising in DMs. Advertise only in the channels made for it.

**Safety**
**7.** No scam, phishing, malicious or IP-grabber links. These can result in an immediate ban.
**8.** Any attempt to nuke or raid - deleting roles or channels, creating webhooks, adding bots or handing out administrator without authority - results in **instant imprisonment**: all roles are removed and you can only access the prison appeal channel.
**9.** Using alt accounts to evade punishments will result in a ban.

**Strike System**
Strikes stack and are issued by staff and by our AI-assisted automod.
${ladder()}
-# Punishments trigger the moment your total reaches each threshold.`,
  services: () => `**Server Advertising**
Get your server in front of an active audience with placements in our advertising channels.

**Partnerships**
Partner with us for mutual growth - shout-outs, joint events and cross-promotion.

**Giveaways & Events**
Run or sponsor giveaways and events to bring new members to your community.

**How it works**
**1.** Open a ticket from the **Support** panel and tell us you're interested in advertising or a partnership.
**2.** Tell us about your server and what you'd like to achieve.
**3.** A staff member reviews your request, confirms the details and handles the rest.

**Good to know**
- All ads must follow the Advertising Rules.
- Misleading or rule-breaking ads are removed without notice.`,
  partners: () => `**Partnerships**
Apex Advertising works with communities we trust. Our official partners are listed here as they are confirmed.

**What we look for**
- An active, well-moderated community that follows Discord's Terms of Service
- A positive reputation and a clean record
- Values that align with our mission and rules

**How to apply**
Open a ticket on the Support panel and tell us about your community: what you do, your size and what you'd like to achieve together.

**Current partners**
Our partner list is being finalised - check back soon!`,

  adrules: () => `**Advertising Rules**
**1.** Your server must follow Discord's Terms of Service and Community Guidelines.
**2.** No NSFW, scam, phishing, hate or illegal servers.
**3.** Ads must be honest - no fake member counts, fake giveaways or misleading promises.
**4.** Only advertise in the channels made for it, and respect the posting cooldowns.
**5.** No \`@everyone\` / \`@here\` in advertisements unless a staff member approves it.
**6.** Do not advertise in DMs or in other members' tickets.
**7.** Staff may remove any ad at any time. Repeat offences lead to strikes or a blacklist.`,

  infpromo: () => `**Infractions** (\`/infract\`)
- Types: **Warning 1, Warning 2, Strike 1, Strike 2, Terminated, Staff Blacklisted**. The matching role is given automatically.
- Moving from Strike 1 to Strike 2 (or Warning 1 to 2) swaps the lower role out.
- **Terminated** and **Staff Blacklisted** remove all of the person's roles except the member role.
- You can only infract someone with a role **below** yours, never yourself, and never an owner.
- Management can undo one with \`/revokeinfraction\` (stripped roles are restored).

**Promotions** (\`/promote\`, \`/demote\`)
- Pick the new rank from the list - it only shows ranks **below your own highest role** and above the person's current rank.
- You can never promote yourself or someone with the same or a higher role than you.
- Old rank roles are removed automatically (use \`keep_old\` to keep them).
- Every infraction and promotion is logged - view it with \`/staffhistory\`.`,
};
