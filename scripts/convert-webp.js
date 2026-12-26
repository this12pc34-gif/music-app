import fs from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';

const SRC_DIR = path.resolve('assets-src');
const OUT_DIR = path.resolve('public/assets/covers');

async function main() {
  await fs.mkdir(OUT_DIR, { recursive: true });
  const files = await fs.readdir(SRC_DIR);
  const imageFiles = files.filter((f) => /\.(jpe?g|png)$/i.test(f));

  if (imageFiles.length === 0) {
    process.stderr.write('No source images found in assets-src/\n');
    process.exit(1);
  }

  for (const file of imageFiles) {
    const base = path.basename(file, path.extname(file));
    const inputPath = path.join(SRC_DIR, file);
    const outPath = path.join(OUT_DIR, `${base}.webp`);

    const info = await sharp(inputPath)
      .resize(480, 480, { fit: 'cover' })
      .webp({ quality: 82, effort: 4 })
      .toFile(outPath);

    const origStat = await fs.stat(inputPath);
    const savings = (((origStat.size - info.size) / origStat.size) * 100).toFixed(1);
    process.stdout.write(
      `Converted ${file} -> ${base}.webp (${info.width}x${info.height}, ${info.size}B, -${savings}%)\n`
    );
  }
}

main().catch((err) => {
  process.stderr.write(`WebP conversion failed: ${err.message}\n`);
  process.exit(1);
});
