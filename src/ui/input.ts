/** Tracks held keys and one-shot key presses. */
export class Keyboard {
  private readonly held = new Set<string>();
  private readonly pressed = new Set<string>();
  /** Keys that went down while Shift was held. */
  private readonly shifted = new Set<string>();

  constructor(target: Window = window) {
    target.addEventListener('keydown', (e) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) return;
      if (!this.held.has(e.code)) {
        this.pressed.add(e.code);
        if (e.shiftKey) this.shifted.add(e.code);
      }
      this.held.add(e.code);
      if (e.code.startsWith('Arrow') || e.code === 'Space') e.preventDefault();
    });
    target.addEventListener('keyup', (e) => {
      this.held.delete(e.code);
      // Space is a control here, so it mustn't also press whichever button has focus.
      if (e.code === 'Space' && !(e.target instanceof HTMLInputElement)) e.preventDefault();
    });
    target.addEventListener('blur', () => this.held.clear());
  }

  /** Press a key from an on-screen button, as if it were the keyboard. */
  virtualDown(code: string): void {
    if (!this.held.has(code)) this.pressed.add(code);
    this.held.add(code);
  }

  virtualUp(code: string): void {
    this.held.delete(code);
  }

  isHeld(...codes: string[]): boolean {
    return codes.some((c) => this.held.has(c));
  }

  /** True once per key press, for any of the given keys. */
  wasPressed(...codes: string[]): boolean {
    let hit = false;
    for (const code of codes) {
      if (this.pressed.delete(code)) hit = true;
    }
    return hit;
  }

  /** Like wasPressed, but also says whether Shift was held when the key went down. */
  press(code: string): 'none' | 'plain' | 'shift' {
    if (!this.wasPressed(code)) return 'none';
    return this.shifted.has(code) ? 'shift' : 'plain';
  }

  endFrame(): void {
    this.pressed.clear();
    this.shifted.clear();
  }
}
