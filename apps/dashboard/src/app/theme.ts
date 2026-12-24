import { definePreset } from '@primeuix/themes';
import Aura from '@primeuix/themes/aura';

const shades = [50, 100, 200, 300, 400, 500, 600, 700, 800, 900, 950];
const scale = (name: string) => Object.fromEntries(shades.map((shade) => [shade, `var(--${name}-${shade})`]));

const filled = (background: string, hover: string, color: string, border = background) => ({
  background,
  hoverBackground: hover,
  activeBackground: hover,
  borderColor: border,
  hoverBorderColor: border === background ? hover : border,
  activeBorderColor: border === background ? hover : border,
  color,
  hoverColor: color,
  activeColor: color,
  focusRing: { color: 'var(--focus)', shadow: 'none' },
});

const quiet = (color: string, hover: string) => ({ color, hoverBackground: hover, activeBackground: hover });

/** Aura in violet. The values are in src/theme/tokens.css, this file only says where PrimeNG uses them. */
export const FnaraPreset = definePreset(Aura, {
  semantic: {
    typography: { fontSize: '15px' },
    focusRing: { width: '2px', style: 'solid', color: 'var(--focus)', offset: '2px' },
    primary: {
      ...scale('violet'),
      color: 'var(--primary)',
      contrastColor: 'var(--on-primary)',
      hoverColor: 'var(--primary-hover)',
      activeColor: 'var(--primary-active)',
    },
    surface: { 0: 'var(--gray-0)', ...scale('gray') },
    highlight: {
      background: 'var(--primary-tint)',
      focusBackground: 'var(--primary-tint)',
      color: 'var(--primary-ink)',
      focusColor: 'var(--primary-ink)',
    },
    text: {
      color: 'var(--ink)',
      hoverColor: 'var(--ink)',
      mutedColor: 'var(--ink-muted)',
      hoverMutedColor: 'var(--ink-muted)',
    },
    content: { borderRadius: '12px', borderColor: 'var(--line)', color: 'var(--ink)' },
    formField: {
      fontSize: '15px',
      paddingX: '12px',
      paddingY: '8px',
      sm: { fontSize: '13px', paddingX: '12px', paddingY: '6px' },
      borderRadius: '8px',
      borderColor: 'var(--line-strong)',
      hoverBorderColor: 'var(--ink-muted)',
      focusBorderColor: 'var(--focus)',
      invalidBorderColor: 'var(--danger)',
      color: 'var(--ink)',
      placeholderColor: 'var(--ink-subtle)',
      shadow: 'none',
    },
    mask: { background: 'var(--scrim)' },
    navigation: {
      item: {
        color: 'var(--ink)',
        focusColor: 'var(--ink)',
        focusBackground: 'var(--surface-sunken)',
        borderRadius: '8px',
        padding: '7px 10px',
        gap: '10px',
      },
      list: { padding: '6px' },
    },
    overlay: { navigation: { shadow: 'var(--shadow-overlay)' } },
  },
  components: {
    button: {
      root: {
        gap: '8px',
        paddingX: '16px',
        iconOnlyWidth: '40px',
        sm: { iconOnlyWidth: '32px' },
        primary: { focusRing: { color: 'var(--focus)', shadow: 'none' } },
        secondary: filled('var(--surface)', 'var(--surface-sunken)', 'var(--ink)', 'var(--line-strong)'),
        danger: filled('var(--danger)', 'var(--danger-hover)', 'var(--on-danger)'),
        /** Yellow, so only for the button that publishes waiting changes. */
        warn: filled('var(--beacon)', 'var(--beacon-hover)', 'var(--on-beacon)'),
      },
      text: {
        secondary: quiet('var(--ink)', 'var(--surface-sunken)'),
        danger: quiet('var(--danger-ink)', 'var(--danger-tint)'),
      },
    },
  },
});

/** Never applied to the document, so PrimeNG and Tailwind stay in light mode. */
export const DARK_MODE_SELECTOR = '.app-dark';
