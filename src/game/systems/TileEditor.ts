// ── Tile Editor System ──────────────────────────────────────────────
import Phaser from 'phaser';
import {
    TILE_SIZE,
    TILE_EMPTY,
    TILE_COUNT,
    UI_PANEL_WIDTH,
    getTileTexture,
    isTileSolid,
    isTileDeleted,
    getActiveBiome,
    BIOME_TILESET,
    TILE_ENEMY_SPAWN,
    TILE_PLAYER_SPAWN,
} from '../core/Constants';
import { EventBus, EVENTS } from '../core/EventBus';
import { GameState } from '../core/GameState';

export class TileEditor {
    private scene: Phaser.Scene;
    private sprites: (Phaser.GameObjects.Sprite | null)[][] = [];
    private state = GameState.instance;

    constructor(scene: Phaser.Scene) {
        this.scene = scene;
    }

    /** Build / rebuild the sprite grid from state.tileMap */
    buildGrid(): void {
        this.clearGrid();
        const map = this.state.tileMap;
        this.sprites = [];

        for (let r = 0; r < this.state.rows; r++) {
            this.sprites[r] = [];
            for (let c = 0; c < this.state.cols; c++) {
                this.sprites[r][c] = this.createSprite(r, c, map[r][c]);
            }
        }
    }

    /** Remove all tile sprites */
    clearGrid(): void {
        for (const row of this.sprites) {
            for (const s of row) {
                s?.destroy();
            }
        }
        this.sprites = [];
    }

    /** Handle pointer click in EDIT mode — cycles through all tiles */
    handleClick(worldX: number, worldY: number): void {
        // Ignore clicks on the UI panel area
        const cam = this.scene.cameras.main;
        const screenX = worldX - cam.scrollX;
        if (screenX < UI_PANEL_WIDTH) return;

        const c = Math.floor(worldX / TILE_SIZE);
        const r = Math.floor(worldY / TILE_SIZE);
        if (r < 0 || r >= this.state.rows || c < 0 || c >= this.state.cols) return;

        const current = this.state.tileMap[r][c];
        // Build valid tile list for current biome: 0 (empty), valid tileset tiles, spawns
        const biome = getActiveBiome();
        const info = BIOME_TILESET[biome];
        const maxTiles = info.rows * info.cols;
        const validTiles: number[] = [TILE_EMPTY];
        for (let t = 1; t <= maxTiles && t <= TILE_COUNT; t++) {
            if (!isTileDeleted(biome, t - 1)) validTiles.push(t);
        }
        validTiles.push(TILE_ENEMY_SPAWN, TILE_PLAYER_SPAWN);
        // Find current position in valid list and advance
        const curIdx = validTiles.indexOf(current);
        const next = validTiles[(curIdx + 1) % validTiles.length];

        this.state.tileMap[r][c] = next;

        // Update sprite
        this.sprites[r]?.[c]?.destroy();
        this.sprites[r][c] = this.createSprite(r, c, next);

        EventBus.emit(EVENTS.WORLD_TILE_CHANGED, { row: r, col: c, type: next });
    }

    private createSprite(r: number, c: number, tile: number): Phaser.GameObjects.Sprite | null {
        if (tile === TILE_EMPTY) return null;
        const key = getTileTexture(tile);
        if (!key) return null;
        const s = this.scene.add.sprite(
            c * TILE_SIZE + TILE_SIZE / 2,
            r * TILE_SIZE + TILE_SIZE / 2,
            key
        );
        s.setDisplaySize(TILE_SIZE, TILE_SIZE);
        return s;
    }

    /** Place a tile at grid position (used for defense block building) */
    placeTile(r: number, c: number, tile: number): void {
        if (r < 0 || r >= this.state.rows || c < 0 || c >= this.state.cols) return;
        this.state.tileMap[r][c] = tile;
        // Destroy existing sprite if any
        this.sprites[r]?.[c]?.destroy();
        if (this.sprites[r]) {
            this.sprites[r][c] = this.createSprite(r, c, tile);
        }
        EventBus.emit(EVENTS.WORLD_TILE_CHANGED, { row: r, col: c, type: tile });
    }

    /** Remove a tile at grid position (used for block-breaking) */
    removeTile(r: number, c: number): void {
        if (r < 0 || r >= this.state.rows || c < 0 || c >= this.state.cols) return;
        this.state.tileMap[r][c] = TILE_EMPTY;
        this.sprites[r]?.[c]?.destroy();
        if (this.sprites[r]) this.sprites[r][c] = null;
        EventBus.emit(EVENTS.WORLD_TILE_CHANGED, { row: r, col: c, type: TILE_EMPTY });
    }

    /** Flip a tile sprite on X or Y axis (visual only, not stored in map) */
    flipLastTile(r: number, c: number, axis: 'x' | 'y'): void {
        const sprite = this.sprites[r]?.[c];
        if (!sprite) return;
        if (axis === 'x') {
            sprite.setFlipX(!sprite.flipX);
        } else {
            sprite.setFlipY(!sprite.flipY);
        }
    }

    /** Return all sprites that should be collidable (city2 tiles 1..64) */
    getCollidableSprites(): Phaser.GameObjects.Sprite[] {
        const out: Phaser.GameObjects.Sprite[] = [];
        for (let r = 0; r < this.state.rows; r++) {
            for (let c = 0; c < this.state.cols; c++) {
                const t = this.state.tileMap[r]?.[c];
                if (isTileSolid(t) && this.sprites[r]?.[c]) {
                    out.push(this.sprites[r][c]!);
                }
            }
        }
        return out;
    }

    shutdown(): void {
        this.clearGrid();
    }
}
