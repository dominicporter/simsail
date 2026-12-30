import type { BoatSpec } from '../physics/boatSpec';
import type { BoatAppearance } from './appearance';
import { catalac8m, catalac8mAppearance } from './catalac8m';
import { diamond24, diamond24Appearance } from './diamond24';
import { snowgoose37Elite, snowgoose37EliteAppearance } from './snowgoose37Elite';

/** A particular boat: her name, the design she is, and how she sails and looks. */
export interface FleetBoat {
  id: string;
  name: string;
  design: string;
  spec: BoatSpec;
  look: BoatAppearance;
}

export const FLEET: readonly FleetBoat[] = [
  { id: 'tahnee', name: 'Tahnee', design: 'Prout Snowgoose 37 Elite', spec: snowgoose37Elite, look: snowgoose37EliteAppearance },
  { id: 'janus', name: 'Janus', design: 'Diamond 24 (Ernie Diamond, 1975)', spec: diamond24, look: diamond24Appearance },
  { id: 'twin-wakes', name: 'Twin Wakes', design: 'Catalac 8M (Tom Lack Catamarans)', spec: catalac8m, look: catalac8mAppearance },
];

/** The boat with this id, or the first in the fleet if there is none. */
export function fleetBoat(id: string | null | undefined): FleetBoat {
  return FLEET.find((boat) => boat.id === id) ?? FLEET[0]!;
}
