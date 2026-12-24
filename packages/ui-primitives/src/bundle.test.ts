import { build } from 'esbuild';
import { describe, expect, it } from 'vitest';

async function bundle(contents: string): Promise<string> {
  const { outputFiles } = await build({
    stdin: { contents, loader: 'ts', resolveDir: decodeURIComponent(new URL('..', import.meta.url).pathname) },
    // By package name, so that `sideEffects` in package.json counts. From source, so no build is needed first.
    alias: { '@fnara/ui-primitives': './src/index.ts' },
    bundle: true,
    write: false,
  });
  return outputFiles[0]!.text;
}

describe('bundles', () => {
  it('leave the selector writer out unless it is imported', async () => {
    const finder = await bundle(`import { waitForElement } from '@fnara/ui-primitives'; console.log(waitForElement);`);
    expect(finder).toContain('waitForElement');
    expect(finder).not.toMatch(/describeElement|GENERATED_ID|byStructure/);
    const studio = await bundle(`import { describeElement } from '@fnara/ui-primitives'; console.log(describeElement);`);
    expect(studio).toMatch(/GENERATED_ID/);
  });
});
