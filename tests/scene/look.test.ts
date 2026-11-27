import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { patchFragment } from '../../src/scene/look.ts';

describe('patchFragment', () => {
  it("splices the fx code into three's physical fragment shader", () => {
    const out = patchFragment(THREE.ShaderLib.physical.fragmentShader);
    expect(out).not.toBeNull();
    expect(out).toContain('uniform float fxRim;');
    expect(out).toContain('fxGhost');
    expect(out).toContain('#include <opaque_fragment>'); // the original output still follows
  });
  it('returns null when the chunk is missing, so the caller can warn instead of failing silently', () => {
    expect(patchFragment('void main() { gl_FragColor = vec4(1.0); }')).toBeNull();
  });
});
