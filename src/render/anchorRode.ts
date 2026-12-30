import * as THREE from 'three';
import { bowPosition, reach, type Anchor } from '../physics/anchor';
import type { BoatState } from '../physics/boat';
import type { BoatSpec } from '../physics/boatSpec';

const POINTS = 16;

/**
 * The anchor rode, from the bow roller down into the water: hanging in a deep
 * curve while slack, straightening as the boat lies back on it.
 */
export class AnchorRode {
  readonly line: THREE.Line;
  private readonly positions = new Float32Array(POINTS * 3);

  constructor(private readonly spec: BoatSpec) {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(this.positions, 3));
    this.line = new THREE.Line(geometry, new THREE.LineBasicMaterial({ color: 0x2a2a2a }));
    this.line.frustumCulled = false;
    this.line.visible = false;
  }

  update(state: BoatState, anchor: Anchor | null): void {
    this.line.visible = anchor !== null;
    if (!anchor) return;
    const bow = bowPosition(this.spec, state);
    const top = this.spec.rig.deckHeight;
    const distance = Math.hypot(anchor.east - bow.east, anchor.north - bow.north);
    const slack = Math.max(0, 1 - distance / Math.max(1, reach(anchor)));
    const sag = (0.3 + 2 * slack) * anchor.depth;
    for (let k = 0; k < POINTS; k++) {
      const t = k / (POINTS - 1);
      const y = Math.max(-anchor.depth, top + (-anchor.depth - top) * t - sag * Math.sin(Math.PI * t));
      this.positions.set(
        [bow.east + (anchor.east - bow.east) * t, y, -(bow.north + (anchor.north - bow.north) * t)],
        k * 3,
      );
    }
    this.line.geometry.attributes.position!.needsUpdate = true;
  }
}
