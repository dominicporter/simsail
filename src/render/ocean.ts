import * as THREE from 'three';
import { PREPARED_WAVES } from './waves';

const vertexShader = /* glsl */ `
  #define WAVE_COUNT ${PREPARED_WAVES.length}
  uniform float uTime;
  uniform float uAmp[WAVE_COUNT];
  uniform float uK[WAVE_COUNT];
  uniform float uOmega[WAVE_COUNT];
  uniform float uPhase[WAVE_COUNT];
  uniform vec2 uDir[WAVE_COUNT];
  uniform float uCell;
  uniform float uEvenRadius;
  varying vec3 vWorld;

  void main() {
    vec4 world = modelMatrix * vec4(position, 1.0);
    // Only move the surface for waves the grid can represent (several cells
    // per wavelength), and only where the grid is still even; beyond that it
    // coarsens towards the horizon. The fragment shader shades every wave.
    float height = 0.0;
    float nearby = 1.0 - smoothstep(0.6 * uEvenRadius, 0.95 * uEvenRadius, length(world.xz - cameraPosition.xz));
    for (int i = 0; i < WAVE_COUNT; i++) {
      float wavelength = 6.2831853 / uK[i];
      float resolvable = smoothstep(2.5 * uCell, 4.0 * uCell, wavelength);
      float theta = uK[i] * dot(uDir[i], world.xz) - uOmega[i] * uTime + uPhase[i];
      height += uAmp[i] * resolvable * sin(theta);
    }
    world.y += height * nearby;
    vWorld = world.xyz;
    gl_Position = projectionMatrix * viewMatrix * world;
  }
`;

const fragmentShader = /* glsl */ `
  #define WAVE_COUNT ${PREPARED_WAVES.length}
  uniform float uTime;
  uniform float uAmp[WAVE_COUNT];
  uniform float uK[WAVE_COUNT];
  uniform float uOmega[WAVE_COUNT];
  uniform float uPhase[WAVE_COUNT];
  uniform vec2 uDir[WAVE_COUNT];
  uniform vec3 uSunDirection;
  uniform vec3 uSunColour;
  uniform float uLight;
  uniform vec3 uDeepColour;
  uniform vec3 uSkyColour;
  uniform vec3 uFogColour;
  uniform float uFogDensity;
  uniform sampler2D uWakeMap;
  uniform vec2 uWakeCentre;
  uniform float uWakeSize;
  uniform sampler2D uSlickMap;
  uniform vec2 uSlickCentre;
  uniform float uSlickSize;
  varying vec3 vWorld;

  float hash(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }

  float valueNoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
  }

  float fbm(vec2 p) {
    float sum = 0.0;
    float amplitude = 0.5;
    for (int i = 0; i < 4; i++) {
      sum += amplitude * valueNoise(p);
      p = mat2(1.6, 1.2, -1.2, 1.6) * p;
      amplitude *= 0.5;
    }
    return sum;
  }

  void main() {
    // Wave normal per pixel. Each wave fades once a pixel covers more than a
    // quarter of its wavelength, so distant water doesn't alias into moiré.
    vec2 footprint2 = fwidth(vWorld.xz);
    float footprint = max(footprint2.x, footprint2.y);
    vec2 slope = vec2(0.0);
    for (int i = 0; i < WAVE_COUNT; i++) {
      float wavelength = 6.2831853 / uK[i];
      float visible = 1.0 - smoothstep(0.12 * wavelength, 0.3 * wavelength, footprint);
      float theta = uK[i] * dot(uDir[i], vWorld.xz) - uOmega[i] * uTime + uPhase[i];
      slope += visible * uAmp[i] * uK[i] * cos(theta) * uDir[i];
    }
    vec3 n = normalize(vec3(-slope.x, 1.0, -slope.y));

    // Small ripples everywhere, so the sun reflects as glitter rather than smooth streaks.
    vec2 rippleUv = vWorld.xz * 1.7 + vec2(uTime * 0.6, uTime * 0.45);
    float r0 = valueNoise(rippleUv);
    vec2 microGrad = vec2(valueNoise(rippleUv + vec2(0.2, 0.0)) - r0, valueNoise(rippleUv + vec2(0.0, 0.2)) - r0);
    float distanceFade = 1.0 - smoothstep(30.0, 250.0, length(cameraPosition - vWorld));

    // Slick: the smoothed band of water left along the boat's track, which lasts for minutes.
    vec2 slickUv = vec2((vWorld.x - uSlickCentre.x) / uSlickSize + 0.5, (uSlickCentre.y - vWorld.z) / uSlickSize + 0.5);
    float slick = 0.0;
    if (all(greaterThan(slickUv, vec2(0.0))) && all(lessThan(slickUv, vec2(1.0)))) {
      slick = clamp(texture2D(uSlickMap, slickUv).r, 0.0, 1.0);
    }
    n = normalize(n + vec3(microGrad.x, 0.0, microGrad.y) * 0.9 * distanceFade * (1.0 - 0.85 * slick));

    // Wake: churned water behind the hulls (r), crests at the edges of the wake (g), and boat speed (b).
    vec2 wakeUv = vec2((vWorld.x - uWakeCentre.x) / uWakeSize + 0.5, (uWakeCentre.y - vWorld.z) / uWakeSize + 0.5);
    vec3 wake = vec3(0.0);
    if (all(greaterThan(wakeUv, vec2(0.0))) && all(lessThan(wakeUv, vec2(1.0)))) {
      wake = texture2D(uWakeMap, wakeUv).rgb;
    }
    float churn = wake.r;
    float crest = wake.g;
    float pace = wake.b;
    float foam = 0.0;
    if (churn + crest > 0.002) {
      // Foam is broken up by noise in world space; faster boats churn finer, livelier foam.
      vec2 p = vWorld.xz;
      float coarse = fbm(p * 0.9 + vec2(uTime * 0.12, -uTime * 0.09));
      float fine = fbm(p * (2.5 + 2.0 * pace) - vec2(uTime, uTime * 0.7) * (0.2 + 0.5 * pace));
      float grain = mix(coarse, fine, clamp(0.3 + 0.5 * pace, 0.0, 1.0));
      float coreFoam = smoothstep(0.62 - 0.36 * churn, 0.8 - 0.3 * churn, grain) * clamp(churn * 1.8, 0.0, 1.0);
      // Crests at the wake edges are mostly ripples with only a little broken white water.
      float ripple = fbm(p * 3.5 + vec2(uTime * 0.4, uTime * 0.3));
      float crestFoam = smoothstep(0.72 - 0.25 * crest, 0.82 - 0.2 * crest, ripple) * clamp(crest * 1.2, 0.0, 0.7);
      foam = clamp(coreFoam + crestFoam, 0.0, 1.0);

      // Disturbed surface: tilt the normal by the noise gradient.
      float e = 0.15;
      vec2 grad = vec2(fbm(p * 2.0 + vec2(e, 0.0) + uTime * 0.3) - fbm(p * 2.0 - vec2(e, 0.0) + uTime * 0.3),
                       fbm(p * 2.0 + vec2(0.0, e) + uTime * 0.3) - fbm(p * 2.0 - vec2(0.0, e) + uTime * 0.3));
      float roughness = churn * (0.6 + 0.8 * pace) + crest * 0.8;
      n = normalize(n + vec3(grad.x, 0.0, grad.y) * roughness * 3.0);
    }

    vec3 view = normalize(cameraPosition - vWorld);
    float fresnel = 0.02 + 0.98 * pow(1.0 - max(dot(n, view), 0.0), 5.0);
    vec3 colour = mix(uDeepColour, uSkyColour, fresnel);

    vec3 reflected = reflect(-view, n);
    float sparkle = pow(max(dot(reflected, uSunDirection), 0.0), 600.0);
    colour += sparkle * uSunColour;

    // The slick reflects the sky more evenly, so it reads as a paler band.
    colour = mix(colour, vec3(0.32, 0.52, 0.62) * uLight, slick * 0.28);

    // Aerated water under the foam is paler and greener; then the foam itself.
    colour = mix(colour, vec3(0.28, 0.55, 0.6) * uLight, clamp(churn * 0.6, 0.0, 0.45));
    float lit = 0.75 + 0.25 * max(dot(n, uSunDirection), 0.0);
    colour = mix(colour, vec3(0.93, 0.96, 0.98) * lit * uLight, foam * 0.92);

    float distance = length(cameraPosition - vWorld);
    float fog = 1.0 - exp(-pow(uFogDensity * distance, 2.0));
    gl_FragColor = vec4(mix(colour, uFogColour, fog), 1.0);

    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

/**
 * Keep the grid even out to `inner` metres from the centre, then spread the
 * outer rings so the edge reaches the horizon. The spacing grows smoothly
 * (r + c·(r − inner)³), so there is no visible seam.
 */
function stretchToHorizon(geometry: THREE.BufferGeometry, inner: number, edge: number, horizon: number): void {
  const c = (horizon - edge) / (edge - inner) ** 3;
  const position = geometry.attributes.position!;
  for (let k = 0; k < position.count; k++) {
    const x = position.getX(k);
    const z = position.getZ(k);
    const r = Math.max(Math.abs(x), Math.abs(z));
    if (r <= inner) continue;
    const scale = (r + c * (r - inner) ** 3) / r;
    position.setXYZ(k, x * scale, 0, z * scale);
  }
}

/** A 1×1 black texture: no wake. */
function noWake(): THREE.Texture {
  const texture = new THREE.DataTexture(new Uint8Array(4), 1, 1);
  texture.needsUpdate = true;
  return texture;
}

/**
 * A large tessellated sea surface that follows the camera. The waves are
 * computed from world coordinates, so moving the mesh doesn't move the waves.
 */
export class Ocean {
  readonly mesh: THREE.Mesh;
  private readonly material: THREE.ShaderMaterial;
  private readonly cellSize: number;

  constructor(sunDirection: THREE.Vector3, fogColour: THREE.Color, fogDensity: number, size = 3000, segments = 384, horizon = 40000) {
    const geometry = new THREE.PlaneGeometry(size, size, segments, segments);
    geometry.rotateX(-Math.PI / 2);
    this.cellSize = size / segments;
    stretchToHorizon(geometry, size / 3, size / 2, horizon);

    this.material = new THREE.ShaderMaterial({
      vertexShader,
      fragmentShader,
      uniforms: {
        uTime: { value: 0 },
        uAmp: { value: PREPARED_WAVES.map((w) => w.amplitude) },
        uK: { value: PREPARED_WAVES.map((w) => w.k) },
        uOmega: { value: PREPARED_WAVES.map((w) => w.omega) },
        uPhase: { value: PREPARED_WAVES.map((w) => w.phase) },
        uDir: { value: PREPARED_WAVES.map((w) => new THREE.Vector2(w.dx, w.dz)) },
        uSunDirection: { value: sunDirection.clone().normalize() },
        uSunColour: { value: new THREE.Color(0.9, 0.855, 0.765) },
        uLight: { value: 1 },
        uCell: { value: size / segments },
        uEvenRadius: { value: size / 3 },
        uDeepColour: { value: new THREE.Color(0x0b3a52) },
        uSkyColour: { value: new THREE.Color(0x9ec4dc) },
        uFogColour: { value: fogColour },
        uFogDensity: { value: fogDensity },
        uWakeMap: { value: noWake() },
        uWakeCentre: { value: new THREE.Vector2() },
        uWakeSize: { value: 1 },
        uSlickMap: { value: noWake() },
        uSlickCentre: { value: new THREE.Vector2() },
        uSlickSize: { value: 1 },
      },
    });

    this.mesh = new THREE.Mesh(geometry, this.material);
    this.mesh.frustumCulled = false;
  }

  /** Use a wake map (see WakeField) to add foam and disturbed water. */
  setWake(map: THREE.Texture, centre: THREE.Vector2, size: number): void {
    const u = this.material.uniforms;
    u.uWakeMap!.value = map;
    u.uWakeCentre!.value = centre;
    u.uWakeSize!.value = size;
  }

  /** Light from the sun or moon: its direction and glitter colour, the water's colours, and how bright foam looks. */
  setLighting(look: { direction: THREE.Vector3; glitter: THREE.Color; deep: THREE.Color; reflection: THREE.Color; level: number }): void {
    const u = this.material.uniforms;
    u.uSunDirection!.value.copy(look.direction).normalize();
    u.uSunColour!.value.copy(look.glitter);
    u.uDeepColour!.value.copy(look.deep);
    u.uSkyColour!.value.copy(look.reflection);
    u.uLight!.value = look.level;
  }

  /** Use a slick map (a WakeField drawn with the slick shader) to mark the boat's track. */
  setSlick(map: THREE.Texture, centre: THREE.Vector2, size: number): void {
    const u = this.material.uniforms;
    u.uSlickMap!.value = map;
    u.uSlickCentre!.value = centre;
    u.uSlickSize!.value = size;
  }

  update(time: number, centre: THREE.Vector3): void {
    this.material.uniforms.uTime!.value = time;
    // Snap to the grid so vertices don't swim as the mesh follows the camera.
    this.mesh.position.set(
      Math.round(centre.x / this.cellSize) * this.cellSize,
      0,
      Math.round(centre.z / this.cellSize) * this.cellSize,
    );
  }
}
