import assert from 'node:assert/strict';
import { test } from 'node:test';
import { findColors } from './check-colors.mjs';

for (const line of [
  'color: #6144dc;',
  'background: rgb(97 68 220);',
  '<p style="color:crimson">',
  '<path fill="tomato" />',
  `<p [style.color]="'red'">`,
  "const style = { borderColor: 'white' };",
  '<p class="text-red-600">',
  '<p class="bg-[red]">',
]) {
  test(`finds the color in ${line}`, () => assert.deepEqual(findColors(`\n  ${line}`), [`2: ${line}`]));
}

for (const line of [
  'color: var(--primary);',
  'color: var(--red);',
  'color: currentColor;',
  '<a href="#add">Add</a>',
  `<a [href]="'#add'">Add</a>`,
  '<use fill="url(#fade)" />',
  '<p class="text-ink bg-surface">A red button on a white page</p>',
]) {
  test(`accepts ${line}`, () => assert.deepEqual(findColors(line), []));
}
