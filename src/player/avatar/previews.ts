import { assetUrl } from '../../assets/assetUrl';
import type { PlayerAvatarId } from './model';
import { loadCryptopunkHeadPreviewUrl } from '../../avatars/headPreview';
import { parseCryptopunkAvatarId } from '../../avatars/model';
import { DEFAULT_PLAYER_AVATAR_ID, getRegisteredPlayerAvatarPack } from './registry';

interface AtlasFrameRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

interface AtlasFrameSize {
  w: number;
  h: number;
}

interface AtlasFrameEntry {
  frame: AtlasFrameRect;
  trimmed?: boolean;
  spriteSourceSize?: AtlasFrameRect;
  sourceSize?: AtlasFrameSize;
}

interface TextureAtlasJson {
  frames: Record<string, AtlasFrameEntry>;
}

export function resolveAvatarPreviewDrawGeometry(entry: AtlasFrameEntry): {
  canvasWidth: number;
  canvasHeight: number;
  destX: number;
  destY: number;
} {
  const canvasWidth = entry.sourceSize?.w ?? entry.frame.w;
  const canvasHeight = entry.sourceSize?.h ?? entry.frame.h;
  const destX = entry.spriteSourceSize?.x ?? 0;
  const destY = entry.spriteSourceSize?.y ?? 0;
  return { canvasWidth, canvasHeight, destX, destY };
}

const avatarPreviewCache = new Map<PlayerAvatarId, Promise<string | null>>();

export function createPlayerAvatarPreviewDataUrl(
  avatarId: PlayerAvatarId | null | undefined,
): Promise<string | null> {
  const requestedAvatarId = avatarId ?? '';
  const punkId = parseCryptopunkAvatarId(requestedAvatarId);
  const resolvedAvatarId = getRegisteredPlayerAvatarPack(requestedAvatarId) || punkId !== null
    ? requestedAvatarId as PlayerAvatarId
    : DEFAULT_PLAYER_AVATAR_ID;
  const cached = avatarPreviewCache.get(resolvedAvatarId);
  if (cached) {
    return cached;
  }

  const request = punkId !== null
    ? loadCryptopunkAvatarPreviewDataUrl(punkId, resolvedAvatarId)
    : loadPlayerAvatarPreviewDataUrl(resolvedAvatarId);
  avatarPreviewCache.set(resolvedAvatarId, request);
  return request;
}

async function loadCryptopunkAvatarPreviewDataUrl(
  punkId: number,
  avatarId: PlayerAvatarId,
): Promise<string | null> {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return null;
  }

  try {
    return await loadCryptopunkHeadPreviewUrl(punkId);
  } catch (error) {
    console.warn('Failed to render CryptoPunk avatar preview.', avatarId, error);
    return null;
  }
}

async function loadPlayerAvatarPreviewDataUrl(avatarId: PlayerAvatarId): Promise<string | null> {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return null;
  }

  const pack = getRegisteredPlayerAvatarPack(avatarId);
  const atlasAsset = pack?.atlasAssets.find((asset) => asset.key === pack.idleTextureKey);
  if (!pack || !atlasAsset) {
    return null;
  }

  try {
    const atlas = await fetchAtlas(atlasAsset.atlasPath);
    const frameEntry = atlas.frames[pack.idleFrame];
    const frame = frameEntry?.frame;
    if (!frameEntry || !frame) {
      return null;
    }

    const image = await loadImage(atlasAsset.texturePath);
    const { canvasWidth, canvasHeight, destX, destY } = resolveAvatarPreviewDrawGeometry(frameEntry);
    const canvas = document.createElement('canvas');
    canvas.width = canvasWidth;
    canvas.height = canvasHeight;
    const context = canvas.getContext('2d');
    if (!context) {
      return null;
    }

    context.imageSmoothingEnabled = false;
    context.clearRect(0, 0, canvas.width, canvas.height);
    context.drawImage(
      image,
      frame.x,
      frame.y,
      frame.w,
      frame.h,
      destX,
      destY,
      frame.w,
      frame.h,
    );
    return canvas.toDataURL('image/png');
  } catch (error) {
    console.warn('Failed to render player avatar preview.', avatarId, error);
    return null;
  }
}

async function fetchAtlas(atlasPath: string): Promise<TextureAtlasJson> {
  const response = await fetch(assetUrl(toRootRelativeAssetPath(atlasPath)));
  if (!response.ok) {
    throw new Error(`Avatar atlas request failed with ${response.status}.`);
  }
  return await response.json() as TextureAtlasJson;
}

function loadImage(texturePath: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error(`Avatar texture failed to load: ${texturePath}`));
    image.decoding = 'async';
    image.src = assetUrl(toRootRelativeAssetPath(texturePath));
  });
}

function toRootRelativeAssetPath(path: string): string {
  if (path.startsWith('/') || /^https?:\/\//i.test(path)) {
    return path;
  }
  return `/${path}`;
}
