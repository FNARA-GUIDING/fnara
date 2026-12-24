// Fails when a file of the dashboard holds a color value. They all live in apps/dashboard/src/theme.
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

/** Every color that CSS has a name for. */
const NAMED = `
  aliceblue antiquewhite aqua aquamarine azure beige bisque black blanchedalmond blue blueviolet brown burlywood cadetblue
  chartreuse chocolate coral cornflowerblue cornsilk crimson cyan darkblue darkcyan darkgoldenrod darkgray darkgreen
  darkgrey darkkhaki darkmagenta darkolivegreen darkorange darkorchid darkred darksalmon darkseagreen darkslateblue
  darkslategray darkslategrey darkturquoise darkviolet deeppink deepskyblue dimgray dimgrey dodgerblue firebrick
  floralwhite forestgreen fuchsia gainsboro ghostwhite gold goldenrod gray green greenyellow grey honeydew hotpink
  indianred indigo ivory khaki lavender lavenderblush lawngreen lemonchiffon lightblue lightcoral lightcyan
  lightgoldenrodyellow lightgray lightgreen lightgrey lightpink lightsalmon lightseagreen lightskyblue lightslategray
  lightslategrey lightsteelblue lightyellow lime limegreen linen magenta maroon mediumaquamarine mediumblue mediumorchid
  mediumpurple mediumseagreen mediumslateblue mediumspringgreen mediumturquoise mediumvioletred midnightblue mintcream
  mistyrose moccasin navajowhite navy oldlace olive olivedrab orange orangered orchid palegoldenrod palegreen
  paleturquoise palevioletred papayawhip peachpuff peru pink plum powderblue purple rebeccapurple red rosybrown royalblue
  saddlebrown salmon sandybrown seagreen seashell sienna silver skyblue slateblue slategray slategrey snow springgreen
  steelblue tan teal thistle tomato turquoise violet wheat white whitesmoke yellow yellowgreen
`.trim().split(/\s+/).join('|');
const COLORS = [
  // Not the `#add` of a link to a place on the page.
  /(?<![&.\w/-]|(?:href|routerLink)\]?=["']+|url\(["']?)#(?:[0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{3,4})\b/i,
  /\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch)\(/i,
  new RegExp(String.raw`\b(?:color|background|border|outline|fill|stroke|shadow)[\w-]*["'\]]*\s*[:=]\s*["']*[^;"'\n]*(?<![\w-])(?:${NAMED})\b(?!-)`, 'i'),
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
