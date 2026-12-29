import * as THREE from 'three';
import type { Terrain } from '../world/terrain';

/** Grid squares entirely deeper than this are left out: the sea surface hides them. */
const HIDDEN_DEPTH = -3;

const SAND = new THREE.Color(0xd8c79a);
const WET_SAND = new THREE.Color(0x9c8a63);
const ROCK = new THREE.Color(0x6b6257);
const DARK_ROCK = new THREE.Color(0x4a4640);
const GRASS = new THREE.Color(0x5f7f3e);
const HILL = new THREE.Color(0x7a7a52);

/**
 * Surface colour from height and steepness: gentle shores are beaches, steep
 * ones are rock (cliffs), and the land behind is grass that browns with height.
 */
function surfaceColour(height: number, slope: number, out: THREE.Color): THREE.Color {
  if (height < 0) return out.copy(WET_SAND).lerp(DARK_ROCK, THREE.MathUtils.smoothstep(slope, 0.25, 0.6));
  const steep = THREE.MathUtils.smoothstep(slope, 0.35, 0.8);
  const shore = 1 - THREE.MathUtils.smoothstep(height, 2, 6);
  out.copy(GRASS).lerp(HILL, THREE.MathUtils.smoothstep(height, 60, 250));
  out.lerp(SAND, shore * (1 - steep));
  return out.lerp(ROCK, steep);
}

/** A mesh of the land and shallow sea bed from a terrain grid, in scene coordinates. */
export function buildLand(terrain: Terrain): THREE.Mesh {
  const { cols, rows, cell, west, south } = terrain.meta;
  const positions = new Float32Array(cols * rows * 3);
  const colours = new Float32Array(cols * rows * 3);
  const colour = new THREE.Color();
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < cols; i++) {
      const v = j * cols + i;
      const h = terrain.at(i, j);
      positions[v * 3] = west + i * cell;
      positions[v * 3 + 1] = h;
      positions[v * 3 + 2] = -(south + j * cell);
      const dx = terrain.at(Math.min(i + 1, cols - 1), j) - terrain.at(Math.max(i - 1, 0), j);
      const dy = terrain.at(i, Math.min(j + 1, rows - 1)) - terrain.at(i, Math.max(j - 1, 0));
      const slope = Math.hypot(dx, dy) / (2 * cell);
      surfaceColour(h, slope, colour).toArray(colours, v * 3);
    }
  }

  const indices: number[] = [];
  for (let j = 0; j < rows - 1; j++) {
    for (let i = 0; i < cols - 1; i++) {
      const a = j * cols + i;
      const b = a + 1;
      const c = a + cols;
      const d = c + 1;
      const highest = Math.max(terrain.heights[a]!, terrain.heights[b]!, terrain.heights[c]!, terrain.heights[d]!) * terrain.meta.scale;
      if (highest < HIDDEN_DEPTH) continue;
      // Scene z points south, so this winding faces up.
      indices.push(a, b, c, b, d, c);
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.BufferAttribute(colours, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  const mesh = new THREE.Mesh(geometry, new THREE.MeshLambertMaterial({ vertexColors: true }));
  mesh.receiveShadow = false;
  mesh.frustumCulled = false;
  return mesh;
}
