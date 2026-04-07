/**
 * generate-icons.js
 * Converts scripts/icon.svg to Android mipmap PNGs at all required densities.
 *
 * Requirements:
 *   npm install --save-dev sharp   (or: npm install -g sharp-cli)
 *
 * Usage:
 *   node scripts/generate-icons.js
 */

const path = require('path');
const fs   = require('fs');

let sharp;
try {
  sharp = require('sharp');
} catch {
  console.error('sharp not found. Run: npm install --save-dev sharp');
  process.exit(1);
}

const SVG_PATH = path.join(__dirname, 'icon.svg');
const ANDROID_RES = path.join(__dirname, '..', 'android', 'app', 'src', 'main', 'res');

const DENSITIES = [
  { dir: 'mipmap-mdpi',    size: 48  },
  { dir: 'mipmap-hdpi',    size: 72  },
  { dir: 'mipmap-xhdpi',   size: 96  },
  { dir: 'mipmap-xxhdpi',  size: 144 },
  { dir: 'mipmap-xxxhdpi', size: 192 },
];

async function generate() {
  const svgBuf = fs.readFileSync(SVG_PATH);

  for (const { dir, size } of DENSITIES) {
    const outDir = path.join(ANDROID_RES, dir);
    fs.mkdirSync(outDir, { recursive: true });

    // Regular icon (square with rounded corners via SVG)
    await sharp(svgBuf)
      .resize(size, size)
      .png()
      .toFile(path.join(outDir, 'ic_launcher.png'));

    // Round icon — mask into a circle
    const circleMask = Buffer.from(
      `<svg><circle cx="${size/2}" cy="${size/2}" r="${size/2}" fill="white"/></svg>`
    );
    await sharp(svgBuf)
      .resize(size, size)
      .composite([{ input: circleMask, blend: 'dest-in' }])
      .png()
      .toFile(path.join(outDir, 'ic_launcher_round.png'));

    console.log(`✓ ${dir}  ${size}×${size}px`);
  }

  console.log('\nAll icons generated.');
}

generate().catch(err => { console.error(err); process.exit(1); });
