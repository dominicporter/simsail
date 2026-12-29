import * as THREE from 'three';

/**
 * Wakes from each hull, drawn into a top-down "wake map" around the boat that
 * the ocean shader reads to add foam and disturbed water.
 *
 * Each emitter leaves a ribbon of samples on the water. A ribbon widens with
 * age at the Kelvin angle (19.5° either side of the track), so the outer edges
 * form the classic V of diverging waves, while the centre holds the churned
 * water behind the hull. Faster boats leave wider, longer-lasting and more
 * turbulent wakes.
 *
 * Map channels: R = churned water behind the hull, G = wave crests at the wake
 * edges, B = how fast the boat was going when it made that part of the wake.
 */

/** tan(19.47°): how fast the Kelvin envelope spreads sideways per unit of distance run. */
const KELVIN_SPREAD = 0.354;
/** Boat speed (m/s) at which the wake reaches full strength, about 9 kn. */
export const WAKE_FULL_SPEED = 4.5;

export interface WakeEmitterSpec {
  /** Position on the boat: metres forward of the CG and to starboard. */
  x: number;
  y: number;
  /** Half-width of the ribbon where it leaves the hull, m. */
  baseHalfWidth: number;
  /** Strength of the churned water along the centre of the ribbon. */
  core: number;
  /** Strength of the wave crests along its edges. */
  edge: number;
  /** Seconds for each to fade, at full speed. */
  coreLife: number;
  edgeLife: number;
}

interface Sample {
  x: number;
  z: number;
  perpX: number;
  perpZ: number;
  time: number;
  speed: number;
}

const MAX_SAMPLES = 700;
const MAX_AGE = 45;
const MIN_SPACING = 0.5;
const MAX_INTERVAL = 0.3;

const ribbonVertex = /* glsl */ `
  attribute vec2 aCentre;
  attribute vec2 aPerp;
  attribute float aSide;
  attribute float aEmit;
  attribute float aSpeed;
  uniform float uTime;
  uniform float uBaseHalfWidth;
  varying float vAcross;
  varying float vAge;
  varying float vSpeed;
  varying float vHalfWidth;

  void main() {
    float age = max(uTime - aEmit, 0.0);
    float halfWidth = uBaseHalfWidth + ${KELVIN_SPREAD.toFixed(3)} * aSpeed * age;
    vec2 p = aCentre + aPerp * aSide * halfWidth;
    vAcross = aSide;
    vAge = age;
    vSpeed = aSpeed;
    vHalfWidth = halfWidth;
    gl_Position = projectionMatrix * viewMatrix * vec4(p.x, 0.0, p.y, 1.0);
  }
`;

const ribbonFragment = /* glsl */ `
  uniform float uCore;
  uniform float uEdge;
  uniform float uCoreLife;
  uniform float uEdgeLife;
  varying float vAcross;
  varying float vAge;
  varying float vSpeed;
  varying float vHalfWidth;

  void main() {
    float s = clamp(vSpeed / ${WAKE_FULL_SPEED.toFixed(1)}, 0.0, 1.6);
    float onset = smoothstep(0.25, 1.2, vSpeed);
    float lifeScale = 0.4 + 0.6 * s;

    // Churned water: a band along the track that slowly spreads and fades.
    float fromCentre = abs(vAcross) * vHalfWidth;
    float coreWidth = 0.35 + 0.6 * s + 0.05 * vAge;
    float core = exp(-(fromCentre * fromCentre) / (coreWidth * coreWidth)) * exp(-vAge / (uCoreLife * lifeScale));

    // Diverging wave crests along the edges of the Kelvin wedge.
    float fromEdge = (1.0 - abs(vAcross)) * vHalfWidth;
    float edgeWidth = 0.2 + 0.25 * s + 0.03 * vAge;
    float edge = exp(-(fromEdge * fromEdge) / (edgeWidth * edgeWidth)) * exp(-vAge / (uEdgeLife * lifeScale));

    gl_FragColor = vec4(uCore * core * s * onset, uEdge * edge * s * onset, s * onset, 1.0);
  }
`;

class WakeRibbon {
  readonly mesh: THREE.Mesh;
  private readonly samples: Sample[] = [];
  private readonly centre = new Float32Array(MAX_SAMPLES * 2 * 2);
  private readonly perp = new Float32Array(MAX_SAMPLES * 2 * 2);
  private readonly side = new Float32Array(MAX_SAMPLES * 2);
  private readonly emit = new Float32Array(MAX_SAMPLES * 2);
  private readonly speed = new Float32Array(MAX_SAMPLES * 2);
  private readonly geometry = new THREE.BufferGeometry();
  private readonly material: THREE.ShaderMaterial;

  constructor(readonly spec: WakeEmitterSpec) {
    const g = this.geometry;
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(MAX_SAMPLES * 2 * 3), 3));
    g.setAttribute('aCentre', new THREE.BufferAttribute(this.centre, 2));
    g.setAttribute('aPerp', new THREE.BufferAttribute(this.perp, 2));
    g.setAttribute('aSide', new THREE.BufferAttribute(this.side, 1));
    g.setAttribute('aEmit', new THREE.BufferAttribute(this.emit, 1));
    g.setAttribute('aSpeed', new THREE.BufferAttribute(this.speed, 1));
    const indices: number[] = [];
    for (let i = 0; i < MAX_SAMPLES - 1; i++) {
      const a = i * 2;
      indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
    g.setIndex(indices);
    g.setDrawRange(0, 0);

    this.material = new THREE.ShaderMaterial({
      vertexShader: ribbonVertex,
      fragmentShader: ribbonFragment,
      uniforms: {
        uTime: { value: 0 },
        uBaseHalfWidth: { value: spec.baseHalfWidth },
        uCore: { value: spec.core },
        uEdge: { value: spec.edge },
        uCoreLife: { value: spec.coreLife },
        uEdgeLife: { value: spec.edgeLife },
      },
      // Overlapping wakes take the stronger value rather than adding up.
      blending: THREE.CustomBlending,
      blendEquation: THREE.MaxEquation,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneFactor,
      depthTest: false,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.mesh = new THREE.Mesh(g, this.material);
    this.mesh.frustumCulled = false;
  }

  add(sample: Sample): void {
    const last = this.samples[this.samples.length - 1];
    if (last) {
      const moved = Math.hypot(sample.x - last.x, sample.z - last.z);
      if (moved < MIN_SPACING && sample.time - last.time < MAX_INTERVAL) return;
    }
    this.samples.push(sample);
    while (this.samples.length > MAX_SAMPLES || (this.samples[0] && sample.time - this.samples[0].time > MAX_AGE)) {
      this.samples.shift();
    }
    this.upload();
  }

  setTime(time: number): void {
    this.material.uniforms.uTime!.value = time;
  }

  clear(): void {
    this.samples.length = 0;
    this.geometry.setDrawRange(0, 0);
  }

  private upload(): void {
    this.samples.forEach((s, i) => {
      for (let k = 0; k < 2; k++) {
        const v = i * 2 + k;
        this.centre[v * 2] = s.x;
        this.centre[v * 2 + 1] = s.z;
        this.perp[v * 2] = s.perpX;
        this.perp[v * 2 + 1] = s.perpZ;
        this.side[v] = k === 0 ? -1 : 1;
        this.emit[v] = s.time;
        this.speed[v] = s.speed;
      }
    });
    for (const name of ['aCentre', 'aPerp', 'aSide', 'aEmit', 'aSpeed']) {
      this.geometry.attributes[name]!.needsUpdate = true;
    }
    this.geometry.setDrawRange(0, Math.max(0, (this.samples.length - 1) * 6));
  }
}

export class WakeField {
  /** World x–z of the centre of the wake map, and its width in metres. */
  readonly centre = new THREE.Vector2();
  readonly size: number;
  private readonly target: THREE.WebGLRenderTarget;
  private readonly scene = new THREE.Scene();
  private readonly camera: THREE.OrthographicCamera;
  private readonly ribbons: WakeRibbon[];
  private readonly texel: number;

  constructor(emitters: WakeEmitterSpec[], size = 320, resolution = 2048) {
    this.size = size;
    this.texel = size / resolution;
    this.target = new THREE.WebGLRenderTarget(resolution, resolution, {
      type: THREE.HalfFloatType,
      depthBuffer: false,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
    });
    // Looking straight down with north (−z) at the top of the map.
    this.camera = new THREE.OrthographicCamera(-size / 2, size / 2, size / 2, -size / 2, 1, 200);
    this.camera.up.set(0, 0, -1);
    this.ribbons = emitters.map((spec) => new WakeRibbon(spec));
    for (const ribbon of this.ribbons) this.scene.add(ribbon.mesh);
  }

  get texture(): THREE.Texture {
    return this.target.texture;
  }

  /**
   * Record where each emitter is now.
   * @param east, north boat position; heading radians clockwise from north; speed m/s
   */
  emit(east: number, north: number, heading: number, speed: number, time: number): void {
    const sinH = Math.sin(heading);
    const cosH = Math.cos(heading);
    for (const ribbon of this.ribbons) {
      const { x, y } = ribbon.spec;
      const e = east + x * sinH + y * cosH;
      const n = north + x * cosH - y * sinH;
      // Scene axes: x = east, z = south. The ribbon's sideways direction is the boat's starboard.
      ribbon.add({ x: e, z: -n, perpX: cosH, perpZ: sinH, time, speed });
    }
  }

  /** Draw the wake map around the given point. */
  render(renderer: THREE.WebGLRenderer, time: number, x: number, z: number): void {
    this.centre.set(Math.round(x / this.texel) * this.texel, Math.round(z / this.texel) * this.texel);
    this.camera.position.set(this.centre.x, 100, this.centre.y);
    this.camera.lookAt(this.centre.x, 0, this.centre.y);
    for (const ribbon of this.ribbons) ribbon.setTime(time);

    const previousTarget = renderer.getRenderTarget();
    const previousClear = renderer.getClearColor(new THREE.Color());
    const previousAlpha = renderer.getClearAlpha();
    renderer.setRenderTarget(this.target);
    renderer.setClearColor(0x000000, 0);
    renderer.clear();
    renderer.render(this.scene, this.camera);
    renderer.setRenderTarget(previousTarget);
    renderer.setClearColor(previousClear, previousAlpha);
  }

  clear(): void {
    for (const ribbon of this.ribbons) ribbon.clear();
  }
}

/** Stern wake and bow wave for each hull of a catamaran. */
export function catamaranWakeEmitters(hullSpacing: number, bowX: number, sternX: number): WakeEmitterSpec[] {
  const emitters: WakeEmitterSpec[] = [];
  for (const side of [-1, 1]) {
    const y = (side * hullSpacing) / 2;
    emitters.push({ x: sternX, y, baseHalfWidth: 0.45, core: 1, edge: 0.45, coreLife: 7, edgeLife: 10 });
    emitters.push({ x: bowX, y, baseHalfWidth: 0.3, core: 0, edge: 1, coreLife: 1, edgeLife: 7 });
  }
  return emitters;
}
