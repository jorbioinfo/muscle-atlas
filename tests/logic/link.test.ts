import { afterEach, describe, expect, it } from 'vitest';
import { validateHighlight, type HighlightFile } from '../../src/logic/highlight.ts';
import {
  buildHighlightUrl,
  decodeHighlightFragment,
  encodeHighlightFragment,
  LINK_PARAM,
  LINK_VERSION,
  MAX_INFLATED_BYTES,
} from '../../src/logic/link.ts';

const CJK = /[一-鿿]/;

function sampleFile(): HighlightFile {
  const targets: Record<string, number> = {};
  const values = [0, 0.35, 1];
  for (let i = 0; i < 27; i++) targets[`muscle-${i}`] = values[i % 3]!;
  targets['x:L'] = 0.35;
  targets['group:y'] = 1;
  targets['z:R'] = 0;
  return { version: 1, title: '右手側拉：前臂屈肌群用力', targets };
}

/** Test-only helpers: raw deflate + base64url, independent of the module under test. */
async function deflateRaw(text: string): Promise<Uint8Array> {
  const stream = new Blob([text]).stream().pipeThrough(new CompressionStream('deflate-raw'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}
function toBase64Url(bytes: Uint8Array): string {
  return Buffer.from(bytes).toString('base64url');
}

describe('link codec', () => {
  it('exports the agreed constants', () => {
    expect(LINK_PARAM).toBe('h');
    expect(LINK_VERSION).toBe('1');
    expect(MAX_INFLATED_BYTES).toBe(65536);
  });

  it('round trip returns the validated file', async () => {
    const f = sampleFile();
    expect(Object.keys(f.targets)).toHaveLength(30);
    const fragment = await encodeHighlightFragment(f);
    expect(await decodeHighlightFragment(fragment)).toEqual(validateHighlight(f));
    expect(await decodeHighlightFragment('#' + fragment)).toEqual(validateHighlight(f));
  });

  it('fragment is h=1.<base64url without padding>', async () => {
    expect(await encodeHighlightFragment(sampleFile())).toMatch(/^h=1\.[A-Za-z0-9_-]+$/);
  });

  it('encoding does not depend on key insertion order', async () => {
    const a: HighlightFile = { version: 1, title: 't', targets: { b: 0.5, a: 1 } };
    const b: HighlightFile = { targets: { a: 1, b: 0.5 }, title: 't', version: 1 };
    expect(await encodeHighlightFragment(a)).toBe(await encodeHighlightFragment(b));
  });

  it('finds the entry among other & entries', async () => {
    const fragment = await encodeHighlightFragment(sampleFile());
    expect(await decodeHighlightFragment(`#foo=1&${fragment}&bar=2`)).toEqual(validateHighlight(sampleFile()));
  });

  it('returns null when there is no h= entry', async () => {
    expect(await decodeHighlightFragment('')).toBeNull();
    expect(await decodeHighlightFragment('#')).toBeNull();
    expect(await decodeHighlightFragment('#foo=1')).toBeNull();
  });

  it('rejects bad fragments with a Chinese message', async () => {
    const valid = (await encodeHighlightFragment(sampleFile())).slice('h=1.'.length);
    const noTargets = toBase64Url(await deflateRaw('{"version":1}'));
    const notJson = toBase64Url(await deflateRaw('{not json'));
    for (const hash of [
      '#h=2.AAAA',
      '#h=1.***',
      '#h=1.' + valid.slice(0, 10),
      '#h=1.' + noTargets,
      '#h=1.' + notJson,
    ]) {
      await expect(decodeHighlightFragment(hash), hash).rejects.toThrow(CJK);
    }
  });

  it('rejects a payload that inflates past the size cap', async () => {
    const big = toBase64Url(await deflateRaw('a'.repeat(70_000)));
    await expect(decodeHighlightFragment('#h=1.' + big)).rejects.toThrow('連結裡的分析結果太大');
  });

  it('buildHighlightUrl normalises the trailing slash', async () => {
    const f = sampleFile();
    const fragment = await encodeHighlightFragment(f);
    expect(await buildHighlightUrl('https://example.test/muscle-atlas', f)).toBe(
      `https://example.test/muscle-atlas/#${fragment}`,
    );
    expect(await buildHighlightUrl('https://example.test/muscle-atlas/', f)).toBe(
      `https://example.test/muscle-atlas/#${fragment}`,
    );
  });

  describe('without DecompressionStream', () => {
    const original = globalThis.DecompressionStream;
    afterEach(() => {
      globalThis.DecompressionStream = original;
    });

    it('decode asks the user to update the browser', async () => {
      const fragment = await encodeHighlightFragment(sampleFile());
      // @ts-expect-error simulating an old browser
      delete globalThis.DecompressionStream;
      await expect(decodeHighlightFragment(fragment)).rejects.toThrow(
        '此瀏覽器無法讀取連結裡的分析結果，請更新瀏覽器後再試',
      );
    });
  });
});
