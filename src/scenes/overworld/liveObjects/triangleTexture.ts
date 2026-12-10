import Phaser from 'phaser';
import type { TriangleTilePaint } from '../../../config/triangleTileFill';
import { triangleSpriteCenter } from '../../../config/trianglePiece';
import { ensureTriangleTexture } from '../../../visuals/trianglePiecePaint';

export function placeTriangleSprite(
  sprite: Phaser.GameObjects.Sprite,
  worldAnchorX: number,
  worldAnchorY: number,
  legX: number,
  legY: number,
  fill: string,
  stroke: string,
  tiles: TriangleTilePaint | null = null,
  strokeOn = true,
  backgroundOn = true,
): void {
  const key = ensureTriangleTexture(sprite.scene, legX, legY, fill, stroke, tiles, strokeOn, backgroundOn);
  sprite.setTexture(key);
  sprite.setOrigin(0.5, 0.5);
  const center = triangleSpriteCenter(worldAnchorX, worldAnchorY, legX, legY);
  sprite.setPosition(center.x, center.y);
  sprite.setFlip(false, false);
  sprite.rotation = 0;
}
