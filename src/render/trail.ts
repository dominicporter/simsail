import * as THREE from 'three';

/** A line on the water showing where the boat has been. */
export class Trail {
  readonly line: THREE.Line;
  private readonly positions: Float32Array;
  private count = 0;
  private lastX = Number.NaN;
  private lastZ = Number.NaN;

  constructor(
    private readonly maxPoints = 5000,
    private readonly spacing = 3,
  ) {
    this.positions = new Float32Array(maxPoints * 3);
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(this.positions, 3));
    geometry.setDrawRange(0, 0);
    this.line = new THREE.Line(
      geometry,
      new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.45 }),
    );
    this.line.frustumCulled = false;
  }

  add(x: number, z: number): void {
    if (Math.hypot(x - this.lastX, z - this.lastZ) < this.spacing) return;
    if (this.count === this.maxPoints) {
      this.positions.copyWithin(0, 3);
      this.count--;
    }
    this.positions.set([x, 0.6, z], this.count * 3);
    this.count++;
    this.lastX = x;
    this.lastZ = z;
    const geometry = this.line.geometry;
    geometry.setDrawRange(0, this.count);
    geometry.attributes.position!.needsUpdate = true;
  }

  clear(): void {
    this.count = 0;
    this.lastX = this.lastZ = Number.NaN;
    this.line.geometry.setDrawRange(0, 0);
  }
}
