import * as THREE from 'three';
import { bridleLayout, reach, type Anchor } from '../physics/anchor';
import type { BoatState } from '../physics/boat';
import type { BoatSpec } from '../physics/boatSpec';

const POINTS = 16;
/** Height of the bridle's hook above the water, m: it hangs just clear. */
const HOOK_HEIGHT = 0.3;

/**
 * The anchor rode: the bridle's legs from each bow down to the hook (or the
 * bow roller, without a bridle), then the chain into the water, hanging in a
 * deep curve while slack and straightening as the boat lies back on it.
 */
export class AnchorRode {
  readonly root = new THREE.Group();
  private readonly chainPositions = new Float32Array(POINTS * 3);
  private readonly bridlePositions = new Float32Array(2 * 2 * 3);
  private readonly chain: THREE.Line;
  private readonly bridle: THREE.LineSegments;

  constructor(private readonly spec: BoatSpec) {
    const chain = new THREE.BufferGeometry();
    chain.setAttribute('position', new THREE.BufferAttribute(this.chainPositions, 3));
    this.chain = new THREE.Line(chain, new THREE.LineBasicMaterial({ color: 0x2a2a2a }));
    const bridle = new THREE.BufferGeometry();
    bridle.setAttribute('position', new THREE.BufferAttribute(this.bridlePositions, 3));
    this.bridle = new THREE.LineSegments(bridle, new THREE.LineBasicMaterial({ color: 0xf2f0e6 }));
    for (const line of [this.chain, this.bridle]) line.frustumCulled = false;
    this.bridle.visible = spec.anchorBridle !== undefined && spec.hull.count > 1;
    this.root.add(this.chain, this.bridle);
    this.root.visible = false;
  }

  update(state: BoatState, anchor: Anchor | null): void {
    this.root.visible = anchor !== null;
    if (!anchor) return;
    const { bows, hook } = bridleLayout(this.spec, state, anchor);
    const deck = this.spec.rig.deckHeight;
    const hasBridle = this.bridle.visible;
    const top = hasBridle ? HOOK_HEIGHT : deck;
    if (hasBridle) {
      bows.forEach((bow, k) => {
        this.bridlePositions.set([bow.east, deck, -bow.north, hook.east, HOOK_HEIGHT, -hook.north], k * 6);
      });
      this.bridle.geometry.attributes.position!.needsUpdate = true;
    }
    const distance = Math.hypot(anchor.east - hook.east, anchor.north - hook.north);
    const slack = Math.max(0, 1 - distance / Math.max(1, reach(anchor)));
    const sag = (0.3 + 2 * slack) * anchor.depth;
    for (let k = 0; k < POINTS; k++) {
      const t = k / (POINTS - 1);
      const y = Math.max(-anchor.depth, top + (-anchor.depth - top) * t - sag * Math.sin(Math.PI * t));
      this.chainPositions.set([hook.east + (anchor.east - hook.east) * t, y, -(hook.north + (anchor.north - hook.north) * t)], k * 3);
    }
    this.chain.geometry.attributes.position!.needsUpdate = true;
  }
}
