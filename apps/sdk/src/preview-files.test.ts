// @vitest-environment node
import { build } from 'esbuild';
import { describe, expect, it } from 'vitest';

/** The source files that end up in the file built from this entry. */
async function sources(entry: string): Promise<string[]> {
  const { metafile } = await build({ entryPoints: [`src/${entry}.ts`], bundle: true, write: false, metafile: true, outdir: 'unused', format: 'esm' });
  return Object.keys(Object.values(metafile.outputs)[0]!.inputs);
}

describe('the code of the preview', () => {
  it.each(['browser', 'index', 'parts/tour', 'parts/announcement', 'parts/survey', 'parts/checklist', 'parts/hotspot', 'parts/resource-center', 'parts/resource-panel'])(
    'is not in what a visitor loads: %s',
    async (entry) => {
      expect((await sources(entry)).filter((file) => file.includes('preview'))).toEqual([]);
    },
  );

  it('is in its own file, which draws with the code of the player', async () => {
    expect(await sources('parts/preview')).toEqual(expect.arrayContaining(['src/preview.ts', 'src/tour-card.ts', 'src/blocks.ts', 'src/layer.ts']));
    expect(await sources('parts/tour')).toContain('src/tour-card.ts');
    expect(await sources('browser')).not.toContain('src/tour-card.ts');
  });
});
