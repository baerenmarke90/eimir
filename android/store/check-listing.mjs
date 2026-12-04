// Check the Google Play listing texts and images against the Play Console limits.
//
//   node android/store/check-listing.mjs
//
// Text limits count characters as Play Console does (Unicode code points); the HTML tags that the
// full description may use (<b>, <i>, <u>, <br>) count as well, which keeps the check conservative.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const METADATA = path.join(ROOT, 'android/fastlane/metadata/android');
const LIMITS = {
  'title.txt': 30,
  'short_description.txt': 80,
  'full_description.txt': 4000,
  'changelogs/default.txt': 500,
};
const SCREENSHOT_MAX = 8;

function pngSize(file) {
  const bytes = fs.readFileSync(file);
  if (bytes.toString('ascii', 1, 4) !== 'PNG') throw new Error(`${file} is not a PNG`);
  return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20), alpha: [4, 6].includes(bytes[25]) };
}

const problems = [];
for (const locale of fs.readdirSync(METADATA)) {
  for (const [name, limit] of Object.entries(LIMITS)) {
    const file = path.join(METADATA, locale, name);
    if (!fs.existsSync(file)) {
      problems.push(`${locale}/${name}: missing`);
      continue;
    }
    const text = fs.readFileSync(file, 'utf8').trimEnd();
    const length = [...text].length;
    if (length === 0 || length > limit) problems.push(`${locale}/${name}: ${length} characters, limit ${limit}`);
    console.log(`${locale}/${name}: ${length}/${limit}`);
  }
  const images = path.join(METADATA, locale, 'images');
  const feature = path.join(images, 'featureGraphic.png');
  if (fs.existsSync(feature)) {
    const size = pngSize(feature);
    if (size.width !== 1024 || size.height !== 500 || size.alpha) {
      problems.push(`${locale}/featureGraphic.png: must be 1024 x 500 without transparency`);
    }
  }
  const phone = path.join(images, 'phoneScreenshots');
  const shots = fs.existsSync(phone) ? fs.readdirSync(phone).filter((name) => name.endsWith('.png')) : [];
  if (shots.length > SCREENSHOT_MAX) problems.push(`${locale}: ${shots.length} phone screenshots, at most ${SCREENSHOT_MAX}`);
  for (const name of shots) {
    const { width, height } = pngSize(path.join(phone, name));
    const ratio = Math.max(width, height) / Math.min(width, height);
    if (Math.min(width, height) < 320 || Math.max(width, height) > 3840 || ratio > 2) {
      problems.push(`${locale}/${name}: ${width} x ${height} is outside the Play screenshot limits`);
    }
  }
}

if (problems.length > 0) {
  console.error(problems.join('\n'));
  process.exit(1);
}
console.log('Store listing is within the Play Console limits.');
