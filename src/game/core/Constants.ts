// ── MEGAWORLD Constants ─────────────────────────────────────────────
// Every magic number lives here.

export const TILE_SIZE = 64;

// Design resolution
export const GAME_WIDTH = 960;
export const GAME_HEIGHT = 540;

// Colors — cyberpunk / sci-fi palette
export const COLORS = {
    SKY_TOP: 0x0b0e1a,
    SKY_BOTTOM: 0x1a1a40,
    GROUND_DARK: 0x3b2d1f,
    GROUND_LIGHT: 0x5c4033,
    GRASS: 0x2ecc40,
    GRASS_DARK: 0x1a7a28,
    PLATFORM_DARK: 0x4a4a5a,
    PLATFORM_LIGHT: 0x7a7a90,
    PLATFORM_HIGHLIGHT: 0xa0a0c0,
    DECORATION_GREEN: 0x00cc66,
    DECORATION_CYAN: 0x00e5ff,
    CRYSTAL_PURPLE: 0xbb44ff,
    ENEMY_RED: 0xff2244,
    PLAYER_CYAN: 0x00e5ff,
    PLAYER_VISOR: 0xff00ff,
    SPAWN_GREEN: 0x00ff88,
    SPAWN_RED: 0xff4444,
    UI_BG: 0x111122,
    UI_PANEL: 0x1a1a2e,
    UI_ACCENT: 0x00e5ff,
    UI_TEXT: 0xffffff,
    UI_BUTTON: 0x00cc88,
    UI_BUTTON_HOVER: 0x00ffaa,
    VOID: 0x08080f,
};

// Player physics
export const PLAYER_SPEED = 300;
export const PLAYER_JUMP = -480;
export const GRAVITY = 900;

// Generator defaults
export const GEN_DEFAULTS = {
    density: 0.5,         // 0..1  platform density
    terrainStyle: 0.5,    // 0..1  0=flat, 0.5=hilly, 1=cavernous
    enemyFrequency: 0.3,  // 0..1
    levelLength: 0.5,     // 0..1  maps to columns
};

// Generator ranges
export const GEN_MIN_COLS = 30;
export const GEN_MAX_COLS = 200;
export const GEN_ROWS = 9;           // 540 / 64 ≈ 8.4 → use 9 rows (bottom partially off-screen is fine)

// ── Biome system ────────────────────────────────────────────────────
export enum Biome {
    CITY = 'city',
    CITY2 = 'city2',
    CITY3 = 'city3',
    CYBERPUNK = 'cyberpunk',
    FOREST = 'forest',
}

// ── Tile system ─────────────────────────────────────────────────────
// Both tilesets are 8 cols × 12 rows = 96 tiles.
// tileMap stores:
//   0             = empty
//   1..96         = tileset tiles (resolved per biome), all solid/collidable
//   ENEMY_SPAWN   = enemy spawn marker
//   PLAYER_SPAWN  = player spawn marker
export const TILE_EMPTY = 0;
export const TILESET_COLS = 8;
export const TILESET_ROWS = 12;
export const TILE_COUNT = TILESET_COLS * TILESET_ROWS; // 96
// Legacy aliases
export const CITY3_COLS = TILESET_COLS;
export const CITY3_ROWS = TILESET_ROWS;
export const CITY3_COUNT = TILE_COUNT;
export const TILE_ENEMY_SPAWN = TILE_COUNT + 1;      // 97
export const TILE_PLAYER_SPAWN = TILE_COUNT + 2;     // 98
export const TILE_TOTAL_VALUES = TILE_COUNT + 3;     // 0..98

// Per-biome tileset info: rows, cols, file prefix
export const BIOME_TILESET: Record<Biome, { rows: number; cols: number; prefix: string }> = {
    [Biome.CITY]:      { rows: 9, cols: 6, prefix: 'city' },
    [Biome.CITY2]:     { rows: 8, cols: 8, prefix: 'city2' },
    [Biome.CITY3]:     { rows: 12, cols: 8, prefix: 'city3' },
    [Biome.CYBERPUNK]: { rows: 8, cols: 8, prefix: 'cyber' },
    [Biome.FOREST]:    { rows: 12, cols: 8, prefix: 'forest' },
};

// Deleted tile indices per biome — tiles the user has permanently removed
const _deletedTiles: Record<string, Set<number>> = {};
export function deleteTileForBiome(biome: Biome, tileIdx: number): void {
    const key = biome;
    if (!_deletedTiles[key]) _deletedTiles[key] = new Set();
    _deletedTiles[key].add(tileIdx);
}
export function isTileDeleted(biome: Biome, tileIdx: number): boolean {
    return _deletedTiles[biome]?.has(tileIdx) ?? false;
}
export function getDeletedTiles(biome: Biome): Set<number> {
    return _deletedTiles[biome] ?? new Set();
}

// Active biome — set before generation, read by getTileTexture
let _activeBiome: Biome = Biome.CITY3;
export function setActiveBiome(b: Biome): void { _activeBiome = b; }
export function getActiveBiome(): Biome { return _activeBiome; }

/** Get texture key for a tile value (biome-aware).
 *  Spawn markers return '' (invisible) — they are data-only markers. */
export function getTileTexture(tile: number): string {
    if (tile >= 1 && tile <= TILE_COUNT) {
        const idx = tile - 1;
        const info = BIOME_TILESET[_activeBiome];
        const r = Math.floor(idx / info.cols);
        const c = idx % info.cols;
        // Out of bounds for this biome's tileset
        if (r >= info.rows || c >= info.cols) return '';
        // Check if tile was deleted by user
        if (isTileDeleted(_activeBiome, idx)) return '';
        return `${info.prefix}-${r}_${c}`;
    }
    // Spawn markers are invisible — no texture rendered
    return '';
}

/** Is this tile solid (collidable)? Spawn markers are NOT solid. */
export function isTileSolid(tile: number): boolean {
    return tile >= 1 && tile <= TILE_COUNT;
}

/** Is this a wood/platform tile? (forest col 3 — breaks in 1 hit) */
export function isWoodTile(tile: number): boolean {
    if (tile < 1 || tile > TILE_COUNT) return false;
    const idx = tile - 1;
    const c = idx % TILESET_COLS;
    return c === FOREST_TILE.PLATFORM_COLS[0]; // col 3 = wood
}

// ── Forest tileset column semantics ─────────────────────────────────
// Col 0: Grass + dirt variants (surface)
// Col 1: Dirt/soil (fill)
// Col 2: Stone (fill)
// Col 3: Wood platforms (platforms)
// Col 4: Tree trunks (vertical stacking)
// Col 5: Leaf canopy (decoration, above trees)
// Col 6-7: Transitions + accents
export const FOREST_TILE = {
    SURFACE_COLS: [0, 6, 7],       // columns good for terrain surface
    FILL_COLS: [1, 2],             // columns good for underground fill
    PLATFORM_COLS: [3],            // columns for floating platforms
    TRUNK_COL: 4,                  // tree trunk column (stacks vertically)
    CANOPY_COL: 5,                 // leaf canopy column (decoration above)
    SURFACE_ROWS: [0, 11],        // rows with grass tops — only on surface
    ACCENT_COLS: [6, 7],          // transition + accent tiles
};

// ── Forest biome sky/parallax colors ────────────────────────────────
export const FOREST_COLORS = {
    SKY_TOP: 0x1a3a2a,            // deep forest green-dark
    SKY_BOTTOM: 0x4a6a3a,         // lighter green at horizon
    FOG_COLOR: 0x8ab88a,          // misty green fog
};

export const FOREST_PARALLAX = {
    TREE_FAR_COLOR: 0x1a2e1a,     // dark distant trees
    TREE_MID_COLOR: 0x243824,     // mid-ground trees
    TREE_NEAR_COLOR: 0x2e4a2e,    // near foreground trees
    TREE_FAR_SCROLL: 0.05,
    TREE_MID_SCROLL: 0.10,
    TREE_NEAR_SCROLL: 0.18,
    FOG_SCROLL: 0.03,
};

// UI layout
export const UI_PANEL_WIDTH = 220;
export const UI_SLIDER_WIDTH = 180;
export const UI_PADDING = 12;
export const UI_FONT = 'Arial';
export const UI_FONT_SIZE = 13;

// Mode enum
export enum GameMode {
    EDIT = 'EDIT',
    PLAY = 'PLAY',
}

// ── Sprite Sheet Config ──────────────────────────────────────────────
// All aisprite sheets are 1280×1280 = 5 cols × 5 rows = 256×256 per frame
export const SPRITE_FRAME_SIZE = 256;
export const SPRITE_SHEET_COLS = 5;
export const SPRITE_SHEET_ROWS = 5;
export const SPRITE_TOTAL_FRAMES = 25;

// MIG — player character
export const MIG_SPRITES = {
    IDLE: 'mig-idle',
    RUN: 'mig-run',
    WALK: 'mig-walk',
    JUMP: 'mig-jump',
    ATTACK: 'mig-attack',
};

// Enemy characters
export const BREEDER_SPRITES = {
    IDLE: 'breeder-idle',
    RUN: 'breeder-run',
    WALK: 'breeder-walk',
    JUMP: 'breeder-jump',
    ATTACK: 'breeder-attack',
};

// Breeder attack sheet is 1280×1024 = 5 cols × 4 rows, but last 3 frames are empty
export const BREEDER_ATTACK_ROWS = 4;
export const BREEDER_ATTACK_FRAMES = 17; // frames 17-19 are blank

export const BIRDWING_SPRITES = {
    IDLE: 'birdwing-idle',
    RUN: 'birdwing-run',
    WALK: 'birdwing-walk',
    JUMP: 'birdwing-jump',
    ATTACK: 'birdwing-attack',
};

export const MUN_SPRITES = {
    IDLE: 'mun-idle',
    RUN: 'mun-run',
    WALK: 'mun-walk',
    JUMP: 'mun-jump',
    ATTACK: 'mun-attack',
};

export const WARMACHINE_SPRITES = {
    IDLE: 'warmachine-idle',
    RUN: 'warmachine-run',
    WALK: 'warmachine-walk',
    JUMP: 'warmachine-jump',
    ATTACK: 'warmachine-attack',
};

// NUNA — companion dog
export const NUNA_SPRITES = {
    IDLE: 'nuna-idle',
    RUN: 'nuna-run',
    WALK: 'nuna-walk',
    JUMP: 'nuna-jump',
    ATTACK: 'nuna-attack',
};

// DRAKO — second companion dog (recolored sprites)
export const DRAKO_SPRITES = {
    IDLE: 'drako-idle',
    RUN: 'drako-run',
    WALK: 'drako-walk',
    JUMP: 'drako-jump',
    ATTACK: 'drako-attack',
};

// Enemy types for random spawning (birdwing excluded — boss only)
export const ENEMY_TYPES = ['breeder', 'mun', 'warmachine'] as const;
export type EnemyType = 'breeder' | 'birdwing' | 'mun' | 'warmachine';

// Enemy config
export const ENEMY = {
    SPEED: 80,
    DETECT_RANGE: 300,
    DISPLAY_SIZE: TILE_SIZE * 1.2,
    ANIM_RATE: 10,
};

// Per-type HP (hits to kill)
export const ENEMY_HP: Record<EnemyType, number> = {
    breeder: 10,
    mun: 6,
    warmachine: 14,
    birdwing: 250, // final boss
};

// Per-type score
export const ENEMY_SCORE: Record<EnemyType, number> = {
    breeder: 100,
    mun: 50,
    warmachine: 200,
    birdwing: 500,
};

// NUNA companion config
export const NUNA = {
    FOLLOW_DIST: TILE_SIZE * 1,       // 1 tile — stay very close
    ATTACK_RANGE: TILE_SIZE * 3,     // detect enemies within this range
    ATTACK_COOLDOWN: 1500,           // ms between attacks
    RAGE_COOLDOWN: 600,              // ms between attacks when enraged
    SPEED: 280,                      // slightly slower, more natural dog pace
    DISPLAY_SIZE: TILE_SIZE * 1.0,   // smaller than player
    MAX_HP: 60,                      // Nuna HP
    RAGE_DURATION: 4000,             // ms of rage after player hit
};

// DRAKO — second companion dog (recolored Nuna)
export const DRAKO = {
    FOLLOW_DIST: TILE_SIZE * 1.5,    // slightly further back than Nuna
    ATTACK_RANGE: TILE_SIZE * 3,
    ATTACK_COOLDOWN: 1300,           // slightly faster attacker
    RAGE_COOLDOWN: 500,
    SPEED: 300,                      // slightly faster than Nuna
    DISPLAY_SIZE: TILE_SIZE * 1.0,
    MAX_HP: 50,
    RAGE_DURATION: 4000,
};

// Mun projectile config
export const MUN_PROJECTILE = {
    SPEED: 250,
    SIZE: 8,
    COLOR: 0x00ff66,        // neon green
    GLOW_COLOR: 0x00ff99,   // bright green glow
    FIRE_INTERVAL: 2000,    // ms between shots
    RANGE: 400,             // detection range to start shooting
    DAMAGE: 15,
};

// Birdwing boss projectile config
export const BIRDWING_PROJECTILE = {
    SPEED: 200,
    SIZE: 14,
    COLOR: 0xff2266,        // hot pink
    GLOW_COLOR: 0xff6699,   // pink glow
    DAMAGE: 35,             // boss hits HARD
    RANGE: 600,
};

// Warmachine projectile config
export const WARMACHINE_PROJECTILE = {
    SPEED: 220,
    SIZE: 10,
    COLOR: 0xff8800,        // orange
    GLOW_COLOR: 0xffaa44,   // orange glow
    FIRE_INTERVAL: 3000,    // matches warmachine attack interval
    DAMAGE: 20,
    RANGE: 450,
};

// Player display size
export const PLAYER_DISPLAY_SIZE = TILE_SIZE * 1.4;

// Player HP
export const PLAYER_MAX_HP = 100;
export const ENEMY_DAMAGE = 25; // 4 hits to die
export const KNOCKBACK_VX = 350; // horizontal knockback velocity
export const KNOCKBACK_VY = -280; // upward knockback
export const INVULN_MS = 1200; // invulnerability after hit (ms)

// HP Bar
export const HP_BAR = {
    WIDTH: 200,
    HEIGHT: 16,
    X: 10,
    Y: 10,
    BG_COLOR: 0x333355,
    FILL_COLOR: 0x00ff66,
    LOW_COLOR: 0xff4444, // below 30%
    MID_COLOR: 0xffaa00, // below 60%
    BORDER_COLOR: 0xaaaacc,
};

// Attack range (distance from player center to hit enemies)
export const ATTACK_RANGE = TILE_SIZE * 1.0;

// Player power scaling — grows with kills
export const POWER_SCALING = {
    HP_PER_KILL: 3,              // +3 max HP per kill
    DAMAGE_PER_KILL: 0.05,       // +5% melee damage per kill
    PROJ_DAMAGE_PER_KILL: 0.02,  // +2% projectile damage per kill (stacks to machine gun)
    ATTACK_SPEED_PER_KILL: 0.008, // attack anim gets 0.8% faster per kill
    MAX_ATTACK_SPEED_MULT: 4.0,  // cap: 4x attack speed
    MAX_DAMAGE_MULT: 5.0,        // cap: 5x damage
};

// Player projectile (fired on attack)
export const PLAYER_PROJECTILE = {
    SPEED: 350,
    SIZE: 6,
    COLOR: 0x00e5ff,       // cyan to match player
    GLOW_COLOR: 0x00ffff,
    DAMAGE: 3,             // decent ranged damage
    RANGE: 350,
};

// Grenade
export const GRENADE = {
    MAX_COUNT: 3,
    DAMAGE: 8,              // high area damage
    BLAST_RADIUS: TILE_SIZE * 3,
    SIZE: 8,
    COLOR: 0x44aa00,
    TRAIL_COLOR: 0x88cc44,
    GRAVITY: 600,           // arc gravity
    MIN_POWER: 200,         // minimum launch speed
    MAX_POWER: 500,         // maximum launch speed
};

// FPV Drone
export const DRONE = {
    MAX_COUNT: 3,
    DAMAGE: 20,             // massive explosion damage
    BLAST_RADIUS: TILE_SIZE * 6,
    SPEED: 250,
    SIZE: 10,
    COLOR: 0xff8800,
    GLOW_COLOR: 0xffaa44,
    TRAIL_COLOR: 0xff6600,
};

// Slash particle burst
export const SLASH_PARTICLE_COUNT = 12;
export const SLASH_PARTICLE_SPEED = 150;     // max outward speed
export const SLASH_PARTICLE_LIFE = 250;      // ms
export const SLASH_PARTICLE_SIZE = 4;
export const SLASH_COLORS = [0x00e5ff, 0xff00ff, 0xffffff, 0x44ffff];

// Visual polish
export const PARALLAX = {
    STAR_COUNT: 60,
    CITY_FAR_COLOR: 0x0a0e1e,
    CITY_NEAR_COLOR: 0x141830,
    CITY_FAR_SCROLL: 0.05,
    CITY_NEAR_SCROLL: 0.15,
    STAR_SCROLL: 0.02,
};

export const DUST = {
    COUNT: 5,
    SIZE: 3,
    SPEED: 40,
    LIFE: 350,
    COLOR: 0xccccaa,
};

export const SCORE_POPUP = {
    RISE: 50,
    DURATION: 800,
    FONT_SIZE: '18px',
};

export const SCENE_FADE_MS = 400;

// Defense Phase
export enum DefensePhase {
    NONE = 'NONE',
    PREP = 'PREP',
    WAVE = 'WAVE',
}

export const DEFENSE = {
    PREP_DURATION: 120_000,         // 2 minutes
    MAX_TURRETS: 6,
    MAX_BLOCKS: 40,
    WAVE_TOTAL: 50,                 // total wave enemies
    WAVE_SPAWN_INTERVAL: 800,       // ms between spawns
    WAVE_ENEMY_SPEED: 220,          // very fast
    WAVE_JUMP_INTERVAL: 1200,       // ms between jump attempts (more aggressive)
    WAVE_JUMP_VELOCITY: -420,
    WAVE_BLOCK_BREAK_HITS: 24,      // wave enemies break blocks in 24 hits (3x tougher)
    WAVE_BLOCK_HIT_INTERVAL: 800,   // ms between block hits
    WAVE_HP_MULT: 3,                // wave enemies have 3x HP
    TURRET_FIRE_INTERVAL: 1000,     // ms between shots
    TURRET_PROJECTILE_SPEED: 400,
    TURRET_DAMAGE: 1.4,              // 40% more damage
    TURRET_RANGE: TILE_SIZE * 7,
    TURRET_COLOR: 0x00ccff,
    TURRET_SIZE: TILE_SIZE * 0.8,
    TURRET_HP: 9,                   // turret takes 9 hits before destroyed
    BLOCK_TILE: 1,                  // tile value for placed blocks (first city3 tile)
    // Warmachine block-building (staircase builder)
    WM_BUILD_INTERVAL: 800,         // ms between block placements (fast builder)
    WM_BUILD_HEIGHT_TRIGGER: 1.5,   // player just slightly above triggers building
};

// Heart pickups
export const HEART_HEAL = 25;
export const HEART_SIZE = TILE_SIZE * 0.6;
export const HEART_SPAWN_CHANCE = 0.06; // chance per ground-top tile to spawn a heart above it
