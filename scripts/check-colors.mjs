// Fails when a file of the dashboard holds a color value. They all live in apps/dashboard/src/theme.
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const NAMED = 'white|black|red|green|blue|yellow|orange|purple|pink|brown|gray|grey|gold|navy|teal';
const COLORS = [
  /(?<![&.\w/-])#(?:[0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{3,4})\b/i,
  /\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch)\(/i,
  new RegExp(String.raw`\b(?:color|background|border|outline|fill|stroke|shadow)[\w-]*["']?\s*[:=]\s*["']?[^;"'\n]*\b(?:${NAMED})\b(?!-)`, 'i'),
  // Tailwind: `text-[red]`, and `text-red-600` from a palette the theme leaves out.
  new RegExp(String.raw`\b(?:text|bg|border|ring|outline|fill|stroke|from|via|to|accent)-(?:\[(?:${NAMED})\]|(?:white|black)\b|[a-z]+-(?:50|[1-9]00|950)\b)`),
];

/** The lines of a file that hold a color, as `line: text`. */
export function findColors(source) {
  return source.split('\n').flatMap((line, i) => (COLORS.some((color) => color.test(line)) ? [`${i + 1}: ${line.trim()}`] : []));
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const src = resolve(fileURLToPath(import.meta.url), '../../apps/dashboard/src');
  const errors = readdirSync(src, { recursive: true })
    .filter((file) => /\.(css|html|ts)$/.test(file) && !/^theme[\\/]|\.spec\.ts$/.test(file))
    .flatMap((file) => findColors(readFileSync(join(src, file), 'utf8')).map((found) => `${file}:${found}`));
  if (errors.length) {
    console.error(`Color values outside apps/dashboard/src/theme. Use a token from tokens.css:\n${errors.join('\n')}`);
    process.exit(1);
  }
  console.log('Colors OK');
}
