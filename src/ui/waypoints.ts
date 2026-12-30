/**
 * Waypoints the user has saved, kept in the browser's local storage so they
 * are there next time. Positions are east/north metres from the chart origin.
 */
export interface Waypoint {
  name: string;
  east: number;
  north: number;
}

/** Anything with localStorage's get and set, so tests can pass a stand-in. */
export interface Store {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

const KEY = 'simsail.waypoints';

export class Waypoints {
  private list: Waypoint[];

  constructor(private readonly store: Store = localStorage) {
    this.list = Waypoints.read(store);
  }

  private static read(store: Store): Waypoint[] {
    try {
      const parsed: unknown = JSON.parse(store.getItem(KEY) ?? '[]');
      if (!Array.isArray(parsed)) return [];
      return parsed.filter(
        (w): w is Waypoint =>
          typeof w === 'object' && w !== null && typeof w.name === 'string' && Number.isFinite(w.east) && Number.isFinite(w.north),
      );
    } catch {
      return [];
    }
  }

  get all(): readonly Waypoint[] {
    return this.list;
  }

  /** The next free default name: WP 1, WP 2… */
  defaultName(): string {
    const taken = new Set(this.list.map((w) => w.name));
    let n = this.list.length + 1;
    while (taken.has(`WP ${n}`)) n++;
    return `WP ${n}`;
  }

  /** Save a waypoint; a blank name gets the default. */
  add(name: string, east: number, north: number): Waypoint {
    const waypoint = { name: name.trim() || this.defaultName(), east: Math.round(east), north: Math.round(north) };
    this.list = [...this.list, waypoint];
    this.store.setItem(KEY, JSON.stringify(this.list));
    return waypoint;
  }

  remove(index: number): void {
    this.list = this.list.filter((_, k) => k !== index);
    this.store.setItem(KEY, JSON.stringify(this.list));
  }
}
