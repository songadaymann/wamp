// Repacks committed player and FX sprite atlases in place to keep only the frames
// referenced by src/player/defaultPlayer.ts, tightly trimmed and shelf-packed (F317).
//
//   node scripts/build_player_atlases.mjs          repack all player/FX atlases in place
//   node scripts/build_player_atlases.mjs --check  verify canonical frames, trimming, and idempotency
import { readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import sharp from 'sharp';

const CHECK_MODE = process.argv.includes('--check');
const PLAYER_ROOT = 'public/assets/player';
const PADDING = 1;
const COLOUR_CHUNKS = new Set(['gAMA', 'cHRM', 'iCCP', 'sRGB']);

const PLAYER_FRAME_INDICES = [
  0, 1, 2, 3, 4, 5, 6,
  15, 16, 17, 18, 19, 20, 21, 22,
  32, 34, 35, 36,
  51, 52, 53, 54, 55, 56,
  57, 58, 59, 60, 61, 62, 63, 64,
  107, 108, 109, 110, 111, 112,
  113, 114, 115, 116, 117, 118, 119, 120, 121, 122, 123,
  124, 125, 126, 127, 128, 129, 130, 131,
  262, 263, 264, 265, 266, 267, 268, 269,
  270, 271, 272, 273, 274, 275,
];

const FX_FRAME_INDICES = [
  0, 1, 2, 3, 4, 5, 6, 7, 8,
  9, 10, 11, 12, 13, 14, 15, 16, 17,
  25, 26, 27, 28, 29, 30, 31, 32,
  33, 34, 35, 36, 37, 38, 39, 40,
  57, 58, 59, 60, 61, 62, 63,
  64, 65, 66, 67, 68, 69,
];

const CANONICAL_PLAYER_FRAMES = PLAYER_FRAME_INDICES.map((i) => `Player ${i}.aseprite`);
const CANONICAL_FX_FRAMES = FX_FRAME_INDICES.map((i) => `Effects ${i}.aseprite`);

function findTargetJsons(dir) {
  const results = [];
  for (const name of readdirSync(dir).sort()) {
    const fullPath = join(dir, name);
    if (statSync(fullPath).isDirectory()) {
      results.push(...findTargetJsons(fullPath));
    } else if (name === 'PlayerSheet.json' || name === 'FXSheet.json') {
      results.push(fullPath);
    }
  }
  return results;
}

function pngChunks(bytes) {
  const list = [];
  for (let offset = 8; offset + 8 <= bytes.length;) {
    const length = bytes.readUInt32BE(offset);
    list.push({
      type: bytes.toString('latin1', offset + 4, offset + 8),
      bytes: bytes.subarray(offset, offset + 12 + length),
    });
    offset += 12 + length;
  }
  return list;
}

function withOriginalColourChunks(original, encoded) {
  const colour = pngChunks(original).filter((chunk) => COLOUR_CHUNKS.has(chunk.type)).map((chunk) => chunk.bytes);
  const [ihdr, ...rest] = pngChunks(encoded).filter((chunk) => !COLOUR_CHUNKS.has(chunk.type));
  return Buffer.concat([encoded.subarray(0, 8), ihdr.bytes, ...colour, ...rest.map((chunk) => chunk.bytes)]);
}

async function decodeRgba(bytes) {
  const { data, info } = await sharp(bytes).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  return { data, width: info.width, height: info.height };
}

async function encodeBestLosslessPng(rawBuffer, width, height, originalPngBytes) {
  const rawInput = { raw: { width, height, channels: 4 } };
  const candidates = (await Promise.all([
    sharp(rawBuffer, rawInput).png({ compressionLevel: 9, adaptiveFiltering: false }).toBuffer(),
    sharp(rawBuffer, rawInput)
      .png({ compressionLevel: 9, adaptiveFiltering: false, palette: true, colours: 256, dither: 0, effort: 10 })
      .toBuffer()
      .catch(() => null),
  ])).map((candidate) => candidate && withOriginalColourChunks(originalPngBytes, candidate));

  let best = null;
  for (const candidate of candidates) {
    if (!candidate) continue;
    if (best && candidate.length >= best.length) continue;
    const decoded = await decodeRgba(candidate);
    if (decoded.width === width && decoded.height === height && decoded.data.equals(rawBuffer)) {
      best = candidate;
    }
  }
  if (!best) {
    throw new Error('Failed to produce a lossless PNG candidate.');
  }
  return best;
}

function extractFrameOntoSourceCanvas(atlasData, atlasWidth, frameEntry) {
  const sourceW = frameEntry.sourceSize?.w ?? frameEntry.frame.w;
  const sourceH = frameEntry.sourceSize?.h ?? frameEntry.frame.h;
  const sssX = frameEntry.spriteSourceSize?.x ?? 0;
  const sssY = frameEntry.spriteSourceSize?.y ?? 0;
  const { x: fx, y: fy, w: fw, h: fh } = frameEntry.frame;
  const canvas = Buffer.alloc(sourceW * sourceH * 4);
  for (let row = 0; row < fh; row += 1) {
    const srcStart = ((fy + row) * atlasWidth + fx) * 4;
    const dstStart = ((sssY + row) * sourceW + sssX) * 4;
    atlasData.copy(canvas, dstStart, srcStart, srcStart + fw * 4);
  }
  return { data: canvas, sourceW, sourceH };
}

function measureOpaqueBounds(data, width, height) {
  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;
  for (let y = 0; y < height; y += 1) {
    const rowOffset = y * width;
    for (let x = 0; x < width; x += 1) {
      if (data[(rowOffset + x) * 4 + 3] > 0) {
        if (x < minX) minX = x;
        if (y < minY) minY = y;
        if (x > maxX) maxX = x;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (maxX < minX || maxY < minY) {
    return { x: 0, y: 0, w: 1, h: 1 };
  }
  return { x: minX, y: minY, w: maxX - minX + 1, h: maxY - minY + 1 };
}

function layoutShelves(items, maxWidth) {
  let cursorX = 0;
  let cursorY = 0;
  let shelfHeight = 0;
  let usedWidth = 0;
  const placements = new Map();
  for (const item of items) {
    if (cursorX > 0 && cursorX + item.trim.w > maxWidth) {
      cursorX = 0;
      cursorY += shelfHeight + PADDING;
      shelfHeight = 0;
    }
    placements.set(item.name, { x: cursorX, y: cursorY });
    cursorX += item.trim.w + PADDING;
    if (cursorX - PADDING > usedWidth) usedWidth = cursorX - PADDING;
    if (item.trim.h > shelfHeight) shelfHeight = item.trim.h;
  }
  const usedHeight = cursorY + shelfHeight;
  return { width: usedWidth, height: usedHeight, placements };
}

function packFrames(items) {
  const sorted = [...items].sort((a, b) => (
    (b.trim.h - a.trim.h) || (b.trim.w - a.trim.w) || (a.order - b.order)
  ));
  const minWidth = Math.max(...sorted.map((item) => item.trim.w));
  const candidateWidths = [128, 160, 192, 224, 256, 288, 320, 384, 448, 512].filter((w) => w >= minWidth);
  let bestLayout = null;
  for (const candidateWidth of candidateWidths) {
    const layout = layoutShelves(sorted, candidateWidth);
    const area = layout.width * layout.height;
    if (!bestLayout || area < bestLayout.width * bestLayout.height) {
      bestLayout = layout;
    }
  }
  return bestLayout;
}

async function repackAtlas(jsonPath) {
  const isFx = basename(jsonPath) === 'FXSheet.json';
  const canonicalFrames = isFx ? CANONICAL_FX_FRAMES : CANONICAL_PLAYER_FRAMES;
  const pngPath = join(dirname(jsonPath), isFx ? 'FXSheet.png' : 'PlayerSheet.png');

  const originalJsonText = readFileSync(jsonPath, 'utf8');
  const originalJson = JSON.parse(originalJsonText);
  const originalPngBytes = readFileSync(pngPath);
  const { data: atlasData, width: atlasWidth } = await decodeRgba(originalPngBytes);

  const items = canonicalFrames.map((name, order) => {
    const entry = originalJson.frames?.[name];
    if (!entry) {
      throw new Error(`Missing required frame "${name}" in ${jsonPath}`);
    }
    const { data, sourceW, sourceH } = extractFrameOntoSourceCanvas(atlasData, atlasWidth, entry);
    const trim = measureOpaqueBounds(data, sourceW, sourceH);
    return {
      name,
      order,
      data,
      sourceW,
      sourceH,
      trim,
      duration: entry.duration ?? 100,
    };
  });

  const layout = packFrames(items);
  const packedRaw = Buffer.alloc(layout.width * layout.height * 4);
  for (const item of items) {
    const pos = layout.placements.get(item.name);
    for (let row = 0; row < item.trim.h; row += 1) {
      const srcStart = ((item.trim.y + row) * item.sourceW + item.trim.x) * 4;
      const dstStart = ((pos.y + row) * layout.width + pos.x) * 4;
      item.data.copy(packedRaw, dstStart, srcStart, srcStart + item.trim.w * 4);
    }
  }

  // Emit JSON frame entries in exact canonical order (required by src/player/avatar/registry.test.ts).
  const outFrames = {};
  for (const item of items) {
    const pos = layout.placements.get(item.name);
    outFrames[item.name] = {
      frame: { x: pos.x, y: pos.y, w: item.trim.w, h: item.trim.h },
      rotated: false,
      trimmed: true,
      spriteSourceSize: { x: item.trim.x, y: item.trim.y, w: item.trim.w, h: item.trim.h },
      sourceSize: { w: item.sourceW, h: item.sourceH },
      duration: item.duration,
    };
  }

  const outJson = {
    frames: outFrames,
    meta: {
      ...(originalJson.meta ?? {}),
      image: basename(pngPath),
      format: 'RGBA8888',
      size: { w: layout.width, h: layout.height },
      scale: '1',
    },
  };
  const outJsonText = `${JSON.stringify(outJson, null, 2)}\n`;
  const outPngBytes = await encodeBestLosslessPng(packedRaw, layout.width, layout.height, originalPngBytes);

  if (CHECK_MODE) {
    const actualKeys = Object.keys(originalJson.frames ?? {});
    const keysMatch = actualKeys.length === canonicalFrames.length
      && actualKeys.every((key, idx) => key === canonicalFrames[idx]);
    const allTrimmed = canonicalFrames.every((key) => originalJson.frames?.[key]?.trimmed === true);
    if (!keysMatch || !allTrimmed || originalJsonText !== outJsonText || !originalPngBytes.equals(outPngBytes)) {
      return { ok: false, jsonPath, pngPath, layout, beforeBytes: originalPngBytes.length, afterBytes: outPngBytes.length };
    }
    return { ok: true, jsonPath, pngPath, layout, beforeBytes: originalPngBytes.length, afterBytes: outPngBytes.length };
  }

  writeFileSync(pngPath, outPngBytes);
  writeFileSync(jsonPath, outJsonText, 'utf8');
  return { ok: true, jsonPath, pngPath, layout, beforeBytes: originalPngBytes.length, afterBytes: outPngBytes.length };
}

const targets = findTargetJsons(PLAYER_ROOT);
const failures = [];
let totalBefore = 0;
let totalAfter = 0;

for (const jsonPath of targets) {
  const result = await repackAtlas(jsonPath);
  totalBefore += result.beforeBytes;
  totalAfter += result.afterBytes;
  if (!result.ok) {
    failures.push(result.jsonPath);
  }
}

console.log(
  `Player/FX atlases (${targets.length} sheets): `
  + `${(totalBefore / 1024).toFixed(1)} KB -> ${(totalAfter / 1024).toFixed(1)} KB PNG`
  + (CHECK_MODE ? ' (checked).' : ' (repacked).'),
);

if (failures.length > 0) {
  console.error(`${failures.length} player/FX atlas(es) are out of date. Run: npm run assets:player:build`);
  for (const path of failures) console.error(`  ${path}`);
  process.exit(1);
}
