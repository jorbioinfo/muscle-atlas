import { describe, expect, it } from 'vitest';
import { describeFailure } from '../../src/ui/errors.ts';

const URL = '/models/body.glb';
/** What three's FileLoader rejects with on a non-2xx answer (its HttpError is not exported). */
class HttpError extends Error {
  constructor(message: string, readonly response: { status: number; statusText: string }) {
    super(message);
  }
}
// Latin letters allowed on screen here: the file path, and the words HTTP, WebGL, glb, npm run dev / preview.
const ALLOWED = /\/models\/body\.glb|HTTP|WebGL|glb|npm run dev|npm run preview|Chrome|Edge|Safari/g;
const noRawEnglish = (s: string) => expect(s.replace(ALLOWED, '')).not.toMatch(/[A-Za-z]{3,}/);

describe('describeFailure (plan Review Focus 5: a readable message, never a blank page or raw English)', () => {
  it('WebGL unavailable at start', () => {
    const t = describeFailure('start', new Error('THREE.WebGLRenderer: Error creating WebGL context.'), URL);
    expect(t.title).toBe('無法啟動 3D 顯示');
    expect(t.detail).toContain('WebGL');
    noRawEnglish(t.detail);
  });
  it('any other start failure', () => {
    const t = describeFailure('start', new Error('Shader compile failed'), URL);
    expect(t.title).toBe('無法啟動 3D 顯示');
    expect(t.detail).not.toContain('Shader');
    noRawEnglish(t.detail);
  });
  it('model not found (HTTP 404 from a static server or vite preview)', () => {
    const t = describeFailure('model', new HttpError('fetch for "x" responded with 404: Not Found', { status: 404, statusText: 'Not Found' }), URL);
    expect(t).toEqual({ title: '模型載入失敗', detail: '找不到模型檔（HTTP 404）：/models/body.glb' });
  });
  it('other HTTP status', () => {
    const t = describeFailure('model', new HttpError('fetch … responded with 500: Internal Server Error', { status: 500, statusText: 'Internal Server Error' }), URL);
    expect(t.detail).toBe('伺服器無法提供模型檔（HTTP 500）：/models/body.glb');
  });
  it('network failure (Chrome, Safari and Firefox wordings)', () => {
    for (const msg of ['Failed to fetch', 'Load failed', 'NetworkError when attempting to fetch resource.']) {
      const t = describeFailure('model', new TypeError(msg), URL);
      expect(t.title).toBe('模型載入失敗');
      expect(t.detail).toContain('連不上伺服器');
      noRawEnglish(t.detail);
    }
  });
  it('an HTML page instead of the model (dev server fallback for a missing file)', () => {
    const t = describeFailure('model', new SyntaxError('Unexpected token \'<\', "<!doctype "... is not valid JSON'), URL);
    expect(t.detail).toBe('找不到模型檔，或檔案不是有效的 glb：/models/body.glb');
  });
  it('anything else while loading: a Chinese message, not the raw one', () => {
    for (const err of [new Error('THREE.GLTFLoader: Unsupported asset.'), new TypeError("Cannot read properties of undefined (reading 'x')"), 'boom', undefined]) {
      const t = describeFailure('model', err, URL);
      expect(t.title).toBe('模型載入失敗');
      expect(t.detail).toBe('模型檔無法讀取，可能已損毀：/models/body.glb');
    }
  });
});
