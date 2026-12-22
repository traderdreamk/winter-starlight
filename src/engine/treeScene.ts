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
  knotSprite?: THREE.Sprite;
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
// Custom GLSL Shaders (Cinematic Chiaroscuro, Ignition Wave, Feathered Meteors)
// ============================================================================

const SKY_DOME_VERTEX = /* glsl */ `
  varying vec3 vWorldDir;
  void main() {
    vWorldDir = normalize(position);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

/** Seamless 3D procedural midnight sky + luminous Milky Way stardust veil */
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

    float up = clamp(dir.y * 0.85 + 0.18, 0.0, 1.0);
    vec3 col = mix(uHorizonColor, uZenithColor, pow(up, 0.68));

    // Seamless diagonal Milky Way river sweeping across the night sky
    float galacticCoord = dir.y * 0.78 - dir.x * 0.48 + dir.z * 0.22 - 0.14;
    float bandCore = exp(-pow(galacticCoord * 3.4, 2.0));
    float bandWide = exp(-pow(galacticCoord * 1.65, 2.0));

    float aboveHorizon = smoothstep(-0.18, 0.14, dir.y);
    vec3 drift = vec3(uTime * 0.005, 0.0, -uTime * 0.003);
    float n1 = fbm3(dir * 3.4 + drift);
    float n2 = fbm3(dir * 6.8 - drift * 1.4);

    float dustLane = smoothstep(0.32, 0.68, n2);
    float milkyWay = (bandWide * 0.44 + bandCore * 0.82) * n1 * (0.55 + 0.45 * dustLane) * aboveHorizon;

    col += uNebulaCool * milkyWay * 0.30;
    col += uNebulaColor * bandCore * pow(n1, 1.35) * aboveHorizon * 0.24;

    float horizonGlow = exp(-pow((dir.y + 0.02) * 5.2, 2.0));
    col += mix(uNebulaCool, uNebulaColor, 0.45) * horizonGlow * 0.14;

    gl_FragColor = vec4(col, 1.0);
  }
`;

/** Standard starlight vertex shader (sky stars, bursts, reflections) */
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

/**
 * Tree-specific vertex shader with:
 * 1) Root-to-crown golden ignition wave (uIgnition: 0 -> 1)
 * 2) Progressive emotional warmth boost as each card is read (uWarmth: 0 -> 1)
 */
const TREE_IGNITION_VERTEX_SHADER = /* glsl */ `
  attribute float aSize;
  attribute float aPhase;
  attribute float aAlpha;
  attribute vec3 aColor;

  uniform float uTime;
  uniform float uPixelRatio;
  uniform float uViewportHeight;
  uniform float uSizeScale;
  uniform float uSwayAmp;
  uniform float uIgnition;
  uniform float uWarmth;

  varying vec3 vColor;
  varying float vAlpha;

  void main() {
    vec3 pos = position;
    if (uSwayAmp > 0.0) {
      float sway = sin(uTime * 0.65 + aPhase * 0.5 + pos.y * 0.55) * uSwayAmp;
      pos.x += sway;
    }

    // Normalized height along tree (0 at roots -> 1 at crown)
    float normY = clamp(pos.y / 6.35, 0.0, 1.0);
    // Ignition wave front sweeps upward from -0.15 to 1.25
    float waveFront = uIgnition * 1.38 - 0.14;
    float litMask = smoothstep(waveFront + 0.16, waveFront - 0.06, normY);
    float waveHighlight = exp(-pow((normY - waveFront) * 9.5, 2.0)) * step(0.01, uIgnition) * step(uIgnition, 0.99);

    // Progressive illumination: intimate 72% glow at 0/5 -> radiant 108% at 5/5
    float warmthGain = 0.72 + uWarmth * 0.36;
    float twinkle = 0.72 + 0.28 * sin(uTime * 2.25 + aPhase);

    // Subtle warm golden tint lift as more cards are read + brilliant wave-front flash
    vec3 warmGold = vec3(1.0, 0.92, 0.72);
    vColor = mix(aColor, warmGold, uWarmth * 0.18 + waveHighlight * 0.68);
    vAlpha = aAlpha * twinkle * warmthGain * (0.14 + 0.86 * litMask) + waveHighlight * 0.55;

    vec4 mvPosition = modelViewMatrix * vec4(pos, 1.0);
    float dist = max(1.5, -mvPosition.z);
    float heightFactor = max(620.0, uViewportHeight) * 0.0012;
    float sizeBoost = (1.0 + uWarmth * 0.14 + waveHighlight * 0.55);
    gl_PointSize = clamp((aSize * sizeBoost * heightFactor * uPixelRatio * uSizeScale) / dist, 1.8, 36.0);
    gl_Position = projectionMatrix * mvPosition;
  }
`;

/** Crisp fine needle / champagne dust bokeh */
const FINE_SPARK_FRAGMENT = /* glsl */ `
  varying vec3 vColor;
  varying float vAlpha;

  void main() {
    vec2 uv = gl_PointCoord - vec2(0.5);
    float d = length(uv);
    if (d > 0.5) discard;

    float pinpoint = smoothstep(0.28, 0.02, d);
    float glow = pow(smoothstep(0.5, 0.04, d), 2.2) * 0.56;
    vec3 col = mix(vColor, vec3(1.0, 0.98, 0.93), pinpoint * 0.62);
    float alpha = (pinpoint * 0.95 + glow) * vAlpha;

    gl_FragColor = vec4(col, min(1.0, alpha));
  }
`;

/** Photographic 4-point optical diffraction star-flare */
const STAR_FLARE_FRAGMENT = /* glsl */ `
  varying vec3 vColor;
  varying float vAlpha;

  void main() {
    vec2 uv = gl_PointCoord - vec2(0.5);
    float d = length(uv);
    if (d > 0.5) discard;

    float core = smoothstep(0.18, 0.0, d);
    float halo = pow(smoothstep(0.48, 0.04, d), 2.7) * 0.52;
    float rayH = exp(-abs(uv.y) * 26.0) * exp(-abs(uv.x) * 6.0);
    float rayV = exp(-abs(uv.x) * 26.0) * exp(-abs(uv.y) * 6.0);
    float flare = (rayH + rayV) * 0.8;

    vec3 col = mix(vColor, vec3(1.0, 0.99, 0.96), clamp(core + flare * 0.55, 0.0, 1.0));
    float alpha = clamp(core + halo + flare, 0.0, 1.0) * vAlpha;

    gl_FragColor = vec4(col, alpha);
  }
`;

/** Ultra-soft 35mm cinema-lens out-of-focus foreground bokeh orb */
const SOFT_BOKEH_FRAGMENT = /* glsl */ `
  varying vec3 vColor;
  varying float vAlpha;

  void main() {
    vec2 uv = gl_PointCoord - vec2(0.5);
    float d = length(uv);
    if (d > 0.5) discard;

    // Creamy anamorphic lens disc with delicate bright edge ring
    float disc = smoothstep(0.5, 0.24, d);
    float rim = exp(-pow((d - 0.34) * 10.0, 2.0)) * 0.22;
    float alpha = (disc * 0.72 + rim) * vAlpha;
    gl_FragColor = vec4(vColor, alpha);
  }
`;

/** Silky gossamer feathered meteor tail shader (zero hard stick edges) */
const METEOR_TAIL_VERTEX = /* glsl */ `
  attribute vec3 aColor;
  attribute float aAlpha;
  attribute vec2 aUv;
  varying vec3 vColor;
  varying float vAlpha;
  varying vec2 vUv;

  void main() {
    vColor = aColor;
    vAlpha = aAlpha;
    vUv = aUv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const METEOR_TAIL_FRAGMENT = /* glsl */ `
  varying vec3 vColor;
  varying float vAlpha;
  varying vec2 vUv;

  void main() {
    // vUv.x: 0.0 at tail tip -> 1.0 at luminous head
    // vUv.y: 0.0..1.0 across perpendicular ribbon width
    float along = pow(clamp(vUv.x, 0.0, 1.0), 2.35);
    // Width naturally narrows toward the tail tip
    float centeredY = (vUv.y - 0.5) * 2.0;
    float coreLine = exp(-pow(centeredY * 3.8, 2.0));
    float softAura = exp(-pow(centeredY * 1.75, 2.0)) * 0.38;

    float intensity = (coreLine + softAura) * along;
    vec3 col = mix(vColor, vec3(1.0, 0.99, 0.96), coreLine * along * 0.65);
    gl_FragColor = vec4(col, intensity * vAlpha);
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
    vAlpha = (0.30 + 0.28 * sin(uTime * 1.1 + aPhase)) * edgeFade;

    vec4 mvPosition = modelViewMatrix * vec4(pos, 1.0);
    float dist = max(2.0, -mvPosition.z);
    float heightFactor = max(620.0, uViewportHeight) * 0.0011;
    gl_PointSize = clamp((aSize * heightFactor * uPixelRatio) / dist, 1.6, 13.0);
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
    grad.addColorStop(0, 'rgba(255, 248, 230, 0.96)');
    grad.addColorStop(0.24, 'rgba(246, 218, 162, 0.52)');
    grad.addColorStop(0.58, 'rgba(228, 184, 112, 0.14)');
    grad.addColorStop(1, 'rgba(228, 184, 112, 0.0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

/**
 * Silky painterly mirror-water golden reflection mist (NO harsh geometric radar rings!)
 */
function createFloorGlowTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const cx = size / 2;
    const grad = ctx.createRadialGradient(cx, cx, 4, cx, cx, cx);
    grad.addColorStop(0, 'rgba(255, 224, 164, 0.34)');
    grad.addColorStop(0.22, 'rgba(232, 188, 122, 0.16)');
    grad.addColorStop(0.52, 'rgba(166, 140, 108, 0.055)');
    grad.addColorStop(0.82, 'rgba(72, 86, 124, 0.015)');
    grad.addColorStop(1, 'rgba(8, 10, 18, 0.0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

/**
 * Translucent smoked-glass & champagne-gold starlight talisman charm.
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

    // Delicate golden hanging eyelet
    ctx.strokeStyle = 'rgba(246, 222, 168, 0.88)';
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.arc(cx, topY - 9, 8.5, 0, Math.PI * 2);
    ctx.stroke();

    // Soft outer warm rim glow
    ctx.save();
    ctx.shadowColor = accentHex;
    ctx.shadowBlur = 18;
    tracePlaque(0);
    const bodyGrad = ctx.createLinearGradient(0, topY, 0, botY);
    bodyGrad.addColorStop(0, 'rgba(18, 22, 36, 0.72)');
    bodyGrad.addColorStop(0.5, 'rgba(12, 16, 28, 0.62)');
    bodyGrad.addColorStop(1, 'rgba(24, 20, 30, 0.74)');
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
      88
    );
    innerGlow.addColorStop(0, 'rgba(255, 232, 180, 0.38)');
    innerGlow.addColorStop(0.45, 'rgba(232, 194, 128, 0.14)');
    innerGlow.addColorStop(1, 'rgba(232, 194, 128, 0.0)');
    ctx.fillStyle = innerGlow;
    ctx.fillRect(0, 0, w, h);

    // Subtle glass sheen
    const sheen = ctx.createLinearGradient(padX, topY, w - padX, botY);
    sheen.addColorStop(0, 'rgba(255, 250, 240, 0.15)');
    sheen.addColorStop(0.32, 'rgba(255, 250, 240, 0.03)');
    sheen.addColorStop(0.55, 'rgba(255, 250, 240, 0.0)');
    sheen.addColorStop(1, 'rgba(255, 240, 210, 0.08)');
    ctx.fillStyle = sheen;
    ctx.fillRect(0, 0, w, h);
    ctx.restore();

    // Hairline metallic champagne-gold frames
    tracePlaque(0);
    ctx.strokeStyle = 'rgba(244, 214, 156, 0.9)';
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
    ctx.fillStyle = '#fff4da';
    ctx.font = '400 32px Georgia, serif';
    ctx.textAlign = 'center';
    ctx.fillText('✦', cx, topY + 64);
    ctx.restore();

    ctx.strokeStyle = 'rgba(244, 214, 156, 0.45)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(cx - 22, topY + 86);
    ctx.lineTo(cx + 22, topY + 86);
    ctx.stroke();

    ctx.save();
    ctx.shadowColor = 'rgba(244, 206, 138, 0.58)';
    ctx.shadowBlur = 8;
    ctx.fillStyle = '#f8e4bc';
    ctx.font = '400 42px Georgia, "Times New Roman", serif';
    ctx.textAlign = 'center';
    ctx.fillText(numberLabel, cx, topY + 138);
    ctx.restore();

    ctx.fillStyle = 'rgba(244, 214, 156, 0.68)';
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
  private bokehMaterial!: THREE.ShaderMaterial;
  private burstMaterial!: THREE.ShaderMaterial;
  private starMaterial!: THREE.MeshBasicMaterial;
  private starHalo!: THREE.Sprite;
  private floorMesh!: THREE.Mesh;

  // Volumetric warm candlelight inner-core glow sprites
  private innerCoreSprites: { sprite: THREE.Sprite; baseScale: number; baseOpacity: number; phase: number }[] = [];

  // Lighting ritual & progressive emotional illumination state
  private ignitionActive = false;
  private ignitionProgress = 0.0;
  private ignitionCrownBurstFired = false;
  private warmthProgress = 0.0;
  private targetWarmthProgress = 0.0;
  private totalAuthorCardCount = 5;

  // Continuous GPU Meteor Shower (feathered gossamer quads + 4-point star heads)
  private meteorPoolSize = 10;
  private meteors: MeteorState[] = [];
  private meteorTailGeo!: THREE.BufferGeometry;
  private meteorTailPositions!: Float32Array;
  private meteorTailColors!: Float32Array;
  private meteorTailAlphas!: Float32Array;
  private meteorTailUvs!: Float32Array;
  private meteorHeadGeo!: THREE.BufferGeometry;
  private meteorHeadPositions!: Float32Array;
  private meteorHeadColors!: Float32Array;
  private meteorHeadSizes!: Float32Array;
  private meteorHeadAlphas!: Float32Array;
  private meteorHeadPhases!: Float32Array;
  private meteorHeadMaterial!: THREE.ShaderMaterial;
  private nextMeteorFlurryTime = 11.0;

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
  private sharedCardGeo = new THREE.PlaneGeometry(0.25, 0.33);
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
  private autoRotateSpeed = 0.105;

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
    this.meteorPoolSize = this.isMobile ? 7 : 10;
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
    // Short, anchored filament (never pokes into empty sky)
    this.sharedThreadGeo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(0, 0.145, 0),
      new THREE.Vector3(0, 0.255, 0),
    ]);

    // Persistent luminous starry winter sky + seamless Milky Way + feathered meteor shower
    this.buildStarryNightSky();
    this.buildMeteorShower();

    this.scene.add(this.treeGroup);
    this.treeGroup.add(this.ornamentGroup);

    // Fine-art starlight tree with volumetric warm candlelight core & sweeping boughs
    this.buildInnerCandlelightCore();
    this.buildLuminousTrunk();
    this.buildSweepingBoughParticles();
    this.buildSpunGoldRibbon();
    this.buildHeroStarFlares();
    this.buildTreeTopStar();
    this.buildFloorAndReflection();
    this.buildSnowfall();
    this.buildForegroundBokeh();
    this.buildBurstPool();

    this.totalAuthorCardCount = Math.max(1, cards.length);
    this.targetWarmthProgress = Math.min(
      1,
      readCardIds.length / this.totalAuthorCardCount
    );
    this.warmthProgress = this.targetWarmthProgress;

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
    // Keep tree softly glowing during opening letter behind the veil
    this.ignitionProgress = 0.15;
    this.ignitionActive = false;
  }

  /**
   * Lighting Ritual: sweeps a wave of golden candlelight from roots to crown star,
   * blooming the star and launching a sky-framing welcome meteor wave.
   */
  public enterTreeMode(): void {
    const wasIntro = this.mode === 'intro';
    this.mode = 'tree';
    this.targetDistance = this.getIdealTreeDistance();
    this.targetPitch = 0.08;
    this.lookAtTarget.set(0, 3.22, 0);

    if (wasIntro) {
      this.ignitionProgress = 0.02;
      this.ignitionActive = true;
      this.ignitionCrownBurstFired = false;
    } else {
      this.ignitionProgress = 1.0;
      this.ignitionActive = false;
    }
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

    // Sync inner candlelight core tint with theme
    this.innerCoreSprites.forEach((c) => {
      c.sprite.material.color.setRGB(
        this.theme.treeWarmRgb[0],
        this.theme.treeWarmRgb[1],
        this.theme.treeWarmRgb[2]
      );
    });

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
      if (node.knotSprite) {
        node.knotSprite.material.color.setHex(this.theme.unreadOrnamentHex);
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
    const prevCount = Math.round(
      this.targetWarmthProgress * this.totalAuthorCardCount
    );
    this.targetWarmthProgress = Math.min(
      1,
      readCardIds.length / Math.max(1, this.totalAuthorCardCount)
    );

    this.authorOrnaments.forEach((node) => {
      const wasRead = node.isRead;
      node.isRead = readSet.has(node.id);
      node.haloSprite.material.color.setHex(
        node.isRead ? this.theme.readOrnamentHex : this.theme.unreadOrnamentHex
      );
      // Celebrate newly illuminated card with a gentle golden sparkle around it
      if (!wasRead && node.isRead && readCardIds.length > prevCount) {
        this.spawnBurstAt(node.basePos, 28, 'wish');
      }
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
      if (node.knotSprite) {
        node.knotSprite.material.dispose();
      }
      node.haloSprite.material.dispose();
    });
    this.authorOrnaments = [];
    this.totalAuthorCardCount = Math.max(1, cards.length);

    const readSet = new Set(readCardIds);
    const goldenAngle = 2.399963229728653;
    const count = cards.length;

    cards.forEach((card, index) => {
      const t = count <= 1 ? 0.5 : index / (count - 1);
      const y = TREE_BASE_Y + 0.78 + t * 3.1;
      const u = (y - TREE_BASE_Y) / TREE_HEIGHT;
      // Tucked harmoniously into the outer bough tips
      const radius = (1 - u * 0.88) * TREE_BASE_RADIUS + 0.08;
      const theta = index * goldenAngle + 0.35;

      const x = Math.sin(theta) * radius;
      const z = Math.cos(theta) * radius;

      const group = new THREE.Group();
      group.position.set(x, y, z);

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

      // Short, anchored champagne-gold filament (0.145 -> 0.255)
      const threadMat = new THREE.LineBasicMaterial({
        color: this.theme.unreadOrnamentHex,
        transparent: true,
        opacity: 0.42,
        blending: THREE.AdditiveBlending,
      });
      const threadLine = new THREE.Line(this.sharedThreadGeo, threadMat);
      group.add(threadLine);

      // Luminous golden star-knot anchoring the filament visibly to the bough
      const knotMat = new THREE.SpriteMaterial({
        map: this.glowTexture,
        color: this.theme.unreadOrnamentHex,
        transparent: true,
        opacity: 0.88,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const knotSprite = new THREE.Sprite(knotMat);
      knotSprite.position.set(0, 0.255, 0);
      knotSprite.scale.set(0.14, 0.14, 1);
      group.add(knotSprite);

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
      haloSprite.scale.set(0.56, 0.56, 1);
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
        knotSprite,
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
      const radius = (1 - u * 0.88) * TREE_BASE_RADIUS + 0.2;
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

    const dustCount = this.isMobile ? 760 : 1450;
    const pos = new Float32Array(dustCount * 3);
    const col = new Float32Array(dustCount * 3);
    const size = new Float32Array(dustCount);
    const phase = new Float32Array(dustCount);
    const alpha = new Float32Array(dustCount);

    for (let i = 0; i < dustCount; i++) {
      const r = 28 + Math.random() * 16;
      const theta = Math.random() * Math.PI * 2;

      let yNorm: number;
      if (i < dustCount * 0.45) {
        const xApprox = Math.cos(theta);
        const zApprox = Math.sin(theta);
        const targetY = (0.14 + xApprox * 0.48 - zApprox * 0.22) / 0.78;
        yNorm = Math.max(
          -0.08,
          Math.min(0.98, targetY + (Math.random() - 0.5) * 0.38)
        );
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
  // 2. Feathered Gossamer Meteor Shower (Framing the Sky Flanks Respectfully)
  // --------------------------------------------------------------------------

  private buildMeteorShower(): void {
    const n = this.meteorPoolSize;
    // 2 triangles (6 vertices) per meteor for silky UV-feathered atmospheric glow ribbon
    this.meteorTailPositions = new Float32Array(n * 6 * 3);
    this.meteorTailColors = new Float32Array(n * 6 * 3);
    this.meteorTailAlphas = new Float32Array(n * 6);
    this.meteorTailUvs = new Float32Array(n * 6 * 2);

    this.meteorHeadPositions = new Float32Array(n * 3);
    this.meteorHeadColors = new Float32Array(n * 3);
    this.meteorHeadSizes = new Float32Array(n);
    this.meteorHeadAlphas = new Float32Array(n);
    this.meteorHeadPhases = new Float32Array(n);

    for (let i = 0; i < n; i++) {
      this.meteors.push({
        active: false,
        progress: 0,
        duration: 1.65,
        nextSpawn: 0.8 + i * 1.15 + Math.random() * 0.9,
        start: new THREE.Vector3(),
        end: new THREE.Vector3(),
        tailLen: 0.28,
        width: 0.14,
        brightness: 0.82,
        color: new THREE.Color(1.0, 0.94, 0.8),
      });
      this.meteorHeadAlphas[i] = 0;
      this.meteorHeadPhases[i] = Math.random() * Math.PI * 2;

      // Static UVs for 2-triangle ribbon quad:
      // Tri 1: headL(1,0), headR(1,1), tailL(0,0)
      // Tri 2: headR(1,1), tailR(0,1), tailL(0,0)
      const uvBase = i * 12;
      this.meteorTailUvs[uvBase + 0] = 1;
      this.meteorTailUvs[uvBase + 1] = 0;
      this.meteorTailUvs[uvBase + 2] = 1;
      this.meteorTailUvs[uvBase + 3] = 1;
      this.meteorTailUvs[uvBase + 4] = 0;
      this.meteorTailUvs[uvBase + 5] = 0;

      this.meteorTailUvs[uvBase + 6] = 1;
      this.meteorTailUvs[uvBase + 7] = 1;
      this.meteorTailUvs[uvBase + 8] = 0;
      this.meteorTailUvs[uvBase + 9] = 1;
      this.meteorTailUvs[uvBase + 10] = 0;
      this.meteorTailUvs[uvBase + 11] = 0;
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
    this.meteorTailGeo.setAttribute(
      'aUv',
      new THREE.BufferAttribute(this.meteorTailUvs, 2)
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
    m.duration = 1.45 + Math.random() * 0.9;
    m.tailLen = 0.26 + Math.random() * 0.14;
    m.width = 0.11 + Math.random() * 0.06;
    m.brightness = 0.68 + Math.random() * 0.28;

    // Respect tree composition: spawn in LEFT or RIGHT upper negative space of the night sky
    // so meteors frame the tree gracefully without slashing across its crown!
    const flank = Math.random() < 0.5 ? -1 : 1;
    const flankAngle = flank * (0.34 + Math.random() * 0.58);
    const viewAngle = this.yaw + Math.PI + flankAngle;
    const skyRadius = 26 + Math.random() * 14;
    const startY = 8.4 + Math.random() * 8.5;

    const sx = Math.sin(viewAngle) * skyRadius;
    const sz = Math.cos(viewAngle) * skyRadius;
    m.start.set(sx, startY, sz);

    // Glide gently outward-downward along the flank so path stays in sky negative space
    const tangentX = Math.cos(viewAngle) * flank;
    const tangentZ = -Math.sin(viewAngle) * flank;
    const travel = 9.5 + Math.random() * 7.5;
    const drop = 5.2 + Math.random() * 4.2;

    m.end.set(sx + tangentX * travel, startY - drop, sz + tangentZ * travel);

    const pick = Math.random();
    if (pick < 0.55) {
      m.color.setRGB(1.0, 0.92, 0.74);
    } else if (pick < 0.85) {
      m.color.setRGB(0.94, 0.97, 1.0);
    } else {
      m.color.setRGB(0.76, 0.89, 1.0);
    }
  }

  private triggerMeteorFlurry(elapsed: number, count: number): void {
    let scheduled = 0;
    for (let i = 0; i < this.meteors.length && scheduled < count; i++) {
      const m = this.meteors[i];
      if (!m.active) {
        m.nextSpawn = elapsed + scheduled * 0.32 + Math.random() * 0.16;
        scheduled++;
      }
    }
  }

  private updateMeteorShower(elapsed: number, dt: number): void {
    if (elapsed >= this.nextMeteorFlurryTime) {
      this.triggerMeteorFlurry(elapsed, this.isMobile ? 3 : 5);
      this.nextMeteorFlurryTime = elapsed + 9.5 + Math.random() * 5.0;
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
        m.nextSpawn = elapsed + 1.6 + Math.random() * 4.2;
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
      const hwHead = m.width * (0.75 + 0.25 * fade);
      const hwTail = m.width * 0.25;

      const baseV = i * 6;
      const baseP = baseV * 3;

      const hLx = hx + this.tempSide.x * hwHead;
      const hLy = hy + this.tempSide.y * hwHead;
      const hLz = hz + this.tempSide.z * hwHead;
      const hRx = hx - this.tempSide.x * hwHead;
      const hRy = hy - this.tempSide.y * hwHead;
      const hRz = hz - this.tempSide.z * hwHead;

      const tLx = tx + this.tempSide.x * hwTail;
      const tLy = ty + this.tempSide.y * hwTail;
      const tLz = tz + this.tempSide.z * hwTail;
      const tRx = tx - this.tempSide.x * hwTail;
      const tRy = ty - this.tempSide.y * hwTail;
      const tRz = tz - this.tempSide.z * hwTail;

      // Tri 1: headL, headR, tailL
      this.meteorTailPositions[baseP + 0] = hLx;
      this.meteorTailPositions[baseP + 1] = hLy;
      this.meteorTailPositions[baseP + 2] = hLz;
      this.meteorTailPositions[baseP + 3] = hRx;
      this.meteorTailPositions[baseP + 4] = hRy;
      this.meteorTailPositions[baseP + 5] = hRz;
      this.meteorTailPositions[baseP + 6] = tLx;
      this.meteorTailPositions[baseP + 7] = tLy;
      this.meteorTailPositions[baseP + 8] = tLz;

      // Tri 2: headR, tailR, tailL
      this.meteorTailPositions[baseP + 9] = hRx;
      this.meteorTailPositions[baseP + 10] = hRy;
      this.meteorTailPositions[baseP + 11] = hRz;
      this.meteorTailPositions[baseP + 12] = tRx;
      this.meteorTailPositions[baseP + 13] = tRy;
      this.meteorTailPositions[baseP + 14] = tRz;
      this.meteorTailPositions[baseP + 15] = tLx;
      this.meteorTailPositions[baseP + 16] = tLy;
      this.meteorTailPositions[baseP + 17] = tLz;

      for (let v = 0; v < 6; v++) {
        this.meteorTailColors[baseP + v * 3] = m.color.r;
        this.meteorTailColors[baseP + v * 3 + 1] = m.color.g;
        this.meteorTailColors[baseP + v * 3 + 2] = m.color.b;
        this.meteorTailAlphas[baseV + v] = headAlpha;
      }

      // Delicate optical star-flare head
      this.meteorHeadPositions[i * 3] = hx;
      this.meteorHeadPositions[i * 3 + 1] = hy;
      this.meteorHeadPositions[i * 3 + 2] = hz;
      this.meteorHeadColors[i * 3] = m.color.r;
      this.meteorHeadColors[i * 3 + 1] = m.color.g;
      this.meteorHeadColors[i * 3 + 2] = m.color.b;
      this.meteorHeadSizes[i] = 220 + 95 * m.brightness;
      this.meteorHeadAlphas[i] = headAlpha * 0.92;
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
    const baseV = i * 6;
    for (let v = 0; v < 6; v++) {
      this.meteorTailAlphas[baseV + v] = 0;
    }
    this.meteorHeadAlphas[i] = 0;
  }

  // --------------------------------------------------------------------------
  // 3. Volumetric Warm Candlelight Core + Starlight Particle Christmas Tree
  // --------------------------------------------------------------------------

  private buildInnerCandlelightCore(): void {
    // Stacked soft warm-amber volumetric glow clouds inside the tree's spine
    // Creates luxury window-display warmth & contrast against the cool midnight starry sky
    const layers = [
      { y: 1.5, scale: 3.4, opacity: 0.16 },
      { y: 2.55, scale: 2.8, opacity: 0.18 },
      { y: 3.65, scale: 2.2, opacity: 0.16 },
      { y: 4.7, scale: 1.55, opacity: 0.14 },
      { y: 5.5, scale: 1.05, opacity: 0.12 },
    ];

    layers.forEach((layer, idx) => {
      const mat = new THREE.SpriteMaterial({
        map: this.glowTexture,
        color: new THREE.Color(
          this.theme.treeWarmRgb[0],
          this.theme.treeWarmRgb[1],
          this.theme.treeWarmRgb[2]
        ),
        transparent: true,
        opacity: layer.opacity,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const sprite = new THREE.Sprite(mat);
      sprite.position.set(0, layer.y, 0);
      sprite.scale.set(layer.scale, layer.scale * 1.15, 1);
      this.treeGroup.add(sprite);
      this.innerCoreSprites.push({
        sprite,
        baseScale: layer.scale,
        baseOpacity: layer.opacity,
        phase: idx * 1.15,
      });
    });
  }

  private buildLuminousTrunk(): void {
    const count = this.isMobile ? 440 : 760;
    const pos = new Float32Array(count * 3);
    const col = new Float32Array(count * 3);
    const size = new Float32Array(count);
    const phase = new Float32Array(count);
    const alpha = new Float32Array(count);

    for (let i = 0; i < count; i++) {
      const t = Math.random();
      const y = t * 2.25;
      const rootFlare = Math.pow(1 - t, 3.2) * 0.17;
      const maxR = 0.15 + (1 - t) * 0.11 + rootFlare;
      const r = maxR * (0.55 + 0.45 * Math.random());
      const angle = Math.random() * Math.PI * 2;
      const grain = 1 + 0.08 * Math.sin(angle * 7 + y * 2.2);

      pos[i * 3] = Math.cos(angle) * r * grain;
      pos[i * 3 + 1] = y;
      pos[i * 3 + 2] = Math.sin(angle) * r * grain;

      const bright = 0.72 + 0.35 * Math.random();
      col[i * 3] = 0.82 * bright;
      col[i * 3 + 1] = 0.56 * bright;
      col[i * 3 + 2] = 0.28 * bright;

      size[i] = 24 + Math.random() * 19;
      phase[i] = Math.random() * Math.PI * 2;
      alpha[i] =
        (0.62 + Math.random() * 0.35) * (1 - Math.max(0, (y - 1.0) / 1.35));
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
        uIgnition: { value: 0.15 },
        uWarmth: { value: 0.0 },
      },
      vertexShader: TREE_IGNITION_VERTEX_SHADER,
      fragmentShader: FINE_SPARK_FRAGMENT,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });

    this.treeGroup.add(new THREE.Points(geo, this.trunkMaterial));
  }

  private buildSweepingBoughParticles(): void {
    const count = this.isMobile ? 2900 : 5400;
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
      size[i] = 23 + Math.random() * 22 + boughT * 12;
      phase[i] = Math.random() * Math.PI * 2;
      alpha[i] = (0.42 + boughT * 0.42) * (0.85 + 0.15 * Math.random());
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
        uSizeScale: { value: this.isMobile ? 1.08 : 1.04 },
        uSwayAmp: { value: 0.014 },
        uIgnition: { value: 0.15 },
        uWarmth: { value: 0.0 },
      },
      vertexShader: TREE_IGNITION_VERTEX_SHADER,
      fragmentShader: FINE_SPARK_FRAGMENT,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });

    this.treeGroup.add(new THREE.Points(geo, this.boughParticlesMaterial));
  }

  private buildSpunGoldRibbon(): void {
    const count = this.isMobile ? 860 : 1550;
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

      size[i] = 22 + Math.random() * 20;
      phase[i] = t * 18 + Math.random() * 1.5;
      alpha[i] =
        (0.56 + 0.36 * (1 - Math.abs(ribbonOffset) * 10)) * (1 - t * 0.36);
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
        uSizeScale: { value: 1.04 },
        uSwayAmp: { value: 0.012 },
        uIgnition: { value: 0.15 },
        uWarmth: { value: 0.0 },
      },
      vertexShader: TREE_IGNITION_VERTEX_SHADER,
      fragmentShader: FINE_SPARK_FRAGMENT,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });

    this.treeGroup.add(new THREE.Points(geo, this.ribbonMaterial));
  }

  private buildHeroStarFlares(): void {
    const count = this.isMobile ? 105 : 165;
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
      size[i] = 74 + Math.random() * 58;
      phase[i] = Math.random() * Math.PI * 2;
      alpha[i] = 0.72 + Math.random() * 0.28;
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
        uSizeScale: { value: this.isMobile ? 1.08 : 1.05 },
        uSwayAmp: { value: 0.014 },
        uIgnition: { value: 0.15 },
        uWarmth: { value: 0.0 },
      },
      vertexShader: TREE_IGNITION_VERTEX_SHADER,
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
      // Richer warm champagne tips over deep velvet evergreen inner boughs
      const tip = Math.pow(this.boughTipFactor[i], 1.55);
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
      opacity: 0.85,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.starHalo = new THREE.Sprite(haloMat);
    this.starHalo.scale.set(1.4, 1.4, 1);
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
    const floorGeo = new THREE.PlaneGeometry(14.0, 14.0);
    const floorMat = new THREE.MeshBasicMaterial({
      map: this.floorTexture,
      transparent: true,
      opacity: 0.92,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.floorMesh = new THREE.Mesh(floorGeo, floorMat);
    this.floorMesh.rotation.x = -Math.PI / 2;
    this.floorMesh.position.y = -0.02;
    this.treeGroup.add(this.floorMesh);

    // Silky shimmering mirror-lake reflection particles beneath the tree
    const count = this.isMobile ? 220 : 420;
    const positions = new Float32Array(count * 3);
    const colors = new Float32Array(count * 3);
    const sizes = new Float32Array(count);
    const phases = new Float32Array(count);
    const alphas = new Float32Array(count);

    for (let i = 0; i < count; i++) {
      const u = Math.pow(Math.random(), 1.25);
      const y = -0.1 - u * 2.2;
      const r =
        (1 - u * 0.72) * TREE_BASE_RADIUS * (0.2 + Math.random() * 0.85);
      const theta = Math.random() * Math.PI * 2;

      positions[i * 3] = Math.cos(theta) * r;
      positions[i * 3 + 1] = y;
      positions[i * 3 + 2] = Math.sin(theta) * r;

      colors[i * 3] = this.theme.treeGoldRgb[0];
      colors[i * 3 + 1] = this.theme.treeGoldRgb[1];
      colors[i * 3 + 2] = this.theme.treeGoldRgb[2];

      sizes[i] = 24 + Math.random() * 26;
      phases[i] = Math.random() * Math.PI * 2;
      alphas[i] = (1 - u) * 0.34;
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
        uSwayAmp: { value: 0.025 },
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
    const count = this.isMobile ? 220 : 400;
    const positions = new Float32Array(count * 3);
    const sizes = new Float32Array(count);
    const phases = new Float32Array(count);
    const speeds = new Float32Array(count);
    const heightSpan = 13.5;

    for (let i = 0; i < count; i++) {
      positions[i * 3] = (Math.random() - 0.5) * 18;
      positions[i * 3 + 1] = Math.random() * heightSpan;
      positions[i * 3 + 2] = (Math.random() - 0.5) * 18;

      sizes[i] = 16 + Math.random() * 26;
      phases[i] = Math.random() * Math.PI * 2;
      speeds[i] = 0.2 + Math.random() * 0.32;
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

  /**
   * 35mm Cinema-Lens Foreground Bokeh Orbs (adds tactile photographic depth around the tree)
   */
  private buildForegroundBokeh(): void {
    const count = this.isMobile ? 16 : 26;
    const pos = new Float32Array(count * 3);
    const col = new Float32Array(count * 3);
    const size = new Float32Array(count);
    const phase = new Float32Array(count);
    const alpha = new Float32Array(count);

    for (let i = 0; i < count; i++) {
      const r = 4.2 + Math.random() * 4.8;
      const theta = Math.random() * Math.PI * 2;
      pos[i * 3] = Math.cos(theta) * r;
      pos[i * 3 + 1] = 0.6 + Math.random() * 6.8;
      pos[i * 3 + 2] = Math.sin(theta) * r;

      const warm = Math.random() < 0.72;
      col[i * 3] = warm ? 1.0 : 0.85;
      col[i * 3 + 1] = warm ? 0.88 : 0.92;
      col[i * 3 + 2] = warm ? 0.64 : 1.0;

      size[i] = 160 + Math.random() * 140;
      phase[i] = Math.random() * Math.PI * 2;
      alpha[i] = 0.045 + Math.random() * 0.065;
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('aColor', new THREE.BufferAttribute(col, 3));
    geo.setAttribute('aSize', new THREE.BufferAttribute(size, 1));
    geo.setAttribute('aPhase', new THREE.BufferAttribute(phase, 1));
    geo.setAttribute('aAlpha', new THREE.BufferAttribute(alpha, 1));

    this.bokehMaterial = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uPixelRatio: { value: this.currentDpr },
        uViewportHeight: { value: this.viewportHeight },
        uSizeScale: { value: 1.0 },
        uSwayAmp: { value: 0.14 },
      },
      vertexShader: STARLIGHT_VERTEX_SHADER,
      fragmentShader: SOFT_BOKEH_FRAGMENT,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });

    this.scene.add(new THREE.Points(geo, this.bokehMaterial));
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

    // Advance Root-to-Star Ignition Ritual
    if (this.ignitionActive) {
      this.ignitionProgress = Math.min(1.0, this.ignitionProgress + dt / 2.35);
      if (this.ignitionProgress >= 0.92 && !this.ignitionCrownBurstFired) {
        this.ignitionCrownBurstFired = true;
        this.spawnBurstAt(
          this.tempVec.set(0, TREE_TOP_Y + 0.18, 0),
          52,
          'wish'
        );
        this.triggerMeteorFlurry(elapsed, this.isMobile ? 4 : 6);
      }
      if (this.ignitionProgress >= 1.0) {
        this.ignitionActive = false;
      }
    }

    // Smoothly glide progressive card-reading warmth
    this.warmthProgress +=
      (this.targetWarmthProgress - this.warmthProgress) * (1 - Math.exp(-3.2 * dt));

    this.skyDomeMaterial.uniforms.uTime.value = elapsed;
    this.skyDustStarsMaterial.uniforms.uTime.value = elapsed;
    this.skyHeroStarsMaterial.uniforms.uTime.value = elapsed;
    this.meteorHeadMaterial.uniforms.uTime.value = elapsed;
    this.reflectionMaterial.uniforms.uTime.value = elapsed;
    this.snowMaterial.uniforms.uTime.value = elapsed;
    this.bokehMaterial.uniforms.uTime.value = elapsed;
    this.burstMaterial.uniforms.uTime.value = elapsed;

    const treeMats = [
      this.trunkMaterial,
      this.boughParticlesMaterial,
      this.ribbonMaterial,
      this.heroFlaresMaterial,
    ];
    for (const m of treeMats) {
      m.uniforms.uTime.value = elapsed;
      m.uniforms.uIgnition.value = this.ignitionProgress;
      m.uniforms.uWarmth.value = this.warmthProgress;
    }

    // Breathe volumetric warm candlelight core
    const coreGlowGain =
      (0.55 + 0.45 * this.ignitionProgress) * (0.76 + 0.42 * this.warmthProgress);
    for (const c of this.innerCoreSprites) {
      const breathe = 0.9 + 0.1 * Math.sin(elapsed * 1.45 + c.phase);
      c.sprite.material.opacity = c.baseOpacity * coreGlowGain * breathe;
      const sc = c.baseScale * (0.96 + 0.04 * breathe);
      c.sprite.scale.set(sc, sc * 1.15, 1);
    }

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

    this.updateMeteorShower(elapsed, dt);

    // Crown star lights up dramatically when ignition reaches top
    const starLit = 0.4 + 0.6 * Math.min(1, Math.max(0, (this.ignitionProgress - 0.72) / 0.28));
    this.starGroup.rotation.y = elapsed * 0.42;
    const starPulse =
      (1.22 + 0.16 * Math.sin(elapsed * 2.2)) *
      (0.85 + 0.25 * this.warmthProgress) *
      starLit;
    this.starHalo.scale.set(starPulse, starPulse, 1);
    this.starHalo.material.opacity = (0.72 + 0.22 * this.warmthProgress) * starLit;

    for (let i = 0; i < this.authorOrnaments.length; i++) {
      const node = this.authorOrnaments[i];
      node.group.position.y =
        node.basePos.y + Math.sin(elapsed * 1.4 + node.swayPhase) * 0.025;
      node.cardMesh.rotation.set(
        0,
        this.yaw,
        Math.sin(elapsed * 1.1 + node.swayPhase) * 0.045
      );
      if (!node.isRead) {
        const pulse = 0.54 + 0.14 * Math.sin(elapsed * 2.6 + node.swayPhase);
        node.haloSprite.scale.set(pulse, pulse, 1);
        node.haloSprite.material.opacity =
          0.34 + 0.18 * Math.sin(elapsed * 2.6 + node.swayPhase);
      } else {
        node.haloSprite.scale.set(0.42, 0.42, 1);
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
      this.bokehMaterial,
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
