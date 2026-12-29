import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { Sky } from 'three/examples/jsm/objects/Sky.js';
import { Ocean } from './ocean';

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
  private readonly lastTarget = new THREE.Vector3();

  constructor(container: HTMLElement) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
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
    const fogColour = new THREE.Color(0xb8cfdd);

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

    this.scene.add(new THREE.HemisphereLight(0xcfe6ff, 0x2a4a5a, 1.6));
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
    this.sun.position.copy(target).add(this.sky.material.uniforms.sunPosition!.value.clone().multiplyScalar(60));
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
    this.renderer.render(this.scene, this.camera);
  }
}
