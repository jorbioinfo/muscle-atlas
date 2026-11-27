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
`;

const FRAGMENT_FX = /* glsl */ `
{
  float fxFacing = saturate( dot( normal, normalize( vViewPosition ) ) );
  float fxEdge = pow( 1.0 - fxFacing, 3.0 );
  outgoingLight += fxRimColor * ( fxRim * fxEdge );
  diffuseColor.a *= mix( 1.0, mix( 0.35, 2.4, pow( 1.0 - fxFacing, 2.0 ) ), fxGhost );
}
#include <opaque_fragment>
`;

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
    shader.fragmentShader = FRAGMENT_HEAD + shader.fragmentShader.replace('#include <opaque_fragment>', FRAGMENT_FX);
  };
  // Same hook text for every clone → one program per variant, shared by all entries.
  mat.customProgramCacheKey = () => 'atlas-fx-1';
  return mat;
}
