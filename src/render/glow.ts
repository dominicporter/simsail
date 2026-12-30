import * as THREE from 'three';

let texture: THREE.Texture | undefined;

/** A soft round glow for lights, shared by every light sprite. */
export function glowTexture(): THREE.Texture {
  if (texture) return texture;
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const gradient = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  gradient.addColorStop(0, 'rgba(255,255,255,1)');
  gradient.addColorStop(0.2, 'rgba(255,255,255,0.85)');
  gradient.addColorStop(0.45, 'rgba(255,255,255,0.25)');
  gradient.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, size, size);
  texture = new THREE.CanvasTexture(canvas);
  return texture;
}

export function lightSprite(colour: number): THREE.Sprite {
  return new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: glowTexture(),
      color: colour,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      transparent: true,
    }),
  );
}

/**
 * Day: a small glow sized in metres. Night: a point of light that stays the
 * same size on screen however far away it is, as real lights look.
 */
export function setSpriteNight(sprite: THREE.Sprite, night: boolean, daySize: number, nightSize: number): void {
  const material = sprite.material;
  material.sizeAttenuation = !night;
  material.needsUpdate = true;
  sprite.scale.setScalar(night ? nightSize : daySize);
}
