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
  threadLine?: THREE.Line;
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

interface MeteorState {
  active: boolean;
  progress: number;
  duration: number;
  nextSpawn: number;
  start: THREE.Vector3;
  end: THREE.Vector3;
  tailLen: number;
  width: number;
  brightness: number;
  color: THREE.Color;
}

const TREE_BASE_Y = 0.78;
const TREE_HEIGHT = 5.45;
const TREE_TOP_Y = TREE_BASE_Y + TREE_HEIGHT; // 6.23
const TREE_BASE_RADIUS = 2.45;
const BURST_POOL_SIZE = 320;

// ============================================================================
// Custom GLSL Shaders (Seamless Milky Way, Dual Starfield, Meteor Shower & Tree)
// ============================================================================

const SKY_DOME_VERTEX = /* glsl */ `
  varying vec3 vWorldDir;
  void main() {
    vWorldDir = normalize(position);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

/** Seamless 3D procedural midnight sky + luminous Milky Way stardust veil (zero atan seam) */
const SKY_DOME_FRAGMENT = /* glsl */ `
  uniform vec3 uZenithColor;
  uniform vec3 uHorizonColor;
  uniform vec3 uNebulaColor;
  uniform vec3 uNebulaCool;
  uniform float uTime;

  varying vec3 vWorldDir;

  float hash3(vec3 p) {
    p = fract(p * 0.3183099 + vec3(0.1, 0.2, 0.3));
    p *= 17.0;
    return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
  }

  float noise3(vec3 x) {
    vec3 i = floor(x);
    vec3 f = fract(x);
    f = f * f * (3.0 - 2.0 * f);

    return mix(
      mix(
        mix(hash3(i + vec3(0,0,0)), hash3(i + vec3(1,0,0)), f.x),
        mix(hash3(i + vec3(0,1,0)), hash3(i + vec3(1,1,0)), f.x),
        f.y
      ),
      mix(
        mix(hash3(i + vec3(0,0,1)), hash3(i + vec3(1,0,1)), f.x),
        mix(hash3(i + vec3(0,1,1)), hash3(i + vec3(1,1,1)), f.x),
        f.y
      ),
      f.z
    );
  }

  float fbm3(vec3 p) {
    float v = 0.0;
    float amp = 0.52;
    for (int i = 0; i < 4; i++) {
      v += amp * noise3(p);
      p = p * 2.08 + vec3(1.3, 2.7, 0.9);
      amp *= 0.48;
    }
    return v;
  }

  void main() {
    vec3 dir = normalize(vWorldDir);

    // Rich deep midnight sapphire-velvet atmospheric gradient
    float up = clamp(dir.y * 0.85 + 0.18, 0.0, 1.0);
    vec3 col = mix(uHorizonColor, uZenithColor, pow(up, 0.68));

    // Seamless diagonal Milky Way river sweeping across the night sky
    float galacticCoord = dir.y * 0.78 - dir.x * 0.48 + dir.z * 0.22 - 0.14;
    float bandCore = exp(-pow(galacticCoord * 3.4, 2.0));
    float bandWide = exp(-pow(galacticCoord * 1.65, 2.0));

    float aboveHorizon = smoothstep(-0.18, 0.14, dir.y);
    vec3 drift = vec3(uTime * 0.006, 0.0, -uTime * 0.004);
    float n1 = fbm3(dir * 3.4 + drift);
    float n2 = fbm3(dir * 6.8 - drift * 1.4);

    // Subtle dark dust lane carving depth inside the Milky Way
    float dustLane = smoothstep(0.32, 0.68, n2);
    float milkyWay = (bandWide * 0.45 + bandCore * 0.85) * n1 * (0.55 + 0.45 * dustLane) * aboveHorizon;

    col += uNebulaCool * milkyWay * 0.34;
    col += uNebulaColor * bandCore * pow(n1, 1.35) * aboveHorizon * 0.28;

    // Soft luminous winter horizon glow
    float horizonGlow = exp(-pow((dir.y + 0.02) * 5.2, 2.0));
    col += mix(uNebulaCool, uNebulaColor, 0.45) * horizonGlow * 0.16;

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
    gl_PointSize = clamp((aSize * heightFactor * uPixelRatio * uSizeScale) / dist, 1.8, 34.0);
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
    float glow = pow(smoothstep(0.5, 0.04, d), 2.4) * 0.5;
    vec3 col = mix(vColor, vec3(1.0, 0.98, 0.94), pinpoint * 0.58);
    float alpha = (pinpoint * 0.92 + glow) * vAlpha;

    gl_FragColor = vec4(col, min(1.0, alpha));
  }
`;

/** Photographic 4-point optical diffraction star-flare for hero fairy lights & bright sky stars */
const STAR_FLARE_FRAGMENT = /* glsl */ `
  varying vec3 vColor;
  varying float vAlpha;

  void main() {
    vec2 uv = gl_PointCoord - vec2(0.5);
    float d = length(uv);
    if (d > 0.5) discard;

    float core = smoothstep(0.18, 0.0, d);
    float halo = pow(smoothstep(0.48, 0.04, d), 2.8) * 0.48;
    float rayH = exp(-abs(uv.y) * 26.0) * exp(-abs(uv.x) * 6.2);
    float rayV = exp(-abs(uv.x) * 26.0) * exp(-abs(uv.y) * 6.2);
    float flare = (rayH + rayV) * 0.78;

    vec3 col = mix(vColor, vec3(1.0, 0.99, 0.96), clamp(core + flare * 0.55, 0.0, 1.0));
    float alpha = clamp(core + halo + flare, 0.0, 1.0) * vAlpha;

    gl_FragColor = vec4(col, alpha);
  }
`;

/** Glowing tapered meteor tail ribbon shader */
const METEOR_TAIL_VERTEX = /* glsl */ `
  attribute vec3 aColor;
  attribute float aAlpha;
  varying vec3 vColor;
  varying float vAlpha;

  void main() {
    vColor = aColor;
    vAlpha = aAlpha;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const METEOR_TAIL_FRAGMENT = /* glsl */ `
  varying vec3 vColor;
  varying float vAlpha;

  void main() {
    gl_FragColor = vec4(vColor, vAlpha);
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

/**
 * Designer-grade translucent smoked-glass & champagne-gold starlight talisman charm.
 * Melts harmoniously into the luminous starlight tree instead of looking like an opaque white sticker.
 */
function createStarlightCharmTexture(
  numberLabel: string,
  accentHex: string
): THREE.CanvasTexture {
  const w = 192;
  const h = 256;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, w, h);

    const padX = 24;
    const topY = 34;
    const botY = h - 22;
    const chamfer = 22;
    const cx = w / 2;

    // Helper for elongated octagonal crystal-plaque path
    const tracePlaque = (inset: number) => {
      const x0 = padX + inset;
      const x1 = w - padX - inset;
      const y0 = topY + inset;
      const y1 = botY - inset;
      const c = Math.max(8, chamfer - inset * 0.45);
      ctx.beginPath();
      ctx.moveTo(x0 + c, y0);
      ctx.lineTo(x1 - c, y0);
      ctx.lineTo(x1, y0 + c);
      ctx.lineTo(x1, y1 - c);
      ctx.lineTo(x1 - c, y1);
      ctx.lineTo(x0 + c, y1);
      ctx.lineTo(x0, y1 - c);
      ctx.lineTo(x0, y0 + c);
      ctx.closePath();
    };

    // Delicate golden hanging ring at top center
    ctx.strokeStyle = 'rgba(246, 222, 168, 0.85)';
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.arc(cx, topY - 9, 8.5, 0, Math.PI * 2);
    ctx.stroke();

    // Soft outer warm rim glow around the glass charm
    ctx.save();
    ctx.shadowColor = accentHex;
    ctx.shadowBlur = 18;
    tracePlaque(0);
    // Translucent midnight smoked-glass fill
    const bodyGrad = ctx.createLinearGradient(0, topY, 0, botY);
    bodyGrad.addColorStop(0, 'rgba(18, 22, 36, 0.72)');
    bodyGrad.addColorStop(0.5, 'rgba(12, 16, 28, 0.62)');
    bodyGrad.addColorStop(1, 'rgba(22, 20, 30, 0.74)');
    ctx.fillStyle = bodyGrad;
    ctx.fill();
    ctx.restore();

    // Warm candlelit inner radial glow inside the translucent glass
    ctx.save();
    tracePlaque(2);
    ctx.clip();
    const innerGlow = ctx.createRadialGradient(
      cx,
      topY + (botY - topY) * 0.42,
      4,
      cx,
      topY + (botY - topY) * 0.45,
      86
    );
    innerGlow.addColorStop(0, 'rgba(255, 232, 180, 0.32)');
    innerGlow.addColorStop(0.45, 'rgba(232, 194, 128, 0.12)');
    innerGlow.addColorStop(1, 'rgba(232, 194, 128, 0.0)');
    ctx.fillStyle = innerGlow;
    ctx.fillRect(0, 0, w, h);

    // Subtle diagonal glass specular reflection sheen
    const sheen = ctx.createLinearGradient(padX, topY, w - padX, botY);
    sheen.addColorStop(0, 'rgba(255, 250, 240, 0.14)');
    sheen.addColorStop(0.32, 'rgba(255, 250, 240, 0.03)');
    sheen.addColorStop(0.55, 'rgba(255, 250, 240, 0.0)');
    sheen.addColorStop(1, 'rgba(255, 240, 210, 0.08)');
    ctx.fillStyle = sheen;
    ctx.fillRect(0, 0, w, h);
    ctx.restore();

    // Hairline metallic champagne-gold outer & inner filigree frames
    tracePlaque(0);
    ctx.strokeStyle = 'rgba(244, 214, 156, 0.88)';
    ctx.lineWidth = 2.4;
    ctx.stroke();

    tracePlaque(9);
    ctx.strokeStyle = 'rgba(244, 214, 156, 0.36)';
    ctx.lineWidth = 1.2;
    ctx.stroke();

    // Luminous 4-point star emblem
    ctx.save();
    ctx.shadowColor = '#ffe9b8';
    ctx.shadowBlur = 12;
    ctx.fillStyle = '#fff3d6';
    ctx.font = '400 32px Georgia, serif';
    ctx.textAlign = 'center';
    ctx.fillText('✦', cx, topY + 64);
    ctx.restore();

    // Delicate hairline divider
    ctx.strokeStyle = 'rgba(244, 214, 156, 0.45)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(cx - 22, topY + 86);
    ctx.lineTo(cx + 22, topY + 86);
    ctx.stroke();

    // Refined metallic champagne-gold serif numeral
    ctx.save();
    ctx.shadowColor = 'rgba(244, 206, 138, 0.55)';
    ctx.shadowBlur = 8;
    ctx.fillStyle = '#f8e4bc';
    ctx.font = '400 42px Georgia, "Times New Roman", serif';
    ctx.textAlign = 'center';
    ctx.fillText(numberLabel, cx, topY + 138);
    ctx.restore();

    // Tiny bottom diamond accent
    ctx.fillStyle = 'rgba(244, 214, 156, 0.65)';
    ctx.beginPath();
    ctx.arc(cx, botY - 26, 2.5, 0, Math.PI * 2);
    ctx.fill();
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
  private skyDustStarsMaterial!: THREE.ShaderMaterial;
  private skyHeroStarsMaterial!: THREE.ShaderMaterial;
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

  // Continuous GPU Meteor Shower (tapered glowing tails + 4-point star heads)
  private meteorPoolSize = 12;
  private meteors: MeteorState[] = [];
  private meteorTailGeo!: THREE.BufferGeometry;
  private meteorTailPositions!: Float32Array;
  private meteorTailColors!: Float32Array;
  private meteorTailAlphas!: Float32Array;
  private meteorHeadGeo!: THREE.BufferGeometry;
  private meteorHeadPositions!: Float32Array;
  private meteorHeadColors!: Float32Array;
  private meteorHeadSizes!: Float32Array;
  private meteorHeadAlphas!: Float32Array;
  private meteorHeadPhases!: Float32Array;
  private meteorHeadMaterial!: THREE.ShaderMaterial;
  private nextMeteorFlurryTime = 9.5;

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

  // Hanging translucent charms & user wishes
  private authorOrnaments: OrnamentNode[] = [];
  private wishOrnaments: OrnamentNode[] = [];
  private sharedHitGeo = new THREE.SphereGeometry(0.46, 8, 8);
  private sharedHitMat = new THREE.MeshBasicMaterial({ visible: false });
  private sharedCardGeo = new THREE.PlaneGeometry(0.26, 0.34);
  private sharedThreadGeo!: THREE.BufferGeometry;
  private sharedWishGeo = new THREE.OctahedronGeometry(0.12, 0);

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
  private readonly tempDir = new THREE.Vector3();
  private readonly tempSide = new THREE.Vector3();
  private readonly tempCamDir = new THREE.Vector3();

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
    this.meteorPoolSize = this.isMobile ? 8 : 12;
    this.currentDpr = Math.min(
      window.devicePixelRatio || 1,
      this.isMobile ? 1.75 : 2.0
    );

    this.scene = new THREE.Scene();

    const width = container.clientWidth || window.innerWidth;
    const height = container.clientHeight || window.innerHeight;
    this.viewportHeight = height;
    this.camera = new THREE.PerspectiveCamera(42, width / height, 0.1, 130);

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
    this.sharedThreadGeo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(0, 0.15, 0),
      new THREE.Vector3(0, 0.56, 0),
    ]);

    // Persistent luminous starry winter sky + seamless Milky Way + continuous meteor shower
    this.buildStarryNightSky();
    this.buildMeteorShower();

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
    return 11.4;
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
    this.lookAtTarget.set(0, 3.22, 0);
    // Welcome surprise: launch a romantic staggered meteor shower wave right as the tree lights up
    this.triggerMeteorFlurry(this.clock.elapsedTime, this.isMobile ? 5 : 7);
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

    // Update seamless Milky Way sky dome palette
    const zenith = new THREE.Color(this.theme.bgTop);
    const horizon = new THREE.Color(this.theme.bgBottom);
    const nebulaWarm = new THREE.Color(
      this.theme.treeGoldRgb[0] * 0.72,
      this.theme.treeGoldRgb[1] * 0.68,
      this.theme.treeGoldRgb[2] * 0.85
    );
    const nebulaCool = new THREE.Color(
      themeId === 'rose-gold' ? 0.44 : 0.28,
      themeId === 'aurora-silver' ? 0.56 : 0.38,
      themeId === 'rose-gold' ? 0.58 : 0.68
    );
    this.skyDomeMaterial.uniforms.uZenithColor.value.copy(zenith);
    this.skyDomeMaterial.uniforms.uHorizonColor.value.copy(horizon);
    this.skyDomeMaterial.uniforms.uNebulaColor.value.copy(nebulaWarm);
    this.skyDomeMaterial.uniforms.uNebulaCool.value.copy(nebulaCool);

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
      if (node.threadLine) {
        (node.threadLine.material as THREE.LineBasicMaterial).color.setHex(
          this.theme.unreadOrnamentHex
        );
      }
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
      if (node.threadLine) {
        (node.threadLine.material as THREE.LineBasicMaterial).dispose();
      }
      node.haloSprite.material.dispose();
    });
    this.authorOrnaments = [];

    const readSet = new Set(readCardIds);
    const goldenAngle = 2.399963229728653;
    const count = cards.length;

    cards.forEach((card, index) => {
      const t = count <= 1 ? 0.5 : index / (count - 1);
      const y = TREE_BASE_Y + 0.78 + t * 3.15;
      const u = (y - TREE_BASE_Y) / TREE_HEIGHT;
      // Nestled right along the luminous outer boughs (no longer floating awkwardly far out)
      const radius = (1 - u * 0.88) * TREE_BASE_RADIUS + 0.14;
      const theta = index * goldenAngle + 0.35;

      const x = Math.sin(theta) * radius;
      const z = Math.cos(theta) * radius;

      const group = new THREE.Group();
      group.position.set(x, y, z);

      // Translucent smoked-glass & champagne-gold starlight talisman
      const charmTex = createStarlightCharmTexture(
        card.number,
        this.theme.accentHex
      );
      const cardMat = new THREE.MeshBasicMaterial({
        map: charmTex,
        transparent: true,
        opacity: 0.94,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const cardMesh = new THREE.Mesh(this.sharedCardGeo, cardMat);
      group.add(cardMesh);

      // Delicate vertical champagne-gold silk filament hanging from the bough above
      const threadMat = new THREE.LineBasicMaterial({
        color: this.theme.unreadOrnamentHex,
        transparent: true,
        opacity: 0.36,
        blending: THREE.AdditiveBlending,
      });
      const threadLine = new THREE.Line(this.sharedThreadGeo, threadMat);
      group.add(threadLine);

      const isRead = readSet.has(card.id);
      const haloMat = new THREE.SpriteMaterial({
        map: this.glowTexture,
        color: isRead
          ? this.theme.readOrnamentHex
          : this.theme.unreadOrnamentHex,
        transparent: true,
        opacity: isRead ? 0.24 : 0.48,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const haloSprite = new THREE.Sprite(haloMat);
      haloSprite.scale.set(0.58, 0.58, 1);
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
        threadLine,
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
      const radius = (1 - u * 0.88) * TREE_BASE_RADIUS + 0.22;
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
    // Also gift a celebratory meteor wave during the heart bloom!
    this.triggerMeteorFlurry(this.clock.elapsedTime, this.isMobile ? 4 : 6);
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
    this.sharedThreadGeo.dispose();
    this.sharedWishGeo.dispose();
    this.renderer.dispose();
    if (this.renderer.domElement.parentElement === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }

  // --------------------------------------------------------------------------
  // 1. Persistent Luminous Starry Night Sky + Seamless Milky Way
  // --------------------------------------------------------------------------

  private buildStarryNightSky(): void {
    // Seamless 3D atmospheric midnight dome with glowing Milky Way band
    const domeGeo = new THREE.SphereGeometry(60, 28, 20);
    this.skyDomeMaterial = new THREE.ShaderMaterial({
      uniforms: {
        uZenithColor: { value: new THREE.Color(this.theme.bgTop) },
        uHorizonColor: { value: new THREE.Color(this.theme.bgBottom) },
        uNebulaColor: {
          value: new THREE.Color(
            this.theme.treeGoldRgb[0] * 0.72,
            this.theme.treeGoldRgb[1] * 0.68,
            this.theme.treeGoldRgb[2] * 0.85
          ),
        },
        uNebulaCool: { value: new THREE.Color(0.28, 0.38, 0.68) },
        uTime: { value: 0 },
      },
      vertexShader: SKY_DOME_VERTEX,
      fragmentShader: SKY_DOME_FRAGMENT,
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
    });
    this.scene.add(new THREE.Mesh(domeGeo, this.skyDomeMaterial));

    // Layer 1: Persistent dense jewel starfield (clustered gently along the Milky Way arc)
    const dustCount = this.isMobile ? 760 : 1450;
    const pos = new Float32Array(dustCount * 3);
    const col = new Float32Array(dustCount * 3);
    const size = new Float32Array(dustCount);
    const phase = new Float32Array(dustCount);
    const alpha = new Float32Array(dustCount);

    for (let i = 0; i < dustCount; i++) {
      const r = 28 + Math.random() * 16;
      const theta = Math.random() * Math.PI * 2;

      // 45% concentrate along the diagonal Milky Way river, 55% span full night dome
      let yNorm: number;
      if (i < dustCount * 0.45) {
        const xApprox = Math.cos(theta);
        const zApprox = Math.sin(theta);
        const targetY = (0.14 + xApprox * 0.48 - zApprox * 0.22) / 0.78;
        yNorm = Math.max(-0.08, Math.min(0.98, targetY + (Math.random() - 0.5) * 0.38));
      } else {
        yNorm = -0.1 + Math.pow(Math.random(), 0.78) * 1.1;
      }

      const phi = Math.acos(Math.max(-1, Math.min(1, yNorm)));
      pos[i * 3] = r * Math.sin(phi) * Math.cos(theta);
      pos[i * 3 + 1] = r * Math.cos(phi) + 2.2;
      pos[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);

      const temp = Math.random();
      if (temp < 0.42) {
        col[i * 3] = 1.0;
        col[i * 3 + 1] = 0.94;
        col[i * 3 + 2] = 0.8;
      } else if (temp < 0.78) {
        col[i * 3] = 0.93;
        col[i * 3 + 1] = 0.96;
        col[i * 3 + 2] = 1.0;
      } else {
        col[i * 3] = 0.75;
        col[i * 3 + 1] = 0.87;
        col[i * 3 + 2] = 1.0;
      }

      // Properly perspective-compensated so every star stays vividly crisp at r=28..44
      size[i] = 66 + Math.random() * 78;
      alpha[i] = 0.48 + Math.random() * 0.45;
      phase[i] = Math.random() * Math.PI * 2;
    }

    const dustGeo = new THREE.BufferGeometry();
    dustGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    dustGeo.setAttribute('aColor', new THREE.BufferAttribute(col, 3));
    dustGeo.setAttribute('aSize', new THREE.BufferAttribute(size, 1));
    dustGeo.setAttribute('aPhase', new THREE.BufferAttribute(phase, 1));
    dustGeo.setAttribute('aAlpha', new THREE.BufferAttribute(alpha, 1));

    this.skyDustStarsMaterial = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uPixelRatio: { value: this.currentDpr },
        uViewportHeight: { value: this.viewportHeight },
        uSizeScale: { value: 1.0 },
        uSwayAmp: { value: 0.0 },
      },
      vertexShader: STARLIGHT_VERTEX_SHADER,
      fragmentShader: FINE_SPARK_FRAGMENT,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      fog: false,
    });
    this.scene.add(new THREE.Points(dustGeo, this.skyDustStarsMaterial));

    // Layer 2: Persistent Hero Constellation & 4-Point Diffraction Jewel Stars
    const heroCount = this.isMobile ? 105 : 185;
    const hPos = new Float32Array(heroCount * 3);
    const hCol = new Float32Array(heroCount * 3);
    const hSize = new Float32Array(heroCount);
    const hPhase = new Float32Array(heroCount);
    const hAlpha = new Float32Array(heroCount);

    for (let i = 0; i < heroCount; i++) {
      const r = 25 + Math.random() * 14;
      const theta = Math.random() * Math.PI * 2;
      const yNorm = -0.02 + Math.pow(Math.random(), 0.72) * 0.98;
      const phi = Math.acos(Math.max(-1, Math.min(1, yNorm)));

      hPos[i * 3] = r * Math.sin(phi) * Math.cos(theta);
      hPos[i * 3 + 1] = r * Math.cos(phi) + 2.4;
      hPos[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);

      const t = Math.random();
      if (t < 0.48) {
        hCol[i * 3] = 1.0;
        hCol[i * 3 + 1] = 0.93;
        hCol[i * 3 + 2] = 0.78;
      } else if (t < 0.82) {
        hCol[i * 3] = 0.95;
        hCol[i * 3 + 1] = 0.97;
        hCol[i * 3 + 2] = 1.0;
      } else {
        hCol[i * 3] = 0.78;
        hCol[i * 3 + 1] = 0.9;
        hCol[i * 3 + 2] = 1.0;
      }

      hSize[i] = 175 + Math.random() * 135;
      hAlpha[i] = 0.75 + Math.random() * 0.25;
      hPhase[i] = Math.random() * Math.PI * 2;
    }

    const heroGeo = new THREE.BufferGeometry();
    heroGeo.setAttribute('position', new THREE.BufferAttribute(hPos, 3));
    heroGeo.setAttribute('aColor', new THREE.BufferAttribute(hCol, 3));
    heroGeo.setAttribute('aSize', new THREE.BufferAttribute(hSize, 1));
    heroGeo.setAttribute('aPhase', new THREE.BufferAttribute(hPhase, 1));
    heroGeo.setAttribute('aAlpha', new THREE.BufferAttribute(hAlpha, 1));

    this.skyHeroStarsMaterial = new THREE.ShaderMaterial({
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
      fog: false,
    });
    this.scene.add(new THREE.Points(heroGeo, this.skyHeroStarsMaterial));
  }

  // --------------------------------------------------------------------------
  // 2. Continuous Romantic Meteor Shower (Glowing Tapered Tails + Star Heads)
  // --------------------------------------------------------------------------

  private buildMeteorShower(): void {
    const n = this.meteorPoolSize;
    // Each meteor tail is 1 elongated luminous triangle (2 base vertices at head, 1 tip at tail)
    this.meteorTailPositions = new Float32Array(n * 3 * 3);
    this.meteorTailColors = new Float32Array(n * 3 * 3);
    this.meteorTailAlphas = new Float32Array(n * 3);

    this.meteorHeadPositions = new Float32Array(n * 3);
    this.meteorHeadColors = new Float32Array(n * 3);
    this.meteorHeadSizes = new Float32Array(n);
    this.meteorHeadAlphas = new Float32Array(n);
    this.meteorHeadPhases = new Float32Array(n);

    for (let i = 0; i < n; i++) {
      this.meteors.push({
        active: false,
        progress: 0,
        duration: 1.4,
        // Stagger initial spawns so meteors are visibly streaking right away!
        nextSpawn: 0.4 + i * 0.95 + Math.random() * 0.8,
        start: new THREE.Vector3(),
        end: new THREE.Vector3(),
        tailLen: 0.26,
        width: 0.085,
        brightness: 0.9,
        color: new THREE.Color(1.0, 0.94, 0.8),
      });
      this.meteorHeadAlphas[i] = 0;
      this.meteorHeadPhases[i] = Math.random() * Math.PI * 2;
    }

    this.meteorTailGeo = new THREE.BufferGeometry();
    this.meteorTailGeo.setAttribute(
      'position',
      new THREE.BufferAttribute(this.meteorTailPositions, 3)
    );
    this.meteorTailGeo.setAttribute(
      'aColor',
      new THREE.BufferAttribute(this.meteorTailColors, 3)
    );
    this.meteorTailGeo.setAttribute(
      'aAlpha',
      new THREE.BufferAttribute(this.meteorTailAlphas, 1)
    );

    const tailMat = new THREE.ShaderMaterial({
      vertexShader: METEOR_TAIL_VERTEX,
      fragmentShader: METEOR_TAIL_FRAGMENT,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      fog: false,
    });
    const tailMesh = new THREE.Mesh(this.meteorTailGeo, tailMat);
    tailMesh.frustumCulled = false;
    this.scene.add(tailMesh);

    this.meteorHeadGeo = new THREE.BufferGeometry();
    this.meteorHeadGeo.setAttribute(
      'position',
      new THREE.BufferAttribute(this.meteorHeadPositions, 3)
    );
    this.meteorHeadGeo.setAttribute(
      'aColor',
      new THREE.BufferAttribute(this.meteorHeadColors, 3)
    );
    this.meteorHeadGeo.setAttribute(
      'aSize',
      new THREE.BufferAttribute(this.meteorHeadSizes, 1)
    );
    this.meteorHeadGeo.setAttribute(
      'aPhase',
      new THREE.BufferAttribute(this.meteorHeadPhases, 1)
    );
    this.meteorHeadGeo.setAttribute(
      'aAlpha',
      new THREE.BufferAttribute(this.meteorHeadAlphas, 1)
    );

    this.meteorHeadMaterial = new THREE.ShaderMaterial({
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
      fog: false,
    });
    const headPoints = new THREE.Points(
      this.meteorHeadGeo,
      this.meteorHeadMaterial
    );
    headPoints.frustumCulled = false;
    this.scene.add(headPoints);
  }

  private spawnMeteor(m: MeteorState): void {
    m.active = true;
    m.progress = 0;
    m.duration = 1.25 + Math.random() * 0.85;
    m.tailLen = 0.22 + Math.random() * 0.14;
    m.width = 0.055 + Math.random() * 0.045;
    m.brightness = 0.75 + Math.random() * 0.25;

    // Place meteors in the sky hemisphere opposite the current camera view so they are ALWAYS visible from any rotation!
    const viewAngle = this.yaw + Math.PI + (Math.random() - 0.5) * 1.65;
    const skyRadius = 22 + Math.random() * 14;
    const startY = 8.0 + Math.random() * 9.5;

    const sx = Math.sin(viewAngle) * skyRadius;
    const sz = Math.cos(viewAngle) * skyRadius;
    m.start.set(sx, startY, sz);

    // Parallel romantic diagonal radiant tangent across the sky
    const tangentX = Math.cos(viewAngle);
    const tangentZ = -Math.sin(viewAngle);
    const travel = 11 + Math.random() * 9;
    const drop = 5.5 + Math.random() * 4.5;

    m.end.set(
      sx + tangentX * travel,
      startY - drop,
      sz + tangentZ * travel
    );

    // Champagne-gold, starlight-ivory, or pale ice-blue tint
    const pick = Math.random();
    if (pick < 0.52) {
      m.color.setRGB(1.0, 0.93, 0.76);
    } else if (pick < 0.82) {
      m.color.setRGB(0.95, 0.98, 1.0);
    } else {
      m.color.setRGB(0.76, 0.9, 1.0);
    }
  }

  private triggerMeteorFlurry(elapsed: number, count: number): void {
    let scheduled = 0;
    for (let i = 0; i < this.meteors.length && scheduled < count; i++) {
      const m = this.meteors[i];
      if (!m.active) {
        m.nextSpawn = elapsed + scheduled * 0.26 + Math.random() * 0.15;
        scheduled++;
      }
    }
  }

  private updateMeteorShower(elapsed: number, dt: number): void {
    // Periodic romantic meteor shower flurry waves every 8–12 seconds
    if (elapsed >= this.nextMeteorFlurryTime) {
      this.triggerMeteorFlurry(elapsed, this.isMobile ? 4 : 6);
      this.nextMeteorFlurryTime = elapsed + 8.5 + Math.random() * 4.5;
    }

    for (let i = 0; i < this.meteors.length; i++) {
      const m = this.meteors[i];
      if (!m.active) {
        if (elapsed >= m.nextSpawn) {
          this.spawnMeteor(m);
        } else {
          this.clearMeteorSlot(i);
          continue;
        }
      }

      m.progress += dt / m.duration;
      if (m.progress >= 1) {
        m.active = false;
        // Continuous gentle rhythm so 2–4 meteors are regularly gliding across the sky
        m.nextSpawn = elapsed + 1.2 + Math.random() * 3.8;
        this.clearMeteorSlot(i);
        continue;
      }

      const headT = m.progress;
      const tailT = Math.max(0, m.progress - m.tailLen);

      const hx = THREE.MathUtils.lerp(m.start.x, m.end.x, headT);
      const hy = THREE.MathUtils.lerp(m.start.y, m.end.y, headT);
      const hz = THREE.MathUtils.lerp(m.start.z, m.end.z, headT);

      const tx = THREE.MathUtils.lerp(m.start.x, m.end.x, tailT);
      const ty = THREE.MathUtils.lerp(m.start.y, m.end.y, tailT);
      const tz = THREE.MathUtils.lerp(m.start.z, m.end.z, tailT);

      // Billboarded perpendicular width vector so the glowing tail always faces the camera
      this.tempDir.set(hx - tx, hy - ty, hz - tz);
      if (this.tempDir.lengthSq() < 1e-6) {
        this.clearMeteorSlot(i);
        continue;
      }
      this.tempDir.normalize();
      this.tempCamDir
        .set(
          this.camera.position.x - hx,
          this.camera.position.y - hy,
          this.camera.position.z - hz
        )
        .normalize();
      this.tempSide.crossVectors(this.tempDir, this.tempCamDir).normalize();

      const fade = Math.sin(m.progress * Math.PI);
      const headAlpha = fade * m.brightness;
      const hw = m.width * (0.65 + 0.35 * fade);

      const baseV = i * 3;
      const baseP = baseV * 3;

      // Vertex 0: head left
      this.meteorTailPositions[baseP] = hx + this.tempSide.x * hw;
      this.meteorTailPositions[baseP + 1] = hy + this.tempSide.y * hw;
      this.meteorTailPositions[baseP + 2] = hz + this.tempSide.z * hw;

      // Vertex 1: head right
      this.meteorTailPositions[baseP + 3] = hx - this.tempSide.x * hw;
      this.meteorTailPositions[baseP + 4] = hy - this.tempSide.y * hw;
      this.meteorTailPositions[baseP + 5] = hz - this.tempSide.z * hw;

      // Vertex 2: tapered tail tip
      this.meteorTailPositions[baseP + 6] = tx;
      this.meteorTailPositions[baseP + 7] = ty;
      this.meteorTailPositions[baseP + 8] = tz;

      for (let v = 0; v < 3; v++) {
        this.meteorTailColors[baseP + v * 3] = m.color.r;
        this.meteorTailColors[baseP + v * 3 + 1] = m.color.g;
        this.meteorTailColors[baseP + v * 3 + 2] = m.color.b;
      }
      this.meteorTailAlphas[baseV] = headAlpha * 0.92;
      this.meteorTailAlphas[baseV + 1] = headAlpha * 0.92;
      this.meteorTailAlphas[baseV + 2] = 0.0;

      // Brilliant 4-point star-flare head
      this.meteorHeadPositions[i * 3] = hx;
      this.meteorHeadPositions[i * 3 + 1] = hy;
      this.meteorHeadPositions[i * 3 + 2] = hz;
      this.meteorHeadColors[i * 3] = m.color.r;
      this.meteorHeadColors[i * 3 + 1] = m.color.g;
      this.meteorHeadColors[i * 3 + 2] = m.color.b;
      this.meteorHeadSizes[i] = 240 + 110 * m.brightness;
      this.meteorHeadAlphas[i] = headAlpha;
    }

    (
      this.meteorTailGeo.attributes.position as THREE.BufferAttribute
    ).needsUpdate = true;
    (
      this.meteorTailGeo.attributes.aColor as THREE.BufferAttribute
    ).needsUpdate = true;
    (
      this.meteorTailGeo.attributes.aAlpha as THREE.BufferAttribute
    ).needsUpdate = true;

    (
      this.meteorHeadGeo.attributes.position as THREE.BufferAttribute
    ).needsUpdate = true;
    (
      this.meteorHeadGeo.attributes.aColor as THREE.BufferAttribute
    ).needsUpdate = true;
    (
      this.meteorHeadGeo.attributes.aSize as THREE.BufferAttribute
    ).needsUpdate = true;
    (
      this.meteorHeadGeo.attributes.aAlpha as THREE.BufferAttribute
    ).needsUpdate = true;
  }

  private clearMeteorSlot(i: number): void {
    const baseV = i * 3;
    this.meteorTailAlphas[baseV] = 0;
    this.meteorTailAlphas[baseV + 1] = 0;
    this.meteorTailAlphas[baseV + 2] = 0;
    this.meteorHeadAlphas[i] = 0;
  }

  // --------------------------------------------------------------------------
  // 3. Fine-Art Starlight Particle Christmas Tree (With Sculpted Luminous Trunk)
  // --------------------------------------------------------------------------

  private buildLuminousTrunk(): void {
    const count = this.isMobile ? 420 : 720;
    const pos = new Float32Array(count * 3);
    const col = new Float32Array(count * 3);
    const size = new Float32Array(count);
    const phase = new Float32Array(count);
    const alpha = new Float32Array(count);

    for (let i = 0; i < count; i++) {
      const t = Math.random();
      const y = t * 2.25;
      const rootFlare = Math.pow(1 - t, 3.2) * 0.16;
      const maxR = 0.14 + (1 - t) * 0.11 + rootFlare;
      const r = maxR * (0.55 + 0.45 * Math.random());
      const angle = Math.random() * Math.PI * 2;
      const grain = 1 + 0.08 * Math.sin(angle * 7 + y * 2.2);

      pos[i * 3] = Math.cos(angle) * r * grain;
      pos[i * 3 + 1] = y;
      pos[i * 3 + 2] = Math.sin(angle) * r * grain;

      const bright = 0.65 + 0.35 * Math.random();
      col[i * 3] = 0.72 * bright;
      col[i * 3 + 1] = 0.48 * bright;
      col[i * 3 + 2] = 0.25 * bright;

      size[i] = 22 + Math.random() * 18;
      phase[i] = Math.random() * Math.PI * 2;
      alpha[i] =
        (0.55 + Math.random() * 0.35) * (1 - Math.max(0, (y - 1.0) / 1.35));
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
      const u = 1.0 - Math.sqrt(Math.random());
      const whorlIdx = Math.floor(u * whorls);
      const whorlU = (whorlIdx + Math.random() * 0.85) / whorls;
      const baseY = TREE_BASE_Y + whorlU * TREE_HEIGHT;

      const branchesInWhorl = Math.max(4, Math.round(11 - whorlU * 6));
      const branchIdx = Math.floor(Math.random() * branchesInWhorl);
      const baseAngle =
        whorlIdx * goldenAngle + (branchIdx / branchesInWhorl) * Math.PI * 2;

      const boughT = Math.pow(Math.random(), 0.62);
      const maxBranchLen = (1 - whorlU * 0.93) * TREE_BASE_RADIUS;
      const r = boughT * maxBranchLen;

      const droop =
        -Math.sin(boughT * Math.PI) * 0.24 * (1 - whorlU * 0.6) +
        boughT * boughT * 0.1 * (1 - whorlU * 0.5);

      const fanAngle =
        baseAngle + (Math.random() - 0.5) * (0.28 + boughT * 0.22);
      const needleSpreadY = (Math.random() - 0.5) * 0.14 * (1 - whorlU * 0.5);

      pos[i * 3] = Math.cos(fanAngle) * r;
      pos[i * 3 + 1] = baseY + droop + needleSpreadY;
      pos[i * 3 + 2] = Math.sin(fanAngle) * r;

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
    const count = this.isMobile ? 820 : 1450;
    const pos = new Float32Array(count * 3);
    const col = new Float32Array(count * 3);
    const size = new Float32Array(count);
    const phase = new Float32Array(count);
    const alpha = new Float32Array(count);

    const turns = 5.0;
    for (let i = 0; i < count; i++) {
      const t = 1.0 - Math.pow(1.0 - i / (count - 1), 0.72);
      const y = TREE_BASE_Y + 0.08 + t * (TREE_HEIGHT - 0.18);
      const r = (1 - t * 0.93) * (TREE_BASE_RADIUS + 0.12);
      const theta = t * Math.PI * 2 * turns;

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
      alpha[i] =
        (0.46 + 0.34 * (1 - Math.abs(ribbonOffset) * 10)) * (1 - t * 0.42);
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
      const r =
        (1 - u * 0.92) *
        (TREE_BASE_RADIUS + 0.04) *
        (0.78 + Math.random() * 0.25);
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
    this.skyDustStarsMaterial.uniforms.uTime.value = elapsed;
    this.skyHeroStarsMaterial.uniforms.uTime.value = elapsed;
    this.meteorHeadMaterial.uniforms.uTime.value = elapsed;
    this.trunkMaterial.uniforms.uTime.value = elapsed;
    this.boughParticlesMaterial.uniforms.uTime.value = elapsed;
    this.ribbonMaterial.uniforms.uTime.value = elapsed;
    this.heroFlaresMaterial.uniforms.uTime.value = elapsed;
    this.reflectionMaterial.uniforms.uTime.value = elapsed;
    this.snowMaterial.uniforms.uTime.value = elapsed;
    this.burstMaterial.uniforms.uTime.value = elapsed;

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

    // Update continuous meteor shower after camera position is updated for clean billboarding
    this.updateMeteorShower(elapsed, dt);

    this.starGroup.rotation.y = elapsed * 0.42;
    const starPulse = 1.25 + 0.16 * Math.sin(elapsed * 2.2);
    this.starHalo.scale.set(starPulse, starPulse, 1);

    for (let i = 0; i < this.authorOrnaments.length; i++) {
      const node = this.authorOrnaments[i];
      node.group.position.y =
        node.basePos.y + Math.sin(elapsed * 1.4 + node.swayPhase) * 0.028;
      node.cardMesh.rotation.set(
        0,
        this.yaw,
        Math.sin(elapsed * 1.1 + node.swayPhase) * 0.05
      );
      if (!node.isRead) {
        const pulse = 0.56 + 0.14 * Math.sin(elapsed * 2.6 + node.swayPhase);
        node.haloSprite.scale.set(pulse, pulse, 1);
        node.haloSprite.material.opacity =
          0.36 + 0.18 * Math.sin(elapsed * 2.6 + node.swayPhase);
      } else {
        node.haloSprite.scale.set(0.44, 0.44, 1);
        node.haloSprite.material.opacity = 0.22;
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
      (
        this.burstGeo.attributes.position as THREE.BufferAttribute
      ).needsUpdate = true;
      (
        this.burstGeo.attributes.aColor as THREE.BufferAttribute
      ).needsUpdate = true;
      (
        this.burstGeo.attributes.aSize as THREE.BufferAttribute
      ).needsUpdate = true;
      (
        this.burstGeo.attributes.aAlpha as THREE.BufferAttribute
      ).needsUpdate = true;
    }

    this.renderer.render(this.scene, this.camera);
  };

  private syncViewportUniforms(): void {
    const mats = [
      this.skyDustStarsMaterial,
      this.skyHeroStarsMaterial,
      this.meteorHeadMaterial,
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
