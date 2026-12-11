import Phaser from 'phaser';
import { getAnimatedBackgroundRevision } from '../backgrounds/animation';

interface SharedTileEntry {
  canvas: HTMLCanvasElement;
  context: CanvasRenderingContext2D | null;
  pattern: Phaser.Renderer.WebGL.Wrappers.WebGLTextureWrapper | null;
  width: number;
  height: number;
  sourceImage: unknown;
  lastUploadedRevision: number;
  refCount: number;
}

interface InternalTileSpriteFields {
  renderer: Phaser.Renderer.WebGL.WebGLRenderer | Phaser.Renderer.Canvas.CanvasRenderer | null;
  canvas: HTMLCanvasElement;
  fillCanvas: HTMLCanvasElement | null;
  fillContext: CanvasRenderingContext2D | null;
  fillPattern: Phaser.Renderer.WebGL.Wrappers.WebGLTextureWrapper | CanvasPattern | null;
  potWidth: number;
  potHeight: number;
  dirty: boolean;
  displayTexture: Phaser.Textures.Texture;
  displayFrame: Phaser.Textures.Frame;
}

const sharedTilePools = new WeakMap<Phaser.Renderer.WebGL.WebGLRenderer, Map<string, SharedTileEntry>>();
const registeredGameCleanup = new WeakSet<Phaser.Game>();

function getSharedTilePool(
  renderer: Phaser.Renderer.WebGL.WebGLRenderer,
  game?: Phaser.Game | null,
): Map<string, SharedTileEntry> {
  let pool = sharedTilePools.get(renderer);
  if (!pool) {
    pool = new Map();
    sharedTilePools.set(renderer, pool);
  }
  if (game && !registeredGameCleanup.has(game)) {
    registeredGameCleanup.add(game);
    game.events?.once('destroy', () => {
      const existing = sharedTilePools.get(renderer);
      if (!existing) return;
      for (const entry of existing.values()) {
        if (entry.pattern) renderer.deleteTexture(entry.pattern);
        Phaser.Display.Canvas.CanvasPool.remove(entry.canvas);
      }
      existing.clear();
      sharedTilePools.delete(renderer);
    });
  }
  return pool;
}

function drawFrameToEntry(
  entry: SharedTileEntry,
  frame: Phaser.Textures.Frame,
  potWidth: number,
  potHeight: number,
  renderer: Phaser.Renderer.WebGL.WebGLRenderer,
  animatedRevision: number,
): void {
  const { canvas } = entry;
  if (canvas.width !== potWidth || canvas.height !== potHeight) {
    canvas.width = potWidth;
    canvas.height = potHeight;
  }
  const ctx = entry.context ?? canvas.getContext('2d', { willReadFrequently: false });
  entry.context = ctx;
  if (ctx) {
    ctx.clearRect(0, 0, potWidth, potHeight);
    ctx.drawImage(
      frame.source.image as CanvasImageSource,
      frame.cutX,
      frame.cutY,
      frame.cutWidth,
      frame.cutHeight,
      0,
      0,
      potWidth,
      potHeight,
    );
  }
  entry.pattern = renderer.canvasToTexture(canvas, entry.pattern ?? undefined);
  entry.width = potWidth;
  entry.height = potHeight;
  entry.sourceImage = frame.source.image;
  entry.lastUploadedRevision = animatedRevision;
}

function releaseSharedEntry(
  renderer: Phaser.Renderer.WebGL.WebGLRenderer | null | undefined,
  key: string | null | undefined,
): void {
  if (!renderer || !key) return;
  const pool = sharedTilePools.get(renderer);
  if (!pool) return;
  const entry = pool.get(key);
  if (!entry) return;
  entry.refCount -= 1;
  if (entry.refCount <= 0) {
    pool.delete(key);
    if (entry.pattern) {
      renderer.deleteTexture(entry.pattern);
      entry.pattern = null;
    }
    Phaser.Display.Canvas.CanvasPool.remove(entry.canvas);
  }
}

// Unit tests across backgrounds/scenes often stub `phaser` without `GameObjects.TileSprite`.
const BaseTileSprite = (
  (Phaser as unknown as { GameObjects?: { TileSprite?: typeof Phaser.GameObjects.TileSprite } })?.GameObjects?.TileSprite
  ?? (class {} as unknown as typeof Phaser.GameObjects.TileSprite)
);

/**
 * WebGL TileSprite that keeps its unused internal canvas at 1x1 and shares
 * power-of-two WebGL fillPattern textures across rooms using the same layer (F353).
 */
export class RoomTileSprite extends BaseTileSprite {
  // Declared without initializers so super() -> setFrame() -> updateTileTexture()
  // cannot have its state overwritten by TypeScript class field initialization.
  declare private roomTileReady?: boolean;
  declare private sharedTileKey?: string | null;
  declare private sharedTileRenderer?: Phaser.Renderer.WebGL.WebGLRenderer | null;

  constructor(
    scene: Phaser.Scene,
    x: number,
    y: number,
    width: number,
    height: number,
    textureKey: string,
    frameKey?: string | number,
  ) {
    super(scene, x, y, 1, 1, '__DEFAULT');
    const internal = this as unknown as InternalTileSpriteFields;
    if (internal.fillCanvas) {
      Phaser.Display.Canvas.CanvasPool.remove(internal.fillCanvas);
      internal.fillCanvas = null;
      internal.fillContext = null;
    }
    this.roomTileReady = true;
    this.sharedTileKey = null;
    this.sharedTileRenderer = null;
    this.setSize(width, height);
    this.setTexture(textureKey, frameKey);
  }

  // @private in Phaser's TileSprite.js (omitted from phaser.d.ts, so no `override`).
  updateTileTexture(): void {
    const internal = this as unknown as InternalTileSpriteFields;
    if (!this.roomTileReady || !internal.dirty || !internal.renderer) {
      return;
    }
    const renderer = internal.renderer as Phaser.Renderer.WebGL.WebGLRenderer;
    if (!renderer.gl) {
      return;
    }

    const frame = internal.displayFrame;
    const displayTexture = internal.displayTexture;
    if (!frame || !displayTexture || frame.source.isRenderTexture || frame.source.isGLTexture) {
      if (this.sharedTileKey) {
        releaseSharedEntry(this.sharedTileRenderer, this.sharedTileKey);
        this.sharedTileKey = null;
        this.sharedTileRenderer = null;
        internal.fillPattern = null;
      }
      this.updateCanvas();
      internal.dirty = false;
      return;
    }

    const poolKey = `${displayTexture.key}:${String(frame.name)}`;
    const pool = getSharedTilePool(renderer, this.scene?.sys?.game);
    const animatedRevision = getAnimatedBackgroundRevision(displayTexture);

    if (this.sharedTileKey && (this.sharedTileKey !== poolKey || this.sharedTileRenderer !== renderer)) {
      releaseSharedEntry(this.sharedTileRenderer, this.sharedTileKey);
      this.sharedTileKey = null;
      this.sharedTileRenderer = null;
    }

    let entry = pool.get(poolKey);
    if (!entry) {
      const holder = {} as SharedTileEntry;
      const canvas = Phaser.Display.Canvas.CanvasPool.create2D(holder, internal.potWidth, internal.potHeight);
      holder.canvas = canvas;
      holder.context = canvas.getContext('2d', { willReadFrequently: false });
      holder.pattern = null;
      holder.width = 0;
      holder.height = 0;
      holder.sourceImage = null;
      holder.lastUploadedRevision = -1;
      holder.refCount = 1;
      drawFrameToEntry(holder, frame, internal.potWidth, internal.potHeight, renderer, animatedRevision);
      pool.set(poolKey, holder);
      entry = holder;
    } else {
      if (this.sharedTileKey !== poolKey) {
        entry.refCount += 1;
      }
      const sourceChanged = entry.sourceImage !== frame.source.image
        || entry.width !== internal.potWidth
        || entry.height !== internal.potHeight;
      const animatedRefresh = animatedRevision > 0 && entry.lastUploadedRevision !== animatedRevision;
      if (sourceChanged || animatedRefresh) {
        drawFrameToEntry(entry, frame, internal.potWidth, internal.potHeight, renderer, animatedRevision);
      }
    }

    this.sharedTileKey = poolKey;
    this.sharedTileRenderer = renderer;
    internal.fillPattern = entry.pattern;
    this.updateCanvas();
    internal.dirty = false;
  }

  // @private in Phaser's TileSprite.js (omitted from phaser.d.ts, so no `override`).
  updateCanvas(): void {
    const internal = this as unknown as InternalTileSpriteFields;
    // TileSprite.setFrame sets canvas.width = 0; keep it at 1x1 so WebGL context restore
    // never attempts to upload a 0x1 canvas texture while avoiding room/screen-sized allocations.
    if (internal.canvas && (internal.canvas.width !== 1 || internal.canvas.height !== 1)) {
      internal.canvas.width = 1;
      internal.canvas.height = 1;
    }
    if (this.frame && (this.frame.width !== this.width || this.frame.height !== this.height)) {
      this.frame.setSize(this.width, this.height);
      this.updateDisplayOrigin();
    }
    internal.dirty = false;
  }

  protected override preDestroy(): void {
    releaseSharedEntry(this.sharedTileRenderer, this.sharedTileKey);
    this.sharedTileKey = null;
    this.sharedTileRenderer = null;
    // Clear fillPattern before super.preDestroy() so Phaser does not delete the shared GPU texture.
    (this as unknown as InternalTileSpriteFields).fillPattern = null;
    super.preDestroy();
  }
}

function canUseSharedWebglTileSprite(scene: Phaser.Scene): boolean {
  const renderer = scene.sys?.renderer as { gl?: unknown } | undefined;
  return Boolean(
    renderer?.gl
    && typeof scene.add?.existing === 'function'
    && typeof scene.sys?.textures?.exists === 'function'
    && scene.sys.textures.exists('__DEFAULT'),
  );
}

/**
 * Creates a TileSprite backed by a shared WebGL fillPattern pool when running in WebGL,
 * falling back to Phaser's standard scene.add.tileSprite in Canvas mode or mock test scenes.
 */
export function createRoomTileSprite(
  scene: Phaser.Scene,
  x: number,
  y: number,
  width: number,
  height: number,
  textureKey: string,
  frameKey?: string | number,
): Phaser.GameObjects.TileSprite {
  if (!canUseSharedWebglTileSprite(scene)) {
    return frameKey === undefined
      ? scene.add.tileSprite(x, y, width, height, textureKey)
      : scene.add.tileSprite(x, y, width, height, textureKey, frameKey);
  }
  const sprite = new RoomTileSprite(scene, x, y, width, height, textureKey, frameKey);
  scene.add.existing(sprite);
  return sprite;
}
