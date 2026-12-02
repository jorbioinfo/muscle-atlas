import * as THREE from 'three';

/**
 * Per-material uniforms for the two view-dependent touches the standard lighting can't give:
 * - `rim`: a fresnel edge light (selection, hover, a lit muscle in a highlight), in `rimColor`;
 * - `ghost`: 0–1, turns a faded surface into an x-ray silhouette — near-clear where it faces the
 *   camera, a little denser at its grazing edges — so ghosts read as the body's outline.
 * Every entry's material clone gets its own uniforms but shares one compiled program.
 */
export interface Fx {
  rim: { value: number };
  rimColor: { value: THREE.Color };
  ghost: { value: number };
}

const FRAGMENT_HEAD = /* glsl */ `
uniform float fxRim;
uniform vec3 fxRimColor;
uniform float fxGhost;
uniform vec3 atlasScan;
varying float atlasHeight;
`;

const FRAGMENT_FX = /* glsl */ `
{
  float fxFacing = saturate( dot( normal, normalize( vViewPosition ) ) );
  float fxEdge = pow( 1.0 - fxFacing, 3.0 );
  outgoingLight += fxRimColor * ( fxRim * fxEdge );
  float scan = atlasScan.z * ( 1.0 - smoothstep( 0.0, atlasScan.y, abs( atlasHeight - atlasScan.x ) ) );
  outgoingLight += vec3( 0.36, 0.83, 0.75 ) * scan;
  diffuseColor.a *= mix( 1.0, mix( 0.35, 2.4, pow( 1.0 - fxFacing, 2.0 ) ), fxGhost );
  diffuseColor.a = mix( diffuseColor.a, max( diffuseColor.a, 0.48 ), scan );
}
#include <opaque_fragment>
`;

const HOOK = '#include <opaque_fragment>';

/**
 * Pure: the fragment shader with the fx code spliced in before three's final output chunk, or
 * null when that chunk is missing (a future three release may rename it).
 */
export function patchFragment(src: string): string | null {
  if (!src.includes(HOOK)) return null;
  return FRAGMENT_HEAD + src.replace(HOOK, FRAGMENT_FX);
}

let warned = false;
export const bodyScan = { value: new THREE.Vector3(0, 1, 0) }; // height, width, strength, shared by the atlas materials

export function fxOf(mat: THREE.Material): Fx {
  return mat.userData.fx as Fx;
}

/** Gives `mat` its own fx uniforms and the shader hook (call again on each clone). */
export function installFx(mat: THREE.MeshStandardMaterial): THREE.MeshStandardMaterial {
  const fx: Fx = { rim: { value: 0 }, rimColor: { value: new THREE.Color(1, 1, 1) }, ghost: { value: 0 } };
  mat.userData.fx = fx;
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.fxRim = fx.rim;
    shader.uniforms.fxRimColor = fx.rimColor;
    shader.uniforms.fxGhost = fx.ghost;
    shader.uniforms.atlasScan = bodyScan;
    shader.vertexShader = 'varying float atlasHeight;\n' + shader.vertexShader.replace(
      '#include <project_vertex>', '#include <project_vertex>\natlasHeight = ( modelMatrix * vec4( transformed, 1.0 ) ).y;',
    );
    const patched = patchFragment(shader.fragmentShader);
    if (patched) shader.fragmentShader = patched;
    else if (!warned) {
      warned = true; // once: every material shares the same shader source
      console.warn('[atlas] shader chunk "opaque_fragment" not found: selection rim and ghost look are off');
    }
  };
  // Same hook text for every clone, shared by opaque and blended muscle draws.
  mat.customProgramCacheKey = () => 'atlas-fx-2';
  return mat;
}
