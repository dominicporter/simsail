import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { Sky } from 'three/examples/jsm/objects/Sky.js';
import { Ocean } from './ocean';

interface Look {
  fog: number;
  sky: number;
  ground: number;
  ambient: number;
  light: number;
  lightIntensity: number;
  glitter: number;
  deep: number;
  reflection: number;
  /** How much the foam and wake catch the light, 0–1. */
  level: number;
  background?: number;
}

const DAY: Look = {
  fog: 0xb8cfdd,
  sky: 0xcfe6ff,
  ground: 0x2a4a5a,
  ambient: 1.6,
  light: 0xfff2dd,
  lightIntensity: 3.2,
  glitter: 0xe6dac3,
  deep: 0x0b3a52,
  reflection: 0x9ec4dc,
  level: 1,
};

const NIGHT: Look = {
  fog: 0x0b1424,
  sky: 0x4a5f88,
  ground: 0x05080d,
  ambient: 0.35,
  light: 0xbfd0ff,
  lightIntensity: 0.45,
  glitter: 0x8c96ad,
  deep: 0x01060c,
  reflection: 0x1a2840,
  level: 0.18,
  background: 0x050a16,
};

/** A moon 25° up in the south-east. */
const MOON_DIRECTION = new THREE.Vector3().setFromSphericalCoords(1, THREE.MathUtils.degToRad(65), THREE.MathUtils.degToRad(140));

/** A few thousand stars above the horizon, as fixed-size points on a far sphere. */
function makeStars(): THREE.Points {
  const count = 3000;
  const positions = new Float32Array(count * 3);
  const radius = 45000;
  let seed = 1;
  const random = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
  for (let k = 0; k < count; k++) {
    // Uniform over the upper hemisphere, just above the horizon upwards.
    const y = 0.02 + 0.98 * random();
    const angle = 2 * Math.PI * random();
    const r = Math.sqrt(1 - y * y);
    positions.set([radius * r * Math.cos(angle), radius * y, radius * r * Math.sin(angle)], k * 3);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  const stars = new THREE.Points(geometry, new THREE.PointsMaterial({ color: 0xdfe8ff, size: 1.6, sizeAttenuation: false, fog: false }));
  stars.frustumCulled = false;
  return stars;
}

/** Haze: exp(−(density·distance)²) of the view gets through, about 30 km visibility. */
const FOG_DENSITY = 0.00006;

/** Renderer, camera, sky, lights and sea. */
export class SceneView {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera: THREE.PerspectiveCamera;
  readonly controls: OrbitControls;
  private readonly ocean: Ocean;
  private readonly sky: Sky;
  private readonly sun: THREE.DirectionalLight;
  private readonly ambient: THREE.HemisphereLight;
  private readonly stars: THREE.Points;
  private readonly fogColour: THREE.Color;
  private readonly sunDirection: THREE.Vector3;
  /** Direction to the sun by day, the moon by night. */
  private readonly lightDirection = new THREE.Vector3();
  private readonly lastTarget = new THREE.Vector3();

  constructor(container: HTMLElement) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true });
    // Phones and tablets have very dense screens; 1.5× keeps them smooth.
    const coarse = window.matchMedia('(pointer: coarse)').matches;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, coarse ? 1.5 : 2));
    this.renderer.setSize(container.clientWidth, container.clientHeight);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.55;
    this.renderer.shadowMap.enabled = true;
    container.appendChild(this.renderer.domElement);

    this.camera = new THREE.PerspectiveCamera(55, container.clientWidth / container.clientHeight, 1, 60000);
    this.camera.position.set(-28, 12, 22);
    // Optional starting viewpoint for inspecting the model, e.g. ?camera=-20,1.5,0
    const requested = new URLSearchParams(window.location.search).get('camera')?.split(',').map(Number);
    if (requested?.length === 3 && requested.every(Number.isFinite)) this.camera.position.set(...(requested as [number, number, number]));

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.maxPolarAngle = Math.PI / 2 - 0.03;
    this.controls.minDistance = 8;
    this.controls.maxDistance = 400;
    this.controls.target.set(0, 3, 0);

    const sunDirection = new THREE.Vector3().setFromSphericalCoords(1, THREE.MathUtils.degToRad(62), THREE.MathUtils.degToRad(200));
    this.sunDirection = sunDirection.clone();
    this.lightDirection.copy(sunDirection);
    const fogColour = new THREE.Color(DAY.fog);
    this.fogColour = fogColour;

    this.sky = new Sky();
    // Inside the far plane but beyond the most distant land, so it never hides it.
    this.sky.scale.setScalar(50000);
    const skyUniforms = this.sky.material.uniforms;
    skyUniforms.rayleigh!.value = 1.4;
    skyUniforms.mieCoefficient!.value = 0.008;
    skyUniforms.mieDirectionalG!.value = 0.8;
    skyUniforms.sunPosition!.value.copy(sunDirection);
    this.scene.add(this.sky);

    this.scene.fog = new THREE.FogExp2(fogColour, FOG_DENSITY);
    this.ocean = new Ocean(sunDirection, fogColour, FOG_DENSITY);
    this.scene.add(this.ocean.mesh);

    this.ambient = new THREE.HemisphereLight(DAY.sky, DAY.ground, DAY.ambient);
    this.scene.add(this.ambient);
    this.stars = makeStars();
    this.stars.visible = false;
    this.scene.add(this.stars);
    this.sun = new THREE.DirectionalLight(0xfff2dd, 3.2);
    this.sun.position.copy(sunDirection).multiplyScalar(60);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = 0.03;
    const shadowExtent = 20;
    Object.assign(this.sun.shadow.camera, {
      left: -shadowExtent,
      right: shadowExtent,
      top: shadowExtent,
      bottom: -shadowExtent,
      near: 1,
      far: 150,
    });
    this.scene.add(this.sun, this.sun.target);

    window.addEventListener('resize', () => {
      this.camera.aspect = container.clientWidth / container.clientHeight;
      this.camera.updateProjectionMatrix();
      this.renderer.setSize(container.clientWidth, container.clientHeight);
    });
  }

  /** Keep the camera following the boat while the user orbits around it. */
  follow(target: THREE.Vector3): void {
    const delta = target.clone().sub(this.lastTarget);
    this.camera.position.add(delta);
    this.controls.target.add(delta);
    this.lastTarget.copy(target);

    this.sun.target.position.copy(target);
    this.sun.position.copy(target).addScaledVector(this.lightDirection, 60);
  }

  /** Day, or a clear moonlit night. */
  setNight(night: boolean): void {
    const look = night ? NIGHT : DAY;
    this.sky.visible = !night;
    this.stars.visible = night;
    this.scene.background = night ? new THREE.Color(NIGHT.background) : null;
    this.lightDirection.copy(night ? MOON_DIRECTION : this.sunDirection);
    this.fogColour.set(look.fog);
    (this.scene.fog as THREE.FogExp2).color.set(look.fog);
    this.ambient.color.set(look.sky);
    this.ambient.groundColor.set(look.ground);
    this.ambient.intensity = look.ambient;
    this.sun.color.set(look.light);
    this.sun.intensity = look.lightIntensity;
    this.ocean.setLighting({
      direction: this.lightDirection,
      glitter: new THREE.Color(look.glitter),
      deep: new THREE.Color(look.deep),
      reflection: new THREE.Color(look.reflection),
      level: look.level,
    });
  }

  /** Point the stars at the camera so they always sit on the far sky. */
  private placeStars(): void {
    this.stars.position.copy(this.camera.position);
  }

  setWake(map: THREE.Texture, centre: THREE.Vector2, size: number): void {
    this.ocean.setWake(map, centre, size);
  }

  setSlick(map: THREE.Texture, centre: THREE.Vector2, size: number): void {
    this.ocean.setSlick(map, centre, size);
  }

  render(time: number): void {
    this.controls.update();
    this.ocean.update(time, this.camera.position);
    this.sky.position.copy(this.camera.position);
    this.placeStars();
    this.renderer.render(this.scene, this.camera);
  }
}
