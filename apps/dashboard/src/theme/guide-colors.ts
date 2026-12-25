/** WCAG contrast between two colors like `#5236c4`: 1 to 21. */
export function contrast(a: string, b: string): number {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (light + 0.05) / (dark + 0.05);
}

function luminance(color: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const part = parseInt(color.slice(i, i + 2), 16) / 255;
    return part <= 0.03928 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

const CARD = '#ffffff';

/** The text on a button of this color, as the SDK picks it (`textOn` in apps/sdk/src/layer.ts). Always readable. */
export const textOn = (accent: string) => (contrast(accent, CARD) >= 4.5 ? '#ffffff' : '#000000');

/** Buttons and progress dots lie on a white card. WCAG asks for 3:1 for what is not text. */
export const isHardToSee = (accent: string) => contrast(accent, CARD) < 3;

/** A new label of an update, until the person picks a color. */
export const NEW_LABEL_COLOR = '#6746f5';
