// Rebuilds the home screen icon, opening-screen logo and Play Store icon from
// the logo currently uploaded in the CRM. Android fixes these inside the app
// file, so a new logo reaches them only through a new build.
const fs = require('fs');
const path = require('path');
const sharp = require(path.join(__dirname, '../../node_modules/sharp'));

const LOGO_URL = 'https://bhuwanta.com/api/branding/asset/logo.png';
const RES = path.join(__dirname, '../android/app/src/main/res');
const NONE = { r: 0, g: 0, b: 0, alpha: 0 };

const background = (s) =>
  Buffer.from(`<svg width="${s}" height="${s}"><defs><radialGradient id="g" cx="50%" cy="50%" r="70%"><stop offset="0" stop-color="#07401f"/><stop offset="1" stop-color="#022313"/></radialGradient></defs><rect width="${s}" height="${s}" fill="url(#g)"/></svg>`);

async function main() {
  const res = await fetch(LOGO_URL);
  // No ETag means the server could not reach the real logo and drew a stand-in.
  if (!res.ok || !res.headers.get('etag')) throw new Error(`Could not get the CRM logo (${res.status})`);
  const logo = Buffer.from(await res.arrayBuffer());

  const place = async (size, logoSize, onGreen) => {
    const input = await sharp(logo).resize(Math.round(logoSize), Math.round(logoSize), { fit: 'contain', background: NONE }).png().toBuffer();
    const base = onGreen ? sharp(background(size)) : sharp({ create: { width: size, height: size, channels: 4, background: NONE } });
    return base.composite([{ input, gravity: 'center' }]).png().toBuffer();
  };

  for (const [density, k] of Object.entries({ mdpi: 1, hdpi: 1.5, xhdpi: 2, xxhdpi: 3, xxxhdpi: 4 })) {
    const dir = path.join(RES, `mipmap-${density}`);
    // Phones cut the 108dp icon to a 72dp shape; 68dp keeps the gold ring inside it.
    fs.writeFileSync(path.join(dir, 'ic_launcher_foreground.png'), await place(108 * k, 68 * k, false));
    fs.writeFileSync(path.join(dir, 'ic_launcher_background.png'), await sharp(background(108 * k)).png().toBuffer());
    fs.writeFileSync(path.join(dir, 'ic_launcher.png'), await place(48 * k, 46 * k, true));
    fs.writeFileSync(path.join(dir, 'ic_launcher_round.png'), await place(48 * k, 48 * k, false));
  }
  fs.mkdirSync(path.join(RES, 'drawable-nodpi'), { recursive: true });
  fs.writeFileSync(path.join(RES, 'drawable-nodpi/brand_logo.png'), logo);
  fs.writeFileSync(path.join(__dirname, '../store-listing/icon-512.png'), await sharp(await place(512, 480, true)).flatten().png().toBuffer());
  console.log('Icons rebuilt from the CRM logo.');
}

main().catch((e) => { console.error(e.message); process.exit(1); });
