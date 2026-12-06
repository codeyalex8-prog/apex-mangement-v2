const fs = require('fs');
const path = require('path');
const {
  AttachmentBuilder, ContainerBuilder, TextDisplayBuilder, SeparatorBuilder, SeparatorSpacingSize,
  MediaGalleryBuilder, MediaGalleryItemBuilder, MessageFlags,
} = require('discord.js');
const config = require('./config');
const { ids } = require('./util');

const ASSETS = path.join(__dirname, '..', 'assets');

const txt = (s) => new TextDisplayBuilder().setContent(s);
const sep = (divider = true, big = false) =>
  new SeparatorBuilder().setDivider(divider).setSpacing(big ? SeparatorSpacingSize.Large : SeparatorSpacingSize.Small);
const gallery = (url) => new MediaGalleryBuilder().addItems(new MediaGalleryItemBuilder().setURL(url));

/**
 * Builds a branded V2 container: banner on top, footer on bottom (from /assets).
 * fill(c) adds the middle content.
 */
function makePanel(fill, { banner = false, footer = true, ephemeral = false, top = null, bannerFile = null } = {}) {
  const c = new ContainerBuilder(); // no accent color = plain gray box
  const files = [];
  const attach = (file) => {
    const p = path.join(ASSETS, file);
    if (!fs.existsSync(p)) return false;
    files.push(new AttachmentBuilder(p, { name: file }));
    return true;
  };

  if (top) c.addTextDisplayComponents(txt(top));
  // top image only when a bannerFile that exists in /assets is given (support.png, dashboard.png, infraction.png, promotion.png)
  if (bannerFile && attach(bannerFile)) {
    c.addMediaGalleryComponents(gallery(`attachment://${bannerFile}`));
    c.addSeparatorComponents(sep());
  }
  fill(c);
  if (footer && attach('footer.png')) {
    c.addSeparatorComponents(sep()); // visible line under the buttons/menus, above the footer image
    c.addMediaGalleryComponents(gallery('attachment://footer.png'));
  }

  return {
    components: [c],
    files,
    flags: MessageFlags.IsComponentsV2 | (ephemeral ? MessageFlags.Ephemeral : 0),
  };
}

const isStaff = (member) =>
  member?.permissions?.has('ManageGuild') || ids(config.roles.staff).some((id) => member?.roles?.cache?.has(id));

const quick = (text, ephemeral = true) =>
  makePanel((c) => c.addTextDisplayComponents(txt(text)), { banner: false, footer: false, ephemeral });

module.exports = { txt, sep, gallery, makePanel, isStaff, quick };
