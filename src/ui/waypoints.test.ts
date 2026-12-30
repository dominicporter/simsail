import { describe, expect, it } from 'vitest';
import { Waypoints, type Store } from './waypoints';

function memoryStore(): Store & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return { data, getItem: (k) => data.get(k) ?? null, setItem: (k, v) => void data.set(k, v) };
}

describe('waypoints', () => {
  it('numbers unnamed waypoints and keeps them for next time', () => {
    const store = memoryStore();
    const first = new Waypoints(store);
    expect(first.defaultName()).toBe('WP 1');
    first.add('', 100.4, -20.6);
    first.add('Inchcolm', -5000, 3000);
    expect(first.defaultName()).toBe('WP 3');

    const later = new Waypoints(store);
    expect(later.all).toEqual([
      { name: 'WP 1', east: 100, north: -21 },
      { name: 'Inchcolm', east: -5000, north: 3000 },
    ]);
  });

  it('skips default names already taken, and forgets deleted ones', () => {
    const store = memoryStore();
    const w = new Waypoints(store);
    w.add('WP 2', 0, 0);
    expect(w.defaultName()).toBe('WP 3');
    w.remove(0);
    expect(new Waypoints(store).all).toEqual([]);
  });

  it('ignores anything unreadable in storage', () => {
    const store = memoryStore();
    store.setItem('simsail.waypoints', '{not json');
    expect(new Waypoints(store).all).toEqual([]);
    store.setItem('simsail.waypoints', JSON.stringify([{ name: 'ok', east: 1, north: 2 }, { name: 3 }, null]));
    expect(new Waypoints(store).all).toEqual([{ name: 'ok', east: 1, north: 2 }]);
  });
});
