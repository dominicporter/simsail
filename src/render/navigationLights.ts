import * as THREE from 'three';
import type { BoatSpec } from '../physics/boatSpec';
import { lightSprite, setSpriteNight } from './glow';

const DEG = Math.PI / 180;
/** Sidelights show from dead ahead to 22.5° abaft the beam; the sternlight covers the rest. */
const SIDELIGHT_ARC = 112.5 * DEG;

/**
 * A sailing vessel's navigation lights: red to port, green to starboard and
 * white astern, each seen only from within its arc.
 */
export class NavigationLights {
  private readonly port = lightSprite(0xff3b2a);
  private readonly starboard = lightSprite(0x3cff6e);
  private readonly stern = lightSprite(0xfff4d6);
  private readonly local = new THREE.Vector3();
  private on = false;

  constructor(
    private readonly boat: THREE.Object3D,
    spec: BoatSpec,
  ) {
    const halfSpacing = spec.hull.spacing / 2;
    const deck = spec.rig.deckHeight;
    // Boat frame: forward is −z, starboard +x.
    this.port.position.set(-halfSpacing, deck + 0.6, -(spec.loa / 2 - 0.5));
    this.starboard.position.set(halfSpacing, deck + 0.6, -(spec.loa / 2 - 0.5));
    this.stern.position.set(0, deck + 0.9, spec.loa / 2 - 0.4);
    for (const light of [this.port, this.starboard, this.stern]) {
      light.visible = false;
      setSpriteNight(light, true, 0.6, 0.03);
      boat.add(light);
    }
  }

  setOn(on: boolean): void {
    this.on = on;
  }

  update(camera: THREE.Vector3): void {
    if (!this.on) {
      this.port.visible = this.starboard.visible = this.stern.visible = false;
      return;
    }
    this.local.copy(camera);
    this.boat.worldToLocal(this.local);
    // Bearing of the viewer from the bow, positive to starboard.
    const bearing = Math.atan2(this.local.x, -this.local.z);
    this.starboard.visible = bearing >= 0 && bearing <= SIDELIGHT_ARC;
    this.port.visible = bearing <= 0 && bearing >= -SIDELIGHT_ARC;
    this.stern.visible = Math.abs(bearing) > SIDELIGHT_ARC;
  }
}
