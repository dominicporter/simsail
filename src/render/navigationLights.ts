import * as THREE from 'three';
import type { BoatSpec } from '../physics/boatSpec';
import { lightSprite, setSpriteNight } from './glow';

const DEG = Math.PI / 180;
/** Sidelights show from dead ahead to 22.5° abaft the beam; the sternlight covers the rest. */
const SIDELIGHT_ARC = 112.5 * DEG;

/**
 * A sailing vessel's lights at night. Under way: red to port, green to
 * starboard and white astern, each seen only from within its arc. At anchor
 * those go off and an all-round white anchor light shows at the masthead.
 */
export class NavigationLights {
  private readonly port = lightSprite(0xff3b2a);
  private readonly starboard = lightSprite(0x3cff6e);
  private readonly stern = lightSprite(0xfff4d6);
  private readonly anchorLight = lightSprite(0xfff4d6);
  private readonly local = new THREE.Vector3();
  private on = false;
  private anchored = false;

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
    // On the masthead, as the rig is drawn: the mast rises from the deck to just above the hounds.
    this.anchorLight.position.set(0, spec.rig.deckHeight + spec.rig.I + 0.5 + 0.2, -spec.rig.mastX);
    for (const light of [this.port, this.starboard, this.stern, this.anchorLight]) {
      light.visible = false;
      setSpriteNight(light, true, 0.6, 0.03);
      boat.add(light);
    }
  }

  setOn(on: boolean): void {
    this.on = on;
  }

  setAnchored(anchored: boolean): void {
    this.anchored = anchored;
  }

  update(camera: THREE.Vector3): void {
    this.anchorLight.visible = this.on && this.anchored;
    if (!this.on || this.anchored) {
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
