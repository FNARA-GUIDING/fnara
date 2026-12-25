import type { Language, Theme } from '@fnara/contracts';
import { addStyles, OVERLAY_ROOT_ID } from '@fnara/ui-primitives';
import { el } from './dom.js';

/**
 * `!important` on the host element: the styles of the page win over the ones in here, unless these are important.
 * The colors come from the theme, see `createLayer`.
 * Each file of a guide adds these again, also after the styles of other guides. So a guide that changes `.card`
 * needs the stronger `.card.name`.
 */
const CSS = `
:host{all:initial!important;position:fixed!important;inset:0 auto auto 0!important;z-index:var(--fnara-z)!important}
:host::backdrop{display:none!important}
*{box-sizing:border-box}
.layer{color:var(--fnara-color-fg);font-size:15px;line-height:22px;text-align:start}
.dim{position:fixed;inset:0;background:rgba(20,14,44,.45)}
.spot{position:fixed;border-radius:10px;pointer-events:none;box-shadow:0 0 0 3px #ffc62e}
.spot.dark{box-shadow:0 0 0 3px #ffc62e,0 0 0 9999px rgba(20,14,44,.45)}
.card{position:fixed;inset:0 auto auto 0;margin:0;padding:0;border:0;max-width:calc(100vw - 24px);max-height:none;overflow:visible;color:inherit;background:var(--fnara-color-bg);border-radius:var(--fnara-radius);box-shadow:0 0 0 1px rgba(30,20,70,.12),0 16px 40px rgba(30,20,70,.24);outline:0}
.card::backdrop{background:rgba(20,14,44,.45)}
.body{position:relative;display:grid;gap:10px;padding:18px;overflow:auto;overscroll-behavior:contain;border-radius:inherit}
.arrow{position:absolute;width:14px;height:14px;background:inherit;transform:rotate(45deg);box-shadow:0 0 0 1px rgba(30,20,70,.12)}
h2,p{margin:0;font:inherit;white-space:pre-line;overflow-wrap:anywhere}
h2{font-size:17px;line-height:23px;font-weight:700}
h2:first-child{padding-inline-end:28px}
p{opacity:.86}
p:first-child{padding-inline-end:28px}
/* A line in the main language may run against the layer, and then the close button is at its start. */
[dir=rtl] :is(h2,p)[dir=ltr]:first-child,[dir=ltr] :is(h2,p)[dir=rtl]:first-child{padding-inline:28px}
img,.video{display:block;width:100%;border:0;border-radius:calc(var(--fnara-radius)*.6)}
img{max-height:40vh;object-fit:contain}
.video{aspect-ratio:16/9;background:#000}
hr{width:100%;margin:0;border:0;border-top:1px solid;opacity:.22}
/* What comes first may not let the close button cover what follows, or a button: a divider, a picture that is thin or did not load. */
.card>.body>:is(img,hr):first-child{min-height:16px}
.card>.body>.row:first-child{padding-inline-end:32px}
.card>.body>img.broken:first-child{padding-inline:32px}
.row{display:flex;flex-wrap:wrap;align-items:center;justify-content:flex-end;gap:8px;margin-top:4px}
button{font:inherit;color:inherit;background:none;border:0;cursor:pointer}
.button{min-height:38px;padding:4px 16px;font-weight:600;border-radius:calc(var(--fnara-radius)*.6)}
.primary{color:var(--on-accent);background:var(--fnara-color-accent)}
.secondary{box-shadow:inset 0 0 0 1px}
.back{padding:4px 8px;opacity:.85}
.close{position:absolute;top:10px;inset-inline-end:10px;width:32px;height:32px;border-radius:8px;background:var(--fnara-color-bg);z-index:1}
.close:hover{box-shadow:inset 0 0 0 1px}
.close::before,.close::after{content:"";position:absolute;inset:15px 9px;background:currentColor;transform:rotate(45deg)}
.close::after{transform:rotate(-45deg)}
button:focus-visible,.body:focus-visible{outline:2px solid;outline-offset:2px}
.body:focus-visible{outline-offset:-2px}
.dots{display:flex;margin-inline-end:auto}
.dots i{position:relative;width:9px;height:9px;margin-inline-end:10px;border:2px solid var(--fnara-color-accent);border-radius:9px}
.dots i:not(:last-child)::after{content:"";position:absolute;inset-inline-start:7px;top:1.5px;width:10px;height:2px;background:var(--fnara-color-accent)}
.dots .on{background:var(--fnara-color-accent)}
.status{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}
@media (prefers-reduced-motion:no-preference){.card{animation:in .18s ease-out}@keyframes in{from{opacity:0}}}
`;

/** Black or white, whichever can be read on this color. One of the two always has a contrast of 4.5 or more. */
export function textOn(color: string): string {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const part = parseInt(color.slice(i, i + 2), 16) / 255;
    return part <= 0.03928 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 1.05 / (0.2126 * r + 0.7152 * g + 0.0722 * b + 0.05) >= 4.5 ? '#fff' : '#000';
}

/** What one guide draws goes in here: it has the theme, the language and the reading direction. */
export function createLayer(theme: Theme, { code, direction }: Language): HTMLElement {
  const layer = el('div', 'layer');
  layer.lang = code;
  layer.dir = direction;
  // By script, not in a `style` attribute: a content security policy may block those.
  layer.style.fontFamily = theme.fontFamily;
  layer.style.setProperty('--fnara-color-accent', theme.accentColor);
  layer.style.setProperty('--on-accent', textOn(theme.accentColor));
  layer.style.setProperty('--fnara-radius', `${theme.radius}px`);
  return layer;
}

export function mountLayer(root: ShadowRoot, layer: HTMLElement): void {
  addStyles(root, CSS);
  root.append(layer);
}

/**
 * Guides that want the person for themselves: a tour, a message in the center and a survey. They have the class `solo`.
 * One that comes by itself does not start over another. A new page load or an event gives it another chance.
 */
export const isTaken = (): boolean => !!document.getElementById(OVERLAY_ROOT_ID)?.shadowRoot?.querySelector('.solo');

/** Leaves nothing on the page once the last guide is gone. */
export function removeLayer(layer: HTMLElement): void {
  const root = layer.getRootNode() as Partial<ShadowRoot>;
  layer.remove();
  if (!root.querySelector?.('.layer')) root.host?.remove();
}
