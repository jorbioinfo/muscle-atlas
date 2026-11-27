import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { buildModel, materialRole, TENDON_COLOR } from '../../src/scene/model.ts';
import { fixtureCatalog, fixtureScene } from './fixture.ts';

describe('materialRole', () => {
  it('uses the loaded slot for muscles', () => {
    expect(materialRole('muscle', 'muscle')).toBe('belly');
    expect(materialRole('muscle', 'tendon')).toBe('tendon');
  });
  it('draws every connective mesh with the tendon look', () => {
    expect(materialRole('connective', 'muscle')).toBe('tendon');
    expect(materialRole('connective', 'tendon')).toBe('tendon');
  });
});

describe('buildModel', () => {
  const model = buildModel(fixtureScene(), fixtureCatalog());

  it('groups node meshes into side entries and keeps bones as occluders', () => {
    expect(model.entries.map((e) => e.key).sort()).toEqual(['inner:L', 'outer:L', 'sheet:L']);
    expect(model.meshesOf('outer', 'L')).toHaveLength(2);
    expect(model.meshesOf('outer', 'R')).toEqual([]);
    expect(model.occluders).toHaveLength(1);
    expect(model.entries.flatMap((e) => e.meshes)).toHaveLength(4);
  });

  it('assigns belly / tendon clones per entry and pale look to connective entries', () => {
    const [belly, tendon] = model.meshesOf('outer', 'L');
    const outer = model.entries.find((e) => e.key === 'outer:L')!;
    expect(belly!.material).toBe(outer.belly);
    expect(tendon!.material).toBe(outer.tendon);
    const sheet = model.entries.find((e) => e.key === 'sheet:L')!;
    const sheetMat = model.meshesOf('sheet', 'L')[0]!.material as THREE.MeshStandardMaterial;
    expect(sheetMat).toBe(sheet.tendon);
    expect(sheetMat.color.getHex()).toBe(TENDON_COLOR.getHex());
  });

  it('gives each muscle mesh a hidden depth-only twin sharing its geometry', () => {
    for (const e of model.entries) {
      expect(e.proxies).toHaveLength(e.meshes.length);
      e.proxies.forEach((p, i) => {
        expect(p.geometry).toBe(e.meshes[i]!.geometry);
        expect(p.visible).toBe(false);
        expect((p.material as THREE.Material).colorWrite).toBe(false);
      });
    }
  });

  it('dispose frees geometries and materials', () => {
    const m = buildModel(fixtureScene(), fixtureCatalog());
    let disposed = 0;
    m.root.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) (o as THREE.Mesh).geometry.addEventListener('dispose', () => disposed++);
    });
    m.dispose();
    expect(disposed).toBeGreaterThanOrEqual(5); // 4 muscle meshes + 1 bone (proxies share)
  });
});
