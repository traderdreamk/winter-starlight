import * as THREE from 'three';
import { THEMES, type ThemeId, type ThemePalette } from '../config/themes';
import type { HangingCardItem } from '../config/giftContent';
import type { UserWish } from '../utils/storage';

export interface OrnamentPickEvent {
  kind: 'author-card' | 'user-wish' | 'tree-star';
  id: string;
}

interface OrnamentNode {
  kind: 'author-card' | 'user-wish';
  id: string;
  group: THREE.Group;
  cardMesh: THREE.Mesh;
  haloSprite: THREE.Sprite;
  hitMesh: THREE.Mesh;
  basePos: THREE.Vector3;
  swayPhase: number;
  isRead: boolean;
}

interface BurstParticle {
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  life: number;
  maxLife: number;
  size: number;
  color: THREE.Color;
}

interface ShootingStarState {
  active: boolean;
  progress: number;
  duration: number;
  nextSpawn: number;
  start: THREE.Vector3;
  end: THREE.Vector3;
}

const TREE_BASE_Y = 0.78;
const TREE_HEIGHT = 5.45;
const TREE_TOP_Y = TREE_BASE_Y + TREE_HEIGHT; // 6.23
const TREE_BASE_RADIUS = 2.45;
const BURST_POOL_SIZE = 320;

// ============================================================================
// Custom GLSL Shaders (Zero low-poly primitives, pure luxury light-art)
// ============================================================================

const SKY_DOME_VERTEX = /* glsl */ `
  varying vec3 vWorldDir;
  void main() {
    vWorldDir = normalize(position);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const SKY_DOME_FRAGMENT = /* glsl */ `
  uniform vec3 uZenithColor;
  uniform vec3 uHorizonColor;
  uniform vec3 uNebulaColor;
  uniform float uTime;

  varying vec3 vWorldDir;

  float hash(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
  }

  float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    float a = hash(i);
    float b = hash(i + vec2(1.0, 0.0));
    float c = hash(i + vec2(0.0, 1.0));
    float d = hash(i + vec2(1.0, 1.0));
    return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
  }

  float fbm(vec2 p) {
    float v = 0.0;
    float amp = 0.5;
    for (int i = 0; i < 3; i++) {
      v += amp * noise(p);
      p = p * 2.05 + vec2(1.7, 9.2);
      amp *= 0.5;
    }
    return v;
  }

  void main() {
    vec3 dir = normalize(vWorldDir);
    float h = clamp(dir.y * 0.5 + 0.5, 0.0, 1.0);

    // Rich midnight atmospheric gradient (no flat black)
    vec3 col = mix(uHorizonColor, uZenithColor, pow(clamp(dir.y + 0.15, 0.0, 1.0), 0.72));

    // Subtle diagonal Milky Way / winter stardust veil in the upper night sky
    if (dir.y > -0.05) {
      vec2 skyUv = vec2(atan(dir.z, dir.x), dir.y * 3.0);
      float band = exp(-pow((dir.y - 0.28 - 0.18 * sin(skyUv.x * 1.15 + 0.6)) * 3.2, 2.0));
      float wisps = fbm(skyUv * 2.2 + vec2(uTime * 0.008, 0.0));
      float nebula = band * wisps * smoothstep(-0.05, 0.2, dir.y);
      col += uNebulaColor * nebula * 0.26;
    }

    // Soft warm horizon mist band
    float mist = exp(-pow((dir.y + 0.04) * 6.5, 2.0));
    col += uNebulaColor * mist * 0.12;

    gl_FragColor = vec4(col, 1.0);
  }
`;

const STARLIGHT_VERTEX_SHADER = /* glsl */ `
  attribute float aSize;
  attribute float aPhase;
  attribute float aAlpha;
  attribute vec3 aColor;

  uniform float uTime;
  uniform float uPixelRatio;
  uniform float uViewportHeight;
  uniform float uSizeScale;
  uniform float uSwayAmp;

  varying vec3 vColor;
  varying float vAlpha;

  void main() {
    vColor = aColor;
    float twinkle = 0.72 + 0.28 * sin(uTime * 2.2 + aPhase);
    vAlpha = aAlpha * twinkle;

    vec3 pos = position;
    if (uSwayAmp > 0.0) {
      float sway = sin(uTime * 0.65 + aPhase * 0.5 + pos.y * 0.55) * uSwayAmp;
      pos.x += sway;
    }

    vec4 mvPosition = modelViewMatrix * vec4(pos, 1.0);
    float dist = max(1.5, -mvPosition.z);
    float heightFactor = max(620.0, uViewportHeight) * 0.0012;
    gl_PointSize = clamp((aSize * heightFactor * uPixelRatio * uSizeScale) / dist, 1.8, 32.0);
    gl_Position = projectionMatrix * mvPosition;
  }
`;

/** Crisp fine needle / champagne dust bokeh (no cotton-ball blur) */
const FINE_SPARK_FRAGMENT = /* glsl */ `
  varying vec3 vColor;
  varying float vAlpha;

  void main() {
    vec2 uv = gl_PointCoord - vec2(0.5);
    float d = length(uv);
    if (d > 0.5) discard;

    float pinpoint = smoothstep(0.26, 0.02, d);
    float glow = pow(smoothstep(0.5, 0.04, d), 2.5) * 0.45;
    vec3 col = mix(vColor, vec3(1.0, 0.98, 0.92), pinpoint * 0.55);
    float alpha = (pinpoint * 0.9 + glow) * vAlpha;

    gl_FragColor = vec4(col, min(1.0, alpha));
  }
`;

/** Photographic 4-point optical diffraction star-flare for hero fairy lights & sky stars */
const STAR_FLARE_FRAGMENT = /* glsl */ `
  varying vec3 vColor;
  varying float vAlpha;

  void main() {
    vec2 uv = gl_PointCoord - vec2(0.5);
    float d = length(uv);
    if (d > 0.5) discard;

    float core = smoothstep(0.18, 0.0, d);
    float halo = pow(smoothstep(0.48, 0.04, d), 3.0) * 0.45;
    // Delicate 4-point optical lens cross flare
    float rayH = exp(-abs(uv.y) * 26.0) * exp(-abs(uv.x) * 6.5);
    float rayV = exp(-abs(uv.x) * 26.0) * exp(-abs(uv.y) * 6.5);
    float flare = (rayH + rayV) * 0.72;

    vec3 col = mix(vColor, vec3(1.0, 0.99, 0.95), clamp(core + flare * 0.5, 0.0, 1.0));
    float alpha = clamp(core + halo + flare, 0.0, 1.0) * vAlpha;

    gl_FragColor = vec4(col, alpha);
  }
`;

const SNOW_VERTEX_SHADER = /* glsl */ `
  attribute float aSize;
  attribute float aPhase;
  attribute float aSpeed;

  uniform float uTime;
  uniform float uPixelRatio;
  uniform float uViewportHeight;
  uniform float uHeight;
  uniform vec3 uColor;

  varying vec3 vColor;
  varying float vAlpha;

  void main() {
    vColor = uColor;
    vec3 pos = position;

    float ySpan = uHeight;
    float y = mod(pos.y - uTime * aSpeed + ySpan * 0.5, ySpan) - 0.5;
    pos.y = y;
    pos.x += sin(uTime * 0.55 + aPhase) * 0.28;
    pos.z += cos(uTime * 0.48 + aPhase * 1.3) * 0.22;

    float edgeFade = smoothstep(-0.5, 0.8, y) * smoothstep(ySpan - 0.5, ySpan - 2.2, y);
    vAlpha = (0.32 + 0.30 * sin(uTime * 1.1 + aPhase)) * edgeFade;

    vec4 mvPosition = modelViewMatrix * vec4(pos, 1.0);
    float dist = max(2.0, -mvPosition.z);
    float heightFactor = max(620.0, uViewportHeight) * 0.0011;
    gl_PointSize = clamp((aSize * heightFactor * uPixelRatio) / dist, 1.6, 14.0);
    gl_Position = projectionMatrix * mvPosition;
  }
`;

function createSoftGlowTexture(): THREE.CanvasTexture {
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const grad = ctx.createRadialGradient(
      size / 2,
      size / 2,
      0,
      size / 2,
      size / 2,
      size / 2
    );
    grad.addColorStop(0, 'rgba(255, 250, 238, 0.96)');
    grad.addColorStop(0.24, 'rgba(246, 222, 172, 0.48)');
    grad.addColorStop(0.58, 'rgba(232, 194, 122, 0.12)');
    grad.addColorStop(1, 'rgba(232, 194, 122, 0.0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

function createFloorGlowTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const cx = size / 2;
    const grad = ctx.createRadialGradient(cx, cx, 2, cx, cx, cx);
    grad.addColorStop(0, 'rgba(245, 214, 154, 0.28)');
    grad.addColorStop(0.32, 'rgba(218, 178, 118, 0.12)');
    grad.addColorStop(0.68, 'rgba(140, 120, 96, 0.04)');
    grad.addColorStop(1, 'rgba(8, 10, 18, 0.0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);

    // Subtle concentric golden water-ripple rings on the dark mirror lake
    ctx.strokeStyle = 'rgba(238, 208, 152, 0.11)';
    ctx.lineWidth = 1;
    for (const r of [38, 64, 92]) {
      ctx.beginPath();
      ctx.arc(cx, cx, r, 0, Math.PI * 2);
      ctx.stroke();
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

function createMiniCardTexture(numberLabel: string): THREE.CanvasTexture {
  const w = 96;
  const h = 128;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#f7f1e5';
    ctx.fillRect(0, 0, w, h);

    ctx.strokeStyle = '#c49646';
    ctx.lineWidth = 3;
    ctx.strokeRect(6, 6, w - 12, h - 12);
    ctx.strokeStyle = 'rgba(196, 150, 70, 0.45)';
    ctx.lineWidth = 1;
    ctx.strokeRect(12, 12, w - 24, h - 24);

    ctx.fillStyle = '#b68637';
    ctx.font = '600 22px Georgia, serif';
    ctx.textAlign = 'center';
    ctx.fillText('✦', w / 2, 46);

    ctx.fillStyle = '#3e301d';
    ctx.font = '500 24px Georgia, serif';
    ctx.fillText(numberLabel, w / 2, 82);

    ctx.fillStyle = 'rgba(182, 134, 55, 0.55)';
    ctx.fillRect(w / 2 - 14, 96, 28, 1.5);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export class StarlightTreeScene {
  private container: HTMLElement;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private clock = new THREE.Clock();
  private rafId: number | null = null;
  private isDisposed = false;
  private isPaused = false;
  private isMobile: boolean;
  private currentDpr: number;
  private viewportHeight: number;

  private perfFrames = 0;
  private perfAccum = 0;
  private perfChecked = false;

  // Theme & shader materials
  private theme: ThemePalette = THEMES['champagne-gold'];
  private skyDomeMaterial!: THREE.ShaderMaterial;
  private skyStarsMaterial!: THREE.ShaderMaterial;
  private trunkMaterial!: THREE.ShaderMaterial;
  private boughParticlesMaterial!: THREE.ShaderMaterial;
  private ribbonMaterial!: THREE.ShaderMaterial;
  private heroFlaresMaterial!: THREE.ShaderMaterial;
  private reflectionMaterial!: THREE.ShaderMaterial;
  private snowMaterial!: THREE.ShaderMaterial;
  private burstMaterial!: THREE.ShaderMaterial;
  private starMaterial!: THREE.MeshBasicMaterial;
  private starHalo!: THREE.Sprite;
  private floorMesh!: THREE.Mesh;

  // Shooting star line
  private shootingStarLine!: THREE.Line;
  private shootingStarMat!: THREE.LineBasicMaterial;
  private shootingStarPos!: Float32Array;
  private shootingStar: ShootingStarState = {
    active: false,
    progress: 0,
    duration: 1.15,
    nextSpawn: 4.5,
    start: new THREE.Vector3(),
    end: new THREE.Vector3(),
  };

  // Geometry color attributes for live theme switching
  private boughColorAttr!: THREE.BufferAttribute;
  private boughTipFactor!: Float32Array;
  private ribbonColorAttr!: THREE.BufferAttribute;
  private heroFlareColorAttr!: THREE.BufferAttribute;
  private heroFlareKind!: Float32Array;
  private reflectionColorAttr!: THREE.BufferAttribute;

  // Scene groups
  private treeGroup = new THREE.Group();
  private ornamentGroup = new THREE.Group();
  private starGroup = new THREE.Group();
  private starHitMesh!: THREE.Mesh;
  private glowTexture: THREE.CanvasTexture;
  private floorTexture: THREE.CanvasTexture;

  // Hanging cards & user wishes
  private authorOrnaments: OrnamentNode[] = [];
  private wishOrnaments: OrnamentNode[] = [];
  private sharedHitGeo = new THREE.SphereGeometry(0.44, 8, 8);
  private sharedHitMat = new THREE.MeshBasicMaterial({ visible: false });
  private sharedCardGeo = new THREE.PlaneGeometry(0.25, 0.33);
  private sharedWishGeo = new THREE.OctahedronGeometry(0.13, 0);

  // Pooled burst particles
  private burstParticles: BurstParticle[] = [];
  private burstGeo!: THREE.BufferGeometry;
  private burstPositions!: Float32Array;
  private burstColors!: Float32Array;
  private burstSizes!: Float32Array;
  private burstAlphas!: Float32Array;
  private burstPhases!: Float32Array;

  // Camera orbit & choreography state
  private mode: 'intro' | 'tree' | 'focus' = 'intro';
  private yaw = 0.25;
  private targetYaw = 0.25;
  private pitch = 0.08;
  private targetPitch = 0.08;
  private distance = 11.4;
  private targetDistance = 11.4;
  private lookAtCurrent = new THREE.Vector3(0, 5.8, 0);
  private lookAtTarget = new THREE.Vector3(0, 5.8, 0);
  private autoRotateSpeed = 0.11;

  // Pointer & touch gesture state
  private activePointers = new Map<number, { x: number; y: number }>();
  private pointerDownPos = { x: 0, y: 0, time: 0 };
  private isDragging = false;
  private pinchStartDist = 0;
  private pinchStartCamDist = 11.4;
  private lastStarTapTime = 0;

  private readonly raycaster = new THREE.Raycaster();
  private readonly ndc = new THREE.Vector2();
  private readonly tempVec = new THREE.Vector3();

  private onPick: (event: OrnamentPickEvent) => void;

  constructor(
    container: HTMLElement,
    cards: HangingCardItem[],
    readCardIds: string[],
    wishes: UserWish[],
    onPick: (event: OrnamentPickEvent) => void
  ) {
    this.container = container;
    this.onPick = onPick;
    this.isMobile =
      window.innerWidth < 900 ||
      (navigator.maxTouchPoints > 0 && window.innerWidth < 1100);
    this.currentDpr = Math.min(
      window.devicePixelRatio || 1,
      this.isMobile ? 1.75 : 2.0
    );

    this.scene = new THREE.Scene();

    const width = container.clientWidth || window.innerWidth;
    const height = container.clientHeight || window.innerHeight;
    this.viewportHeight = height;
    this.camera = new THREE.PerspectiveCamera(42, width / height, 0.1, 120);

    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isMobile,
      alpha: false,
      powerPreference: 'high-performance',
      preserveDrawingBuffer: false,
    });
    this.renderer.setPixelRatio(this.currentDpr);
    this.renderer.setSize(width, height);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    this.renderer.domElement.style.touchAction = 'none';
    container.appendChild(this.renderer.domElement);

    this.glowTexture = createSoftGlowTexture();
    this.floorTexture = createFloorGlowTexture();

    // Rich starry winter night sky backdrop
    this.buildStarryNightSky();
    this.buildShootingStar();

    this.scene.add(this.treeGroup);
    this.treeGroup.add(this.ornamentGroup);

    // Fine-art starlight particle Christmas tree with sculpted trunk & sweeping boughs
    this.buildLuminousTrunk();
    this.buildSweepingBoughParticles();
    this.buildSpunGoldRibbon();
    this.buildHeroStarFlares();
    this.buildTreeTopStar();
    this.buildFloorAndReflection();
    this.buildSnowfall();
    this.buildBurstPool();

    this.setAuthorCards(cards, readCardIds);
    this.setUserWishes(wishes);
    this.updateCameraFramingForViewport();
    this.applyIntroCameraImmediate();

    this.bindEvents();
    this.animate();
  }

  private getIdealTreeDistance(): number {
    const aspect =
      (this.container.clientWidth || window.innerWidth) /
      Math.max(1, this.container.clientHeight || window.innerHeight);
    if (aspect < 0.65) return 13.8;
    if (aspect < 0.95) return 12.6;
    return 11.3;
  }

  private updateCameraFramingForViewport(): void {
    const ideal = this.getIdealTreeDistance();
    if (this.mode === 'tree') {
      this.targetDistance = ideal;
    } else if (this.mode === 'intro') {
      this.targetDistance = ideal + 1.2;
    }
  }

  private applyIntroCameraImmediate(): void {
    this.mode = 'intro';
    this.targetDistance = this.getIdealTreeDistance() + 1.2;
    this.distance = this.targetDistance;
    this.targetPitch = -0.14;
    this.pitch = -0.14;
    this.lookAtTarget.set(0, 5.8, 0);
    this.lookAtCurrent.set(0, 5.8, 0);
  }

  public enterTreeMode(): void {
    this.mode = 'tree';
    this.targetDistance = this.getIdealTreeDistance();
    this.targetPitch = 0.08;
    this.lookAtTarget.set(0, 3.18, 0);
  }

  public focusOrnament(kind: 'author-card' | 'user-wish', id: string): void {
    const list =
      kind === 'author-card' ? this.authorOrnaments : this.wishOrnaments;
    const node = list.find((n) => n.id === id);
    if (!node) return;

    this.mode = 'focus';
    const angle = Math.atan2(node.basePos.x, node.basePos.z);
    let delta = angle - this.targetYaw;
    while (delta > Math.PI) delta -= Math.PI * 2;
    while (delta < -Math.PI) delta += Math.PI * 2;

    this.targetYaw += delta;
    this.targetPitch = 0.08;
    this.targetDistance = Math.max(6.6, this.getIdealTreeDistance() * 0.64);
    this.lookAtTarget.set(0, Math.min(4.8, Math.max(1.6, node.basePos.y)), 0);
  }

  public clearFocus(): void {
    if (this.mode === 'focus') {
      this.enterTreeMode();
    }
  }

  public setTheme(themeId: ThemeId): void {
    this.theme = THEMES[themeId];

    // Update sky dome palette
    const zenith = new THREE.Color(this.theme.bgTop);
    const horizon = new THREE.Color(this.theme.bgBottom);
    const nebula = new THREE.Color(
      this.theme.treeGoldRgb[0] * 0.65,
      this.theme.treeGoldRgb[1] * 0.65,
      this.theme.treeGoldRgb[2] * 0.85
    );
    this.skyDomeMaterial.uniforms.uZenithColor.value.copy(zenith);
    this.skyDomeMaterial.uniforms.uHorizonColor.value.copy(horizon);
    this.skyDomeMaterial.uniforms.uNebulaColor.value.copy(nebula);

    this.refreshTreeColors();

    const rArr = this.ribbonColorAttr.array as Float32Array;
    for (let i = 0; i < rArr.length; i += 3) {
      rArr[i] = this.theme.ribbonRgb[0];
      rArr[i + 1] = this.theme.ribbonRgb[1];
      rArr[i + 2] = this.theme.ribbonRgb[2];
    }
    this.ribbonColorAttr.needsUpdate = true;

    const refArr = this.reflectionColorAttr.array as Float32Array;
    for (let i = 0; i < refArr.length; i += 3) {
      refArr[i] = this.theme.treeGoldRgb[0];
      refArr[i + 1] = this.theme.treeGoldRgb[1];
      refArr[i + 2] = this.theme.treeGoldRgb[2];
    }
    this.reflectionColorAttr.needsUpdate = true;

    this.snowMaterial.uniforms.uColor.value.setRGB(
      this.theme.snowRgb[0],
      this.theme.snowRgb[1],
      this.theme.snowRgb[2]
    );
    this.starMaterial.color.setRGB(
      this.theme.starRgb[0],
      this.theme.starRgb[1],
      this.theme.starRgb[2]
    );
    this.starHalo.material.color.setRGB(
      this.theme.starRgb[0],
      this.theme.starRgb[1],
      this.theme.starRgb[2]
    );

    this.authorOrnaments.forEach((node) => {
      node.haloSprite.material.color.setHex(
        node.isRead ? this.theme.readOrnamentHex : this.theme.unreadOrnamentHex
      );
    });
    this.wishOrnaments.forEach((node) => {
      (node.cardMesh.material as THREE.MeshBasicMaterial).color.setHex(
        this.theme.wishOrnamentHex
      );
      node.haloSprite.material.color.setHex(this.theme.wishOrnamentHex);
    });
  }

  public updateReadCards(readCardIds: string[]): void {
    const readSet = new Set(readCardIds);
    this.authorOrnaments.forEach((node) => {
      node.isRead = readSet.has(node.id);
      node.haloSprite.material.color.setHex(
        node.isRead ? this.theme.readOrnamentHex : this.theme.unreadOrnamentHex
      );
    });
  }

  public setAuthorCards(
    cards: HangingCardItem[],
    readCardIds: string[]
  ): void {
    this.authorOrnaments.forEach((node) => {
      this.ornamentGroup.remove(node.group);
      (node.cardMesh.material as THREE.MeshBasicMaterial).map?.dispose();
      (node.cardMesh.material as THREE.MeshBasicMaterial).dispose();
      node.haloSprite.material.dispose();
    });
    this.authorOrnaments = [];

    const readSet = new Set(readCardIds);
    const goldenAngle = 2.399963229728653;
    const count = cards.length;

    cards.forEach((card, index) => {
      const t = count <= 1 ? 0.5 : index / (count - 1);
      const y = TREE_BASE_Y + 0.72 + t * 3.2;
      const u = (y - TREE_BASE_Y) / TREE_HEIGHT;
      const radius = (1 - u * 0.88) * TREE_BASE_RADIUS + 0.3;
      const theta = index * goldenAngle + 0.35;

      const x = Math.sin(theta) * radius;
      const z = Math.cos(theta) * radius;

      const group = new THREE.Group();
      group.position.set(x, y, z);

      const cardTex = createMiniCardTexture(card.number);
      const cardMat = new THREE.MeshBasicMaterial({
        map: cardTex,
        side: THREE.DoubleSide,
      });
      const cardMesh = new THREE.Mesh(this.sharedCardGeo, cardMat);
      group.add(cardMesh);

      const isRead = readSet.has(card.id);
      const haloMat = new THREE.SpriteMaterial({
        map: this.glowTexture,
        color: isRead
          ? this.theme.readOrnamentHex
          : this.theme.unreadOrnamentHex,
        transparent: true,
        opacity: isRead ? 0.28 : 0.55,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const haloSprite = new THREE.Sprite(haloMat);
      haloSprite.scale.set(0.6, 0.6, 1);
      group.add(haloSprite);

      const hitMesh = new THREE.Mesh(this.sharedHitGeo, this.sharedHitMat);
      hitMesh.userData = { kind: 'author-card', id: card.id };
      group.add(hitMesh);

      this.ornamentGroup.add(group);
      this.authorOrnaments.push({
        kind: 'author-card',
        id: card.id,
        group,
        cardMesh,
        haloSprite,
        hitMesh,
        basePos: new THREE.Vector3(x, y, z),
        swayPhase: index * 1.4,
        isRead,
      });
    });
  }

  public setUserWishes(wishes: UserWish[], animateLatest = false): void {
    this.wishOrnaments.forEach((node) => {
      this.ornamentGroup.remove(node.group);
      (node.cardMesh.material as THREE.MeshBasicMaterial).dispose();
      node.haloSprite.material.dispose();
    });
    this.wishOrnaments = [];

    const goldenAngle = 2.399963229728653;

    wishes.forEach((wish, index) => {
      const t = (index + 0.5) / Math.max(4, wishes.length + 1);
      const y = TREE_BASE_Y + 0.55 + Math.min(0.88, t) * 3.75;
      const u = (y - TREE_BASE_Y) / TREE_HEIGHT;
      const radius = (1 - u * 0.88) * TREE_BASE_RADIUS + 0.34;
      const theta = (index + 5.5) * goldenAngle;

      const x = Math.sin(theta) * radius;
      const z = Math.cos(theta) * radius;

      const group = new THREE.Group();
      group.position.set(x, y, z);

      const crystalMat = new THREE.MeshBasicMaterial({
        color: this.theme.wishOrnamentHex,
      });
      const crystalMesh = new THREE.Mesh(this.sharedWishGeo, crystalMat);
      group.add(crystalMesh);

      const haloMat = new THREE.SpriteMaterial({
        map: this.glowTexture,
        color: this.theme.wishOrnamentHex,
        transparent: true,
        opacity: 0.62,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const haloSprite = new THREE.Sprite(haloMat);
      haloSprite.scale.set(0.56, 0.56, 1);
      group.add(haloSprite);

      const hitMesh = new THREE.Mesh(this.sharedHitGeo, this.sharedHitMat);
      hitMesh.userData = { kind: 'user-wish', id: wish.id };
      group.add(hitMesh);

      this.ornamentGroup.add(group);
      this.wishOrnaments.push({
        kind: 'user-wish',
        id: wish.id,
        group,
        cardMesh: crystalMesh,
        haloSprite,
        hitMesh,
        basePos: new THREE.Vector3(x, y, z),
        swayPhase: index * 1.9 + 0.7,
        isRead: true,
      });

      if (animateLatest && index === wishes.length - 1) {
        this.spawnBurstAt(new THREE.Vector3(x, y, z), 55, 'wish');
      }
    });
  }

  public triggerFireworks(): void {
    this.spawnBurstAt(new THREE.Vector3(-2.1, 5.2, -0.8), 90, 'firework');
    window.setTimeout(() => {
      if (!this.isDisposed) {
        this.spawnBurstAt(new THREE.Vector3(2.2, 5.6, -0.5), 90, 'firework');
      }
    }, 320);
  }

  public triggerHeartBloom(): void {
    const origin = new THREE.Vector3(0, TREE_TOP_Y + 0.45, 0);
    const goldColor = new THREE.Color(
      this.theme.treeGoldRgb[0],
      this.theme.treeGoldRgb[1],
      this.theme.treeGoldRgb[2]
    );
    const warmColor = new THREE.Color(this.theme.wishOrnamentHex);

    const count = 110;
    for (let i = 0; i < count; i++) {
      const slot = this.findFreeBurstSlot();
      if (!slot) break;
      const t = (i / count) * Math.PI * 2;
      const hx = 16 * Math.pow(Math.sin(t), 3);
      const hy =
        13 * Math.cos(t) -
        5 * Math.cos(2 * t) -
        2 * Math.cos(3 * t) -
        Math.cos(4 * t);
      slot.pos.copy(origin);
      slot.vel.set(hx * 0.085, hy * 0.085, (Math.random() - 0.5) * 0.45);
      slot.life = 0;
      slot.maxLife = 2.4 + Math.random() * 0.8;
      slot.size = 54 + Math.random() * 40;
      slot.color.copy(i % 2 === 0 ? warmColor : goldColor);
    }
  }

  public captureFrameDataUrl(): string {
    this.renderer.render(this.scene, this.camera);
    return this.renderer.domElement.toDataURL('image/png');
  }

  public dispose(): void {
    this.isDisposed = true;
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    this.unbindEvents();
    this.glowTexture.dispose();
    this.floorTexture.dispose();
    this.sharedHitGeo.dispose();
    this.sharedHitMat.dispose();
    this.sharedCardGeo.dispose();
    this.sharedWishGeo.dispose();
    this.renderer.dispose();
    if (this.renderer.domElement.parentElement === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }

  // --------------------------------------------------------------------------
  // 1. Rich Starry Night Sky + Milky Way Nebula Veil + Periodic Shooting Stars
  // --------------------------------------------------------------------------

  private buildStarryNightSky(): void {
    // Procedural atmospheric midnight dome with delicate nebula band
    const domeGeo = new THREE.SphereGeometry(52, 24, 18);
    this.skyDomeMaterial = new THREE.ShaderMaterial({
      uniforms: {
        uZenithColor: { value: new THREE.Color(this.theme.bgTop) },
        uHorizonColor: { value: new THREE.Color(this.theme.bgBottom) },
        uNebulaColor: {
          value: new THREE.Color(
            this.theme.treeGoldRgb[0] * 0.65,
            this.theme.treeGoldRgb[1] * 0.65,
            this.theme.treeGoldRgb[2] * 0.85
          ),
        },
        uTime: { value: 0 },
      },
      vertexShader: SKY_DOME_VERTEX,
      fragmentShader: SKY_DOME_FRAGMENT,
      side: THREE.BackSide,
      depthWrite: false,
    });
    this.scene.add(new THREE.Mesh(domeGeo, this.skyDomeMaterial));

    // 360-degree multi-magnitude twinkling starfield across the night sky
    const starCount = this.isMobile ? 480 : 900;
    const pos = new Float32Array(starCount * 3);
    const col = new Float32Array(starCount * 3);
    const size = new Float32Array(starCount);
    const phase = new Float32Array(starCount);
    const alpha = new Float32Array(starCount);

    for (let i = 0; i < starCount; i++) {
      const r = 28 + Math.random() * 18;
      const theta = Math.random() * Math.PI * 2;
      // Bias stars above the horizon
      const yNorm = -0.08 + Math.pow(Math.random(), 0.72) * 1.08;
      const phi = Math.acos(Math.max(-1, Math.min(1, yNorm)));

      pos[i * 3] = r * Math.sin(phi) * Math.cos(theta);
      pos[i * 3 + 1] = r * Math.cos(phi) + 2.0;
      pos[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);

      // Subtle natural star temperatures (warm champagne, crisp ivory, pale sapphire)
      const temp = Math.random();
      if (temp < 0.45) {
        col[i * 3] = 1.0;
        col[i * 3 + 1] = 0.94;
        col[i * 3 + 2] = 0.82;
      } else if (temp < 0.8) {
        col[i * 3] = 0.92;
        col[i * 3 + 1] = 0.95;
        col[i * 3 + 2] = 1.0;
      } else {
        col[i * 3] = 0.78;
        col[i * 3 + 1] = 0.87;
        col[i * 3 + 2] = 1.0;
      }

      const isBrightStar = Math.random() < 0.14;
      size[i] = isBrightStar ? 75 + Math.random() * 55 : 22 + Math.random() * 32;
      alpha[i] = isBrightStar ? 0.78 + Math.random() * 0.22 : 0.35 + Math.random() * 0.4;
      phase[i] = Math.random() * Math.PI * 2;
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('aColor', new THREE.BufferAttribute(col, 3));
    geo.setAttribute('aSize', new THREE.BufferAttribute(size, 1));
    geo.setAttribute('aPhase', new THREE.BufferAttribute(phase, 1));
    geo.setAttribute('aAlpha', new THREE.BufferAttribute(alpha, 1));

    this.skyStarsMaterial = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uPixelRatio: { value: this.currentDpr },
        uViewportHeight: { value: this.viewportHeight },
        uSizeScale: { value: 1.0 },
        uSwayAmp: { value: 0.0 },
      },
      vertexShader: STARLIGHT_VERTEX_SHADER,
      fragmentShader: STAR_FLARE_FRAGMENT,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.scene.add(new THREE.Points(geo, this.skyStarsMaterial));
  }

  private buildShootingStar(): void {
    this.shootingStarPos = new Float32Array(6);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute(
      'position',
      new THREE.BufferAttribute(this.shootingStarPos, 3)
    );
    this.shootingStarMat = new THREE.LineBasicMaterial({
      color: 0xfff2d6,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
    });
    this.shootingStarLine = new THREE.Line(geo, this.shootingStarMat);
    this.scene.add(this.shootingStarLine);
  }

  private updateShootingStar(elapsed: number, dt: number): void {
    const s = this.shootingStar;
    if (!s.active) {
      if (elapsed >= s.nextSpawn) {
        s.active = true;
        s.progress = 0;
        s.duration = 1.0 + Math.random() * 0.45;
        const side = Math.random() < 0.5 ? -1 : 1;
        const startX = side * (6 + Math.random() * 10);
        const startY = 10 + Math.random() * 6;
        const startZ = -18 - Math.random() * 12;
        s.start.set(startX, startY, startZ);
        s.end.set(
          startX - side * (9 + Math.random() * 6),
          startY - (4.5 + Math.random() * 3.5),
          startZ + (Math.random() - 0.5) * 4
        );
      }
      return;
    }

    s.progress += dt / s.duration;
    if (s.progress >= 1) {
      s.active = false;
      this.shootingStarMat.opacity = 0;
      s.nextSpawn = elapsed + 6.5 + Math.random() * 6.5;
      return;
    }

    const headT = s.progress;
    const tailT = Math.max(0, s.progress - 0.18);
    this.shootingStarPos[0] = THREE.MathUtils.lerp(s.start.x, s.end.x, tailT);
    this.shootingStarPos[1] = THREE.MathUtils.lerp(s.start.y, s.end.y, tailT);
    this.shootingStarPos[2] = THREE.MathUtils.lerp(s.start.z, s.end.z, tailT);
    this.shootingStarPos[3] = THREE.MathUtils.lerp(s.start.x, s.end.x, headT);
    this.shootingStarPos[4] = THREE.MathUtils.lerp(s.start.y, s.end.y, headT);
    this.shootingStarPos[5] = THREE.MathUtils.lerp(s.start.z, s.end.z, headT);

    (
      this.shootingStarLine.geometry.attributes.position as THREE.BufferAttribute
    ).needsUpdate = true;
    this.shootingStarMat.opacity = Math.sin(s.progress * Math.PI) * 0.85;
  }

  // --------------------------------------------------------------------------
  // 2. Fine-Art Starlight Particle Christmas Tree (With Sculpted Luminous Trunk)
  // --------------------------------------------------------------------------

  private buildLuminousTrunk(): void {
    // Graceful sculpted warm-amber particle trunk rising from ground (y=0) into the lower crown
    const count = this.isMobile ? 420 : 720;
    const pos = new Float32Array(count * 3);
    const col = new Float32Array(count * 3);
    const size = new Float32Array(count);
    const phase = new Float32Array(count);
    const alpha = new Float32Array(count);

    for (let i = 0; i < count; i++) {
      const t = Math.random(); // 0 at base, 1 up into lower trunk
      const y = t * 2.25;
      // Gently flared root base tapering cleanly up the trunk
      const rootFlare = Math.pow(1 - t, 3.2) * 0.16;
      const maxR = 0.14 + (1 - t) * 0.11 + rootFlare;
      const r = maxR * (0.55 + 0.45 * Math.random());
      // Subtle vertical bark-grain grooves
      const angle = Math.random() * Math.PI * 2;
      const grain = 1 + 0.08 * Math.sin(angle * 7 + y * 2.2);

      pos[i * 3] = Math.cos(angle) * r * grain;
      pos[i * 3 + 1] = y;
      pos[i * 3 + 2] = Math.sin(angle) * r * grain;

      // Warm bronze-amber bark tones with subtle golden shimmer
      const bright = 0.65 + 0.35 * Math.random();
      col[i * 3] = 0.72 * bright;
      col[i * 3 + 1] = 0.48 * bright;
      col[i * 3 + 2] = 0.25 * bright;

      size[i] = 22 + Math.random() * 18;
      phase[i] = Math.random() * Math.PI * 2;
      // Fade gently as it enters the dense pine boughs above y = 1.2
      alpha[i] = (0.55 + Math.random() * 0.35) * (1 - Math.max(0, (y - 1.0) / 1.35));
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('aColor', new THREE.BufferAttribute(col, 3));
    geo.setAttribute('aSize', new THREE.BufferAttribute(size, 1));
    geo.setAttribute('aPhase', new THREE.BufferAttribute(phase, 1));
    geo.setAttribute('aAlpha', new THREE.BufferAttribute(alpha, 1));

    this.trunkMaterial = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uPixelRatio: { value: this.currentDpr },
        uViewportHeight: { value: this.viewportHeight },
        uSizeScale: { value: 1.0 },
        uSwayAmp: { value: 0.004 },
      },
      vertexShader: STARLIGHT_VERTEX_SHADER,
      fragmentShader: FINE_SPARK_FRAGMENT,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });

    this.treeGroup.add(new THREE.Points(geo, this.trunkMaterial));
  }

  private buildSweepingBoughParticles(): void {
    // Sculpted sweeping 3D pine boughs arranged in 16 organic whorls (looks like fine fiber-optic light art!)
    const count = this.isMobile ? 2800 : 5200;
    const pos = new Float32Array(count * 3);
    const col = new Float32Array(count * 3);
    const size = new Float32Array(count);
    const phase = new Float32Array(count);
    const alpha = new Float32Array(count);
    this.boughTipFactor = new Float32Array(count);

    const whorls = 16;
    const goldenAngle = 2.399963229728653;

    for (let i = 0; i < count; i++) {
      // Conical surface-area uniform height so crown never blows out white
      const u = 1.0 - Math.sqrt(Math.random());
      const whorlIdx = Math.floor(u * whorls);
      const whorlU = (whorlIdx + Math.random() * 0.85) / whorls;
      const baseY = TREE_BASE_Y + whorlU * TREE_HEIGHT;

      // Number of sweeping branches per whorl decreases naturally toward the top
      const branchesInWhorl = Math.max(4, Math.round(11 - whorlU * 6));
      const branchIdx = Math.floor(Math.random() * branchesInWhorl);
      const baseAngle =
        whorlIdx * goldenAngle + (branchIdx / branchesInWhorl) * Math.PI * 2;

      // Distance along this sweeping branch (0 = inner trunk, 1 = outer graceful tip)
      const boughT = Math.pow(Math.random(), 0.62);
      const maxBranchLen = (1 - whorlU * 0.93) * TREE_BASE_RADIUS;
      const r = boughT * maxBranchLen;

      // Graceful upward curve near tip + natural organic droop in mid-bough
      const droop =
        -Math.sin(boughT * Math.PI) * 0.24 * (1 - whorlU * 0.6) +
        boughT * boughT * 0.1 * (1 - whorlU * 0.5);

      // Soft pine-needle width fanning around each branch stem
      const fanAngle = baseAngle + (Math.random() - 0.5) * (0.28 + boughT * 0.22);
      const needleSpreadY = (Math.random() - 0.5) * 0.14 * (1 - whorlU * 0.5);

      pos[i * 3] = Math.cos(fanAngle) * r;
      pos[i * 3 + 1] = baseY + droop + needleSpreadY;
      pos[i * 3 + 2] = Math.sin(fanAngle) * r;

      // Outer tips shimmer warmer champagne-gold; inner boughs glow rich emerald-pine
      this.boughTipFactor[i] = boughT;
      size[i] = 20 + Math.random() * 20 + boughT * 10;
      phase[i] = Math.random() * Math.PI * 2;
      alpha[i] = (0.34 + boughT * 0.36) * (0.85 + 0.15 * Math.random());
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    this.boughColorAttr = new THREE.BufferAttribute(col, 3);
    geo.setAttribute('aColor', this.boughColorAttr);
    geo.setAttribute('aSize', new THREE.BufferAttribute(size, 1));
    geo.setAttribute('aPhase', new THREE.BufferAttribute(phase, 1));
    geo.setAttribute('aAlpha', new THREE.BufferAttribute(alpha, 1));

    this.boughParticlesMaterial = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uPixelRatio: { value: this.currentDpr },
        uViewportHeight: { value: this.viewportHeight },
        uSizeScale: { value: this.isMobile ? 1.06 : 1.0 },
        uSwayAmp: { value: 0.014 },
      },
      vertexShader: STARLIGHT_VERTEX_SHADER,
      fragmentShader: FINE_SPARK_FRAGMENT,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });

    this.treeGroup.add(new THREE.Points(geo, this.boughParticlesMaterial));
  }

  private buildSpunGoldRibbon(): void {
    // Silky continuous spun-gold stardust spiral (NOT a stiff tube, NOT broken dots)
    const count = this.isMobile ? 820 : 1450;
    const pos = new Float32Array(count * 3);
    const col = new Float32Array(count * 3);
    const size = new Float32Array(count);
    const phase = new Float32Array(count);
    const alpha = new Float32Array(count);

    const turns = 5.0;
    for (let i = 0; i < count; i++) {
      // Gently denser toward bottom where circumference is wider, lighter at top so zero blowout
      const t = 1.0 - Math.pow(1.0 - i / (count - 1), 0.72);
      const y = TREE_BASE_Y + 0.08 + t * (TREE_HEIGHT - 0.18);
      const r = (1 - t * 0.93) * (TREE_BASE_RADIUS + 0.12);
      const theta = t * Math.PI * 2 * turns;

      // Delicate woven ribbon width
      const ribbonOffset = (Math.random() - 0.5) * 0.075;
      const radialOffset = (Math.random() - 0.5) * 0.055;
      pos[i * 3] = Math.cos(theta) * (r + radialOffset);
      pos[i * 3 + 1] = y + ribbonOffset;
      pos[i * 3 + 2] = Math.sin(theta) * (r + radialOffset);

      col[i * 3] = this.theme.ribbonRgb[0];
      col[i * 3 + 1] = this.theme.ribbonRgb[1];
      col[i * 3 + 2] = this.theme.ribbonRgb[2];

      size[i] = 18 + Math.random() * 18;
      phase[i] = t * 18 + Math.random() * 1.5;
      alpha[i] = (0.46 + 0.34 * (1 - Math.abs(ribbonOffset) * 10)) * (1 - t * 0.42);
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    this.ribbonColorAttr = new THREE.BufferAttribute(col, 3);
    geo.setAttribute('aColor', this.ribbonColorAttr);
    geo.setAttribute('aSize', new THREE.BufferAttribute(size, 1));
    geo.setAttribute('aPhase', new THREE.BufferAttribute(phase, 1));
    geo.setAttribute('aAlpha', new THREE.BufferAttribute(alpha, 1));

    this.ribbonMaterial = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uPixelRatio: { value: this.currentDpr },
        uViewportHeight: { value: this.viewportHeight },
        uSizeScale: { value: 1.0 },
        uSwayAmp: { value: 0.012 },
      },
      vertexShader: STARLIGHT_VERTEX_SHADER,
      fragmentShader: FINE_SPARK_FRAGMENT,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });

    this.treeGroup.add(new THREE.Points(geo, this.ribbonMaterial));
  }

  private buildHeroStarFlares(): void {
    // Curated photographic 4-point optical star-flare fairy lights nestled on outer bough tips
    const count = this.isMobile ? 95 : 145;
    const pos = new Float32Array(count * 3);
    const col = new Float32Array(count * 3);
    const size = new Float32Array(count);
    const phase = new Float32Array(count);
    const alpha = new Float32Array(count);
    this.heroFlareKind = new Float32Array(count);

    const goldenAngle = 2.399963229728653;
    for (let i = 0; i < count; i++) {
      const u = 1.0 - Math.sqrt(1.0 - ((i + 0.5) / count) * 0.94);
      const y = TREE_BASE_Y + 0.1 + u * (TREE_HEIGHT - 0.35);
      const r = (1 - u * 0.92) * (TREE_BASE_RADIUS + 0.04) * (0.78 + Math.random() * 0.25);
      const theta = i * goldenAngle;

      pos[i * 3] = Math.cos(theta) * r;
      pos[i * 3 + 1] = y;
      pos[i * 3 + 2] = Math.sin(theta) * r;

      this.heroFlareKind[i] = i % 3 === 0 ? 1 : 0;
      size[i] = 64 + Math.random() * 52;
      phase[i] = Math.random() * Math.PI * 2;
      alpha[i] = 0.65 + Math.random() * 0.35;
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    this.heroFlareColorAttr = new THREE.BufferAttribute(col, 3);
    geo.setAttribute('aColor', this.heroFlareColorAttr);
    geo.setAttribute('aSize', new THREE.BufferAttribute(size, 1));
    geo.setAttribute('aPhase', new THREE.BufferAttribute(phase, 1));
    geo.setAttribute('aAlpha', new THREE.BufferAttribute(alpha, 1));

    this.heroFlaresMaterial = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uPixelRatio: { value: this.currentDpr },
        uViewportHeight: { value: this.viewportHeight },
        uSizeScale: { value: this.isMobile ? 1.05 : 1.0 },
        uSwayAmp: { value: 0.014 },
      },
      vertexShader: STARLIGHT_VERTEX_SHADER,
      fragmentShader: STAR_FLARE_FRAGMENT,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });

    this.treeGroup.add(new THREE.Points(geo, this.heroFlaresMaterial));
    this.refreshTreeColors();
  }

  private refreshTreeColors(): void {
    const bArr = this.boughColorAttr.array as Float32Array;
    const core = this.theme.treeCoreRgb;
    const gold = this.theme.treeGoldRgb;
    for (let i = 0; i < this.boughTipFactor.length; i++) {
      // Smooth artistic blend: deep velvet evergreen inside -> shimmering champagne-gold tips
      const tip = Math.pow(this.boughTipFactor[i], 1.75);
      bArr[i * 3] = core[0] * (1 - tip) + gold[0] * tip;
      bArr[i * 3 + 1] = core[1] * (1 - tip) + gold[1] * tip;
      bArr[i * 3 + 2] = core[2] * (1 - tip) + gold[2] * tip;
    }
    this.boughColorAttr.needsUpdate = true;

    const hArr = this.heroFlareColorAttr.array as Float32Array;
    for (let i = 0; i < this.heroFlareKind.length; i++) {
      const rgb =
        this.heroFlareKind[i] === 0
          ? this.theme.treeGoldRgb
          : this.theme.treeWarmRgb;
      hArr[i * 3] = rgb[0];
      hArr[i * 3 + 1] = rgb[1];
      hArr[i * 3 + 2] = rgb[2];
    }
    this.heroFlareColorAttr.needsUpdate = true;
  }

  private buildTreeTopStar(): void {
    this.starGroup.position.set(0, TREE_TOP_Y + 0.18, 0);

    this.starMaterial = new THREE.MeshBasicMaterial({
      color: new THREE.Color(
        this.theme.starRgb[0],
        this.theme.starRgb[1],
        this.theme.starRgb[2]
      ),
    });

    const verticalSpike = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.14, 0),
      this.starMaterial
    );
    verticalSpike.scale.set(0.45, 2.3, 0.45);

    const horizontalSpike = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.14, 0),
      this.starMaterial
    );
    horizontalSpike.scale.set(1.9, 0.42, 0.42);

    const depthSpike = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.14, 0),
      this.starMaterial
    );
    depthSpike.scale.set(0.42, 0.42, 1.9);

    this.starGroup.add(verticalSpike, horizontalSpike, depthSpike);

    const haloMat = new THREE.SpriteMaterial({
      map: this.glowTexture,
      color: new THREE.Color(
        this.theme.starRgb[0],
        this.theme.starRgb[1],
        this.theme.starRgb[2]
      ),
      transparent: true,
      opacity: 0.82,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.starHalo = new THREE.Sprite(haloMat);
    this.starHalo.scale.set(1.35, 1.35, 1);
    this.starGroup.add(this.starHalo);

    this.starHitMesh = new THREE.Mesh(
      new THREE.SphereGeometry(0.56, 8, 8),
      this.sharedHitMat
    );
    this.starHitMesh.userData = { kind: 'tree-star', id: 'star' };
    this.starGroup.add(this.starHitMesh);

    this.treeGroup.add(this.starGroup);
  }

  private buildFloorAndReflection(): void {
    const floorGeo = new THREE.PlaneGeometry(13.5, 13.5);
    const floorMat = new THREE.MeshBasicMaterial({
      map: this.floorTexture,
      transparent: true,
      opacity: 0.9,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.floorMesh = new THREE.Mesh(floorGeo, floorMat);
    this.floorMesh.rotation.x = -Math.PI / 2;
    this.floorMesh.position.y = -0.02;
    this.treeGroup.add(this.floorMesh);

    const count = this.isMobile ? 180 : 340;
    const positions = new Float32Array(count * 3);
    const colors = new Float32Array(count * 3);
    const sizes = new Float32Array(count);
    const phases = new Float32Array(count);
    const alphas = new Float32Array(count);

    for (let i = 0; i < count; i++) {
      const u = Math.pow(Math.random(), 1.25);
      const y = -0.14 - u * 2.1;
      const r =
        (1 - u * 0.72) * TREE_BASE_RADIUS * (0.25 + Math.random() * 0.75);
      const theta = Math.random() * Math.PI * 2;

      positions[i * 3] = Math.cos(theta) * r;
      positions[i * 3 + 1] = y;
      positions[i * 3 + 2] = Math.sin(theta) * r;

      colors[i * 3] = this.theme.treeGoldRgb[0];
      colors[i * 3 + 1] = this.theme.treeGoldRgb[1];
      colors[i * 3 + 2] = this.theme.treeGoldRgb[2];

      sizes[i] = 24 + Math.random() * 24;
      phases[i] = Math.random() * Math.PI * 2;
      alphas[i] = (1 - u) * 0.28;
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    this.reflectionColorAttr = new THREE.BufferAttribute(colors, 3);
    geo.setAttribute('aColor', this.reflectionColorAttr);
    geo.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
    geo.setAttribute('aPhase', new THREE.BufferAttribute(phases, 1));
    geo.setAttribute('aAlpha', new THREE.BufferAttribute(alphas, 1));

    this.reflectionMaterial = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uPixelRatio: { value: this.currentDpr },
        uViewportHeight: { value: this.viewportHeight },
        uSizeScale: { value: 1.0 },
        uSwayAmp: { value: 0.02 },
      },
      vertexShader: STARLIGHT_VERTEX_SHADER,
      fragmentShader: FINE_SPARK_FRAGMENT,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });

    this.treeGroup.add(new THREE.Points(geo, this.reflectionMaterial));
  }

  private buildSnowfall(): void {
    const count = this.isMobile ? 240 : 440;
    const positions = new Float32Array(count * 3);
    const sizes = new Float32Array(count);
    const phases = new Float32Array(count);
    const speeds = new Float32Array(count);
    const heightSpan = 13.5;

    for (let i = 0; i < count; i++) {
      positions[i * 3] = (Math.random() - 0.5) * 18;
      positions[i * 3 + 1] = Math.random() * heightSpan;
      positions[i * 3 + 2] = (Math.random() - 0.5) * 18;

      sizes[i] = 16 + Math.random() * 28;
      phases[i] = Math.random() * Math.PI * 2;
      speeds[i] = 0.22 + Math.random() * 0.34;
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
    geo.setAttribute('aPhase', new THREE.BufferAttribute(phases, 1));
    geo.setAttribute('aSpeed', new THREE.BufferAttribute(speeds, 1));

    this.snowMaterial = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uPixelRatio: { value: this.currentDpr },
        uViewportHeight: { value: this.viewportHeight },
        uHeight: { value: heightSpan },
        uColor: {
          value: new THREE.Color(
            this.theme.snowRgb[0],
            this.theme.snowRgb[1],
            this.theme.snowRgb[2]
          ),
        },
      },
      vertexShader: SNOW_VERTEX_SHADER,
      fragmentShader: FINE_SPARK_FRAGMENT,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });

    this.scene.add(new THREE.Points(geo, this.snowMaterial));
  }

  private buildBurstPool(): void {
    this.burstPositions = new Float32Array(BURST_POOL_SIZE * 3);
    this.burstColors = new Float32Array(BURST_POOL_SIZE * 3);
    this.burstSizes = new Float32Array(BURST_POOL_SIZE);
    this.burstAlphas = new Float32Array(BURST_POOL_SIZE);
    this.burstPhases = new Float32Array(BURST_POOL_SIZE);

    for (let i = 0; i < BURST_POOL_SIZE; i++) {
      this.burstParticles.push({
        pos: new THREE.Vector3(0, -100, 0),
        vel: new THREE.Vector3(),
        life: 99,
        maxLife: 1,
        size: 55,
        color: new THREE.Color(1, 0.9, 0.7),
      });
      this.burstAlphas[i] = 0;
      this.burstPhases[i] = Math.random() * Math.PI * 2;
    }

    this.burstGeo = new THREE.BufferGeometry();
    this.burstGeo.setAttribute(
      'position',
      new THREE.BufferAttribute(this.burstPositions, 3)
    );
    this.burstGeo.setAttribute(
      'aColor',
      new THREE.BufferAttribute(this.burstColors, 3)
    );
    this.burstGeo.setAttribute(
      'aSize',
      new THREE.BufferAttribute(this.burstSizes, 1)
    );
    this.burstGeo.setAttribute(
      'aPhase',
      new THREE.BufferAttribute(this.burstPhases, 1)
    );
    this.burstGeo.setAttribute(
      'aAlpha',
      new THREE.BufferAttribute(this.burstAlphas, 1)
    );

    this.burstMaterial = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uPixelRatio: { value: this.currentDpr },
        uViewportHeight: { value: this.viewportHeight },
        uSizeScale: { value: 1.0 },
        uSwayAmp: { value: 0.0 },
      },
      vertexShader: STARLIGHT_VERTEX_SHADER,
      fragmentShader: STAR_FLARE_FRAGMENT,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });

    this.scene.add(new THREE.Points(this.burstGeo, this.burstMaterial));
  }

  private findFreeBurstSlot(): BurstParticle | null {
    for (let i = 0; i < this.burstParticles.length; i++) {
      if (this.burstParticles[i].life >= this.burstParticles[i].maxLife) {
        return this.burstParticles[i];
      }
    }
    return null;
  }

  private spawnBurstAt(
    origin: THREE.Vector3,
    count: number,
    kind: 'firework' | 'wish'
  ): void {
    const colA = new THREE.Color(
      this.theme.treeGoldRgb[0],
      this.theme.treeGoldRgb[1],
      this.theme.treeGoldRgb[2]
    );
    const colB = new THREE.Color(
      kind === 'wish'
        ? this.theme.wishOrnamentHex
        : this.theme.unreadOrnamentHex
    );

    for (let i = 0; i < count; i++) {
      const slot = this.findFreeBurstSlot();
      if (!slot) break;
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.acos(2 * Math.random() - 1);
      const speed =
        kind === 'wish'
          ? 0.55 + Math.random() * 1.15
          : 1.1 + Math.random() * 1.9;

      slot.pos.copy(origin);
      slot.vel.set(
        Math.sin(phi) * Math.cos(theta) * speed,
        Math.cos(phi) * speed + (kind === 'firework' ? 0.35 : 0.15),
        Math.sin(phi) * Math.sin(theta) * speed
      );
      slot.life = 0;
      slot.maxLife =
        kind === 'wish'
          ? 1.5 + Math.random() * 0.7
          : 2.1 + Math.random() * 0.9;
      slot.size = 48 + Math.random() * 44;
      slot.color.copy(i % 2 === 0 ? colA : colB);
    }
  }

  // --------------------------------------------------------------------------
  // Render Loop
  // --------------------------------------------------------------------------

  private animate = (): void => {
    if (this.isDisposed) return;
    this.rafId = requestAnimationFrame(this.animate);
    if (this.isPaused) return;

    const dt = Math.min(this.clock.getDelta(), 0.05);
    const elapsed = this.clock.elapsedTime;

    if (!this.perfChecked && this.isMobile) {
      this.perfFrames++;
      this.perfAccum += dt;
      if (this.perfFrames >= 90) {
        this.perfChecked = true;
        const avgMs = (this.perfAccum / this.perfFrames) * 1000;
        if (avgMs > 22 && this.currentDpr > 1.15) {
          this.currentDpr = Math.max(1.0, this.currentDpr - 0.35);
          this.renderer.setPixelRatio(this.currentDpr);
          this.syncViewportUniforms();
        }
      }
    }

    this.skyDomeMaterial.uniforms.uTime.value = elapsed;
    this.skyStarsMaterial.uniforms.uTime.value = elapsed;
    this.trunkMaterial.uniforms.uTime.value = elapsed;
    this.boughParticlesMaterial.uniforms.uTime.value = elapsed;
    this.ribbonMaterial.uniforms.uTime.value = elapsed;
    this.heroFlaresMaterial.uniforms.uTime.value = elapsed;
    this.reflectionMaterial.uniforms.uTime.value = elapsed;
    this.snowMaterial.uniforms.uTime.value = elapsed;
    this.burstMaterial.uniforms.uTime.value = elapsed;

    this.updateShootingStar(elapsed, dt);

    if (this.mode !== 'focus' && !this.isDragging) {
      this.targetYaw += this.autoRotateSpeed * dt;
    }

    const damp = 1 - Math.exp(-5.2 * dt);
    this.yaw += (this.targetYaw - this.yaw) * damp;
    this.pitch += (this.targetPitch - this.pitch) * damp;
    this.distance += (this.targetDistance - this.distance) * damp;
    this.lookAtCurrent.lerp(this.lookAtTarget, damp);

    const cosP = Math.cos(this.pitch);
    this.camera.position.set(
      this.lookAtCurrent.x + Math.sin(this.yaw) * cosP * this.distance,
      this.lookAtCurrent.y + Math.sin(this.pitch) * this.distance,
      this.lookAtCurrent.z + Math.cos(this.yaw) * cosP * this.distance
    );
    this.camera.lookAt(this.lookAtCurrent);

    this.starGroup.rotation.y = elapsed * 0.42;
    const starPulse = 1.25 + 0.16 * Math.sin(elapsed * 2.2);
    this.starHalo.scale.set(starPulse, starPulse, 1);

    for (let i = 0; i < this.authorOrnaments.length; i++) {
      const node = this.authorOrnaments[i];
      node.group.position.y =
        node.basePos.y + Math.sin(elapsed * 1.4 + node.swayPhase) * 0.032;
      node.cardMesh.rotation.set(
        0,
        this.yaw,
        Math.sin(elapsed * 1.1 + node.swayPhase) * 0.06
      );
      if (!node.isRead) {
        const pulse = 0.58 + 0.12 * Math.sin(elapsed * 2.8 + node.swayPhase);
        node.haloSprite.scale.set(pulse, pulse, 1);
        node.haloSprite.material.opacity =
          0.42 + 0.2 * Math.sin(elapsed * 2.8 + node.swayPhase);
      } else {
        node.haloSprite.scale.set(0.46, 0.46, 1);
        node.haloSprite.material.opacity = 0.26;
      }
    }

    for (let i = 0; i < this.wishOrnaments.length; i++) {
      const node = this.wishOrnaments[i];
      node.group.position.y =
        node.basePos.y + Math.sin(elapsed * 1.6 + node.swayPhase) * 0.036;
      node.cardMesh.rotation.y = elapsed * 0.8 + node.swayPhase;
      const pulse = 0.54 + 0.12 * Math.sin(elapsed * 2.2 + node.swayPhase);
      node.haloSprite.scale.set(pulse, pulse, 1);
    }

    let hasActiveBurst = false;
    for (let i = 0; i < BURST_POOL_SIZE; i++) {
      const p = this.burstParticles[i];
      if (p.life < p.maxLife) {
        hasActiveBurst = true;
        p.life += dt;
        const progress = p.life / p.maxLife;
        p.vel.multiplyScalar(1 - 1.15 * dt);
        p.vel.y -= 0.75 * dt;
        p.pos.addScaledVector(p.vel, dt);

        this.burstPositions[i * 3] = p.pos.x;
        this.burstPositions[i * 3 + 1] = p.pos.y;
        this.burstPositions[i * 3 + 2] = p.pos.z;
        this.burstColors[i * 3] = p.color.r;
        this.burstColors[i * 3 + 1] = p.color.g;
        this.burstColors[i * 3 + 2] = p.color.b;
        this.burstSizes[i] = p.size * (1 - progress * 0.45);
        this.burstAlphas[i] = Math.max(0, 1 - progress * progress);
      } else if (this.burstAlphas[i] !== 0) {
        this.burstAlphas[i] = 0;
        hasActiveBurst = true;
      }
    }

    if (hasActiveBurst) {
      (this.burstGeo.attributes.position as THREE.BufferAttribute).needsUpdate = true;
      (this.burstGeo.attributes.aColor as THREE.BufferAttribute).needsUpdate = true;
      (this.burstGeo.attributes.aSize as THREE.BufferAttribute).needsUpdate = true;
      (this.burstGeo.attributes.aAlpha as THREE.BufferAttribute).needsUpdate = true;
    }

    this.renderer.render(this.scene, this.camera);
  };

  private syncViewportUniforms(): void {
    const mats = [
      this.skyStarsMaterial,
      this.trunkMaterial,
      this.boughParticlesMaterial,
      this.ribbonMaterial,
      this.heroFlaresMaterial,
      this.reflectionMaterial,
      this.snowMaterial,
      this.burstMaterial,
    ];
    for (const m of mats) {
      m.uniforms.uPixelRatio.value = this.currentDpr;
      m.uniforms.uViewportHeight.value = this.viewportHeight;
    }
  }

  private handleResize = (): void => {
    const width = this.container.clientWidth || window.innerWidth;
    const height = this.container.clientHeight || window.innerHeight;
    this.viewportHeight = height;
    this.camera.aspect = width / Math.max(1, height);
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height);
    this.syncViewportUniforms();
    this.updateCameraFramingForViewport();
  };

  private handleVisibility = (): void => {
    this.isPaused = document.visibilityState === 'hidden';
    if (!this.isPaused) {
      this.clock.getDelta();
    }
  };

  private handlePointerDown = (e: PointerEvent): void => {
    if (this.mode === 'intro') return;
    this.renderer.domElement.setPointerCapture(e.pointerId);
    this.activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (this.activePointers.size === 1) {
      this.isDragging = true;
      this.pointerDownPos = {
        x: e.clientX,
        y: e.clientY,
        time: performance.now(),
      };
    } else if (this.activePointers.size === 2) {
      const pts = Array.from(this.activePointers.values());
      this.pinchStartDist = Math.hypot(
        pts[0].x - pts[1].x,
        pts[0].y - pts[1].y
      );
      this.pinchStartCamDist = this.targetDistance;
    }
  };

  private handlePointerMove = (e: PointerEvent): void => {
    if (this.mode === 'intro') return;
    const prev = this.activePointers.get(e.pointerId);
    if (!prev) return;

    if (this.activePointers.size === 1) {
      const dx = e.clientX - prev.x;
      const dy = e.clientY - prev.y;
      this.targetYaw -= dx * 0.0068;
      this.targetPitch = Math.max(
        -0.08,
        Math.min(0.55, this.targetPitch + dy * 0.0042)
      );
      prev.x = e.clientX;
      prev.y = e.clientY;
    } else if (this.activePointers.size === 2) {
      prev.x = e.clientX;
      prev.y = e.clientY;
      const pts = Array.from(this.activePointers.values());
      const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
      if (this.pinchStartDist > 10) {
        const scale = this.pinchStartDist / Math.max(10, dist);
        this.targetDistance = Math.max(
          5.8,
          Math.min(17.5, this.pinchStartCamDist * scale)
        );
      }
    }
  };

  private handlePointerUp = (e: PointerEvent): void => {
    this.activePointers.delete(e.pointerId);
    if (this.activePointers.size === 0) {
      this.isDragging = false;
      const travel = Math.hypot(
        e.clientX - this.pointerDownPos.x,
        e.clientY - this.pointerDownPos.y
      );
      const elapsed = performance.now() - this.pointerDownPos.time;
      if (this.mode !== 'intro' && travel < 9 && elapsed < 380) {
        this.pickAtScreenPoint(e.clientX, e.clientY);
      }
    }
  };

  private handleWheel = (e: WheelEvent): void => {
    if (this.mode === 'intro') return;
    e.preventDefault();
    this.targetDistance = Math.max(
      5.8,
      Math.min(17.5, this.targetDistance + e.deltaY * 0.0045)
    );
  };

  private pickAtScreenPoint(clientX: number, clientY: number): void {
    const rect = this.renderer.domElement.getBoundingClientRect();
    this.ndc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    this.ndc.y = -((clientY - rect.top) / rect.height) * 2 + 1;

    this.raycaster.setFromCamera(this.ndc, this.camera);

    const targets: THREE.Object3D[] = [this.starHitMesh];
    for (let i = 0; i < this.authorOrnaments.length; i++) {
      targets.push(this.authorOrnaments[i].hitMesh);
    }
    for (let i = 0; i < this.wishOrnaments.length; i++) {
      targets.push(this.wishOrnaments[i].hitMesh);
    }

    const hits = this.raycaster.intersectObjects(targets, false);
    if (hits.length === 0) return;

    const hitData = hits[0].object.userData as OrnamentPickEvent;
    if (hitData.kind === 'tree-star') {
      const now = performance.now();
      if (now - this.lastStarTapTime < 460) {
        this.triggerHeartBloom();
        this.onPick(hitData);
      } else {
        this.spawnBurstAt(
          this.tempVec.set(0, TREE_TOP_Y + 0.18, 0),
          36,
          'wish'
        );
      }
      this.lastStarTapTime = now;
      return;
    }

    this.onPick(hitData);
  }

  private bindEvents(): void {
    const el = this.renderer.domElement;
    window.addEventListener('resize', this.handleResize);
    document.addEventListener('visibilitychange', this.handleVisibility);
    el.addEventListener('pointerdown', this.handlePointerDown);
    el.addEventListener('pointermove', this.handlePointerMove);
    el.addEventListener('pointerup', this.handlePointerUp);
    el.addEventListener('pointercancel', this.handlePointerUp);
    el.addEventListener('wheel', this.handleWheel, { passive: false });
  }

  private unbindEvents(): void {
    const el = this.renderer.domElement;
    window.removeEventListener('resize', this.handleResize);
    document.removeEventListener('visibilitychange', this.handleVisibility);
    el.removeEventListener('pointerdown', this.handlePointerDown);
    el.removeEventListener('pointermove', this.handlePointerMove);
    el.removeEventListener('pointerup', this.handlePointerUp);
    el.removeEventListener('pointercancel', this.handlePointerUp);
    el.removeEventListener('wheel', this.handleWheel);
  }
}
