// ── Procedural World Generator ──────────────────────────────────────
import {
    TILE_EMPTY,
    TILE_COUNT,
    TILE_ENEMY_SPAWN,
    TILE_PLAYER_SPAWN,
    GEN_MIN_COLS,
    GEN_MAX_COLS,
    GEN_ROWS,
    TILESET_COLS,
    TILESET_ROWS,
    Biome,
    FOREST_TILE,
    isTileSolid,
} from '../core/Constants';
import type { GeneratorParams } from '../core/GameState';

export interface WorldData {
    map: number[][];
    cols: number;
    rows: number;
    playerSpawnCol: number;
    playerSpawnRow: number;
}

// ── Tileset grid helpers ────────────────────────────────────────────
const TSET_COLS = TILESET_COLS;   // 8
const TSET_ROWS = TILESET_ROWS;   // 12

/** Get tile value (1..96) from tileset grid position */
function tileAt(tsetRow: number, tsetCol: number): number {
    const r = ((tsetRow % TSET_ROWS) + TSET_ROWS) % TSET_ROWS;
    const c = ((tsetCol % TSET_COLS) + TSET_COLS) % TSET_COLS;
    return r * TSET_COLS + c + 1;
}

/** Pick a tile from the same tileset column as `baseTile`, at a different row */
function verticalNeighbor(baseTile: number, rowOffset: number): number {
    const idx = baseTile - 1;
    const tsetCol = idx % TSET_COLS;
    const tsetRow = Math.floor(idx / TSET_COLS);
    return tileAt(tsetRow + rowOffset, tsetCol);
}

/** Random tile from any position */
function randomTile(): number {
    return 1 + Math.floor(Math.random() * TILE_COUNT);
}

/** Random tile from a specific tileset column */
function randomTileInCol(tsetCol: number): number {
    const tsetRow = Math.floor(Math.random() * TSET_ROWS);
    return tileAt(tsetRow, tsetCol);
}

/** Random tile from a specific tileset column, avoiding surface-only rows */
function randomFillTileInCol(tsetCol: number): number {
    const surfaceRows = new Set(FOREST_TILE.SURFACE_ROWS);
    let tsetRow: number;
    let attempts = 0;
    do {
        tsetRow = Math.floor(Math.random() * TSET_ROWS);
        attempts++;
    } while (surfaceRows.has(tsetRow) && attempts < 20);
    return tileAt(tsetRow, tsetCol);
}

/** Random surface tile from a column (only from surface rows) */
function randomSurfaceTileInCol(tsetCol: number): number {
    const rows = FOREST_TILE.SURFACE_ROWS;
    const tsetRow = rows[Math.floor(Math.random() * rows.length)];
    return tileAt(tsetRow, tsetCol);
}

// ── Pick helpers for each biome context ─────────────────────────────
function pickArr<T>(arr: T[]): T { return arr[Math.floor(Math.random() * arr.length)]; }

export function generateWorld(params: GeneratorParams): WorldData {
    const biome = params.biome ?? Biome.CITY;
    if (biome === Biome.FOREST) return generateForestWorld(params);
    return generateCityWorld(params);
}

// ═══════════════════════════════════════════════════════════════════
// ── CITY biome (original logic, unchanged) ────────────────────────
// ═══════════════════════════════════════════════════════════════════
function generateCityWorld(params: GeneratorParams): WorldData {
    const cols = Math.round(GEN_MIN_COLS + params.levelLength * (GEN_MAX_COLS - GEN_MIN_COLS));
    const rows = GEN_ROWS;
    const map: number[][] = [];

    for (let r = 0; r < rows; r++) {
        map[r] = new Array<number>(cols).fill(TILE_EMPTY);
    }

    const groundRow = rows - 1;
    const heightMap = buildHeightMap(cols, params.terrainStyle);

    // Ensure spawn area is solid and flat
    for (let c = 0; c <= 4; c++) heightMap[c] = 0;

    // Fill ground tiles with vertical connectivity
    const VERT_CONNECT_CHANCE = 0.75;
    for (let c = 0; c < cols; c++) {
        const h = heightMap[c];
        if (h < 0) continue;
        const themeCol = Math.floor(c / (3 + Math.floor(Math.random() * 4))) % TSET_COLS;
        const surfaceTile = tileAt(0, themeCol);
        const topR = groundRow - h;
        for (let r = groundRow; r >= topR && r >= 0; r--) {
            const depth = r - topR;
            if (depth === 0) {
                map[r][c] = surfaceTile;
            } else if (Math.random() < VERT_CONNECT_CHANCE) {
                map[r][c] = verticalNeighbor(surfaceTile, depth);
            } else {
                map[r][c] = randomTile();
            }
        }
    }

    // Ceiling for cavernous terrain
    const ts = params.terrainStyle;
    if (ts >= 0.7) {
        for (let c = 0; c < cols; c++) {
            const ceilH = Math.round(Math.abs(Math.sin(c * 0.1 + 5) * (1 + ts)));
            const ceilCol = (Math.floor(c / 4) + 4) % TSET_COLS;
            for (let r = 0; r <= ceilH && r < rows; r++) {
                if (map[r][c] === TILE_EMPTY) {
                    map[r][c] = tileAt(TSET_ROWS - 1 - r, ceilCol);
                }
            }
        }
    }

    // Floating platforms
    const platformCount = Math.round(cols * params.density * 0.4);
    for (let i = 0; i < platformCount; i++) {
        const pc = Math.floor(Math.random() * (cols - 4)) + 2;
        const pr = Math.floor(Math.random() * (rows - 3)) + 1;
        const pLen = 2 + Math.floor(Math.random() * 4);
        let canPlace = true;
        for (let x = pc; x < pc + pLen && x < cols; x++) {
            if (map[pr][x] !== TILE_EMPTY) { canPlace = false; break; }
        }
        if (canPlace) {
            const platCol = Math.floor(Math.random() * TSET_COLS);
            const platTile = tileAt(Math.floor(Math.random() * TSET_ROWS), platCol);
            for (let x = pc; x < pc + pLen && x < cols; x++) {
                map[pr][x] = Math.random() < 0.8 ? platTile : randomTileInCol(platCol);
            }
        }
    }

    // Decorations
    for (let c = 0; c < cols; c++) {
        for (let r = 1; r < rows; r++) {
            if (isTileSolid(map[r][c]) && map[r - 1][c] === TILE_EMPTY) {
                if (Math.random() < 0.15) {
                    map[r - 1][c] = tileAt(4 + Math.floor(Math.random() * 4), Math.floor(Math.random() * TSET_COLS));
                }
            }
        }
    }

    placeSpawns(map, cols, rows, params);
    return { map, cols, rows, ...findPlayerSpawn(map, cols, rows) };
}

// ═══════════════════════════════════════════════════════════════════
// ── FOREST biome — nature-aware tile placement ────────────────────
// ═══════════════════════════════════════════════════════════════════
function generateForestWorld(params: GeneratorParams): WorldData {
    const cols = Math.round(GEN_MIN_COLS + params.levelLength * (GEN_MAX_COLS - GEN_MIN_COLS));
    const rows = GEN_ROWS;
    const map: number[][] = [];

    for (let r = 0; r < rows; r++) {
        map[r] = new Array<number>(cols).fill(TILE_EMPTY);
    }

    const groundRow = rows - 1;
    const heightMap = buildHeightMap(cols, params.terrainStyle);

    // Ensure spawn area is solid and flat
    for (let c = 0; c <= 4; c++) heightMap[c] = 0;

    // ── Fill ground: surface tile on top, fill tiles below ──────
    for (let c = 0; c < cols; c++) {
        const h = heightMap[c];
        if (h < 0) continue;

        const topR = groundRow - h;

        // Pick surface column — mostly grass (col 0), sometimes accent
        const surfCol = Math.random() < 0.7
            ? 0
            : pickArr(FOREST_TILE.SURFACE_COLS);
        // Pick fill column — dirt or stone
        const fillCol = pickArr(FOREST_TILE.FILL_COLS);

        for (let r = groundRow; r >= topR && r >= 0; r--) {
            const depth = r - topR;
            if (depth === 0) {
                // Surface tile — use grass row (row 0 or 11)
                map[r][c] = randomSurfaceTileInCol(surfCol);
            } else {
                // Fill — dirt/stone, avoid surface rows
                map[r][c] = randomFillTileInCol(fillCol);
            }
        }
    }

    // ── Trees — trunk columns with canopy on top ────────────────
    const treeChance = 0.08 + params.density * 0.08;
    for (let c = 0; c < cols; c++) {
        if (Math.random() > treeChance) continue;
        // Find ground surface at this column
        let surfR = -1;
        for (let r = 0; r < rows; r++) {
            if (isTileSolid(map[r][c])) { surfR = r; break; }
        }
        if (surfR <= 1) continue; // no room for tree

        // Tree height: 2-4 trunk tiles
        const treeH = 2 + Math.floor(Math.random() * 3);
        const startR = surfR - 1;

        // Place trunk tiles (col 4)
        for (let t = 0; t < treeH && startR - t >= 0; t++) {
            const r = startR - t;
            if (map[r][c] !== TILE_EMPTY) break;
            map[r][c] = randomFillTileInCol(FOREST_TILE.TRUNK_COL);
        }

        // Place canopy above trunk (col 5) — 1-3 wide
        const canopyR = startR - treeH;
        if (canopyR >= 0) {
            const canopyW = 1 + Math.floor(Math.random() * 3);
            const canopyStart = c - Math.floor(canopyW / 2);
            for (let cc = canopyStart; cc < canopyStart + canopyW; cc++) {
                if (cc < 0 || cc >= cols) continue;
                if (map[canopyR][cc] === TILE_EMPTY) {
                    map[canopyR][cc] = randomFillTileInCol(FOREST_TILE.CANOPY_COL);
                }
                // Sometimes double-high canopy
                if (canopyR - 1 >= 0 && map[canopyR - 1][cc] === TILE_EMPTY && Math.random() < 0.4) {
                    map[canopyR - 1][cc] = randomFillTileInCol(FOREST_TILE.CANOPY_COL);
                }
            }
        }
    }

    // ── Floating wood platforms ──────────────────────────────────
    const platformCount = Math.round(cols * params.density * 0.35);
    for (let i = 0; i < platformCount; i++) {
        const pc = Math.floor(Math.random() * (cols - 4)) + 2;
        const pr = Math.floor(Math.random() * (rows - 3)) + 1;
        const pLen = 2 + Math.floor(Math.random() * 3);
        let canPlace = true;
        for (let x = pc; x < pc + pLen && x < cols; x++) {
            if (map[pr][x] !== TILE_EMPTY) { canPlace = false; break; }
        }
        if (canPlace) {
            for (let x = pc; x < pc + pLen && x < cols; x++) {
                // Wood platform tiles (col 3), use surface rows for top look
                map[pr][x] = randomSurfaceTileInCol(pickArr(FOREST_TILE.PLATFORM_COLS));
            }
        }
    }

    // ── Ground-level decorations (bushes etc from accent cols) ──
    for (let c = 0; c < cols; c++) {
        for (let r = 1; r < rows; r++) {
            if (isTileSolid(map[r][c]) && map[r - 1][c] === TILE_EMPTY) {
                if (Math.random() < 0.12) {
                    // Accent/transition tile as ground decoration
                    map[r - 1][c] = randomFillTileInCol(pickArr(FOREST_TILE.ACCENT_COLS));
                }
            }
        }
    }

    placeSpawns(map, cols, rows, params);
    return { map, cols, rows, ...findPlayerSpawn(map, cols, rows) };
}

// ═══════════════════════════════════════════════════════════════════
// ── Shared helpers ────────────────────────────────────────────────
// ═══════════════════════════════════════════════════════════════════

function buildHeightMap(cols: number, ts: number): number[] {
    const heightMap: number[] = new Array(cols).fill(0);
    for (let c = 0; c < cols; c++) {
        if (ts < 0.35) {
            heightMap[c] = Math.random() < 0.08 ? 1 : 0;
        } else if (ts < 0.7) {
            const freq1 = 0.12 + ts * 0.05;
            const freq2 = 0.04;
            const amp = 1.5 + ts * 2;
            heightMap[c] = Math.round(
                Math.abs(Math.sin(c * freq1) * amp) +
                Math.abs(Math.sin(c * freq2 + 1.3) * amp * 0.5)
            );
        } else {
            const amp = 2 + ts * 2;
            heightMap[c] = Math.round(
                Math.abs(Math.sin(c * 0.15) * amp) +
                Math.abs(Math.cos(c * 0.07 + 2) * amp * 0.4)
            );
            if (Math.random() < 0.08) heightMap[c] = -1;
        }
    }
    return heightMap;
}

function placeSpawns(map: number[][], cols: number, rows: number, params: GeneratorParams): void {
    // Enemy spawns — spread across map
    const enemyCount = Math.round(cols * params.enemyFrequency * 0.625);
    let placed = 0;
    for (let attempt = 0; attempt < enemyCount * 5 && placed < enemyCount; attempt++) {
        const ec = Math.floor(Math.random() * (cols - 4)) + 3;
        let surfaceR = -1;
        for (let r = 0; r < rows; r++) {
            if (isTileSolid(map[r][ec])) { surfaceR = r; break; }
        }
        if (surfaceR > 0 && map[surfaceR - 1][ec] === TILE_EMPTY) {
            map[surfaceR - 1][ec] = TILE_ENEMY_SPAWN;
            placed++;
        }
    }

    // Dense enemy cluster in the middle of the map
    const midStart = Math.floor(cols * 0.35);
    const midEnd = Math.floor(cols * 0.65);
    const midEnemies = Math.round(cols * params.enemyFrequency * 1.5);
    let midPlaced = 0;
    for (let attempt = 0; attempt < midEnemies * 5 && midPlaced < midEnemies; attempt++) {
        const ec = midStart + Math.floor(Math.random() * (midEnd - midStart));
        let surfaceR = -1;
        for (let r = 0; r < rows; r++) {
            if (isTileSolid(map[r][ec])) { surfaceR = r; break; }
        }
        if (surfaceR > 0 && map[surfaceR - 1][ec] === TILE_EMPTY) {
            map[surfaceR - 1][ec] = TILE_ENEMY_SPAWN;
            midPlaced++;
        }
    }
}

function findPlayerSpawn(map: number[][], cols: number, rows: number): { playerSpawnCol: number; playerSpawnRow: number } {
    let playerSpawnRow = 0;
    const playerSpawnCol = 2;
    for (let r = 0; r < rows; r++) {
        if (map[r][playerSpawnCol] !== TILE_EMPTY) {
            playerSpawnRow = r - 1;
            break;
        }
    }
    if (playerSpawnRow < 0) playerSpawnRow = 0;

    // Clear above spawn
    for (let r = playerSpawnRow; r >= Math.max(0, playerSpawnRow - 3); r--) {
        if (map[r][playerSpawnCol] !== TILE_EMPTY &&
            map[r][playerSpawnCol] !== TILE_PLAYER_SPAWN) {
            map[r][playerSpawnCol] = TILE_EMPTY;
        }
        for (const adj of [playerSpawnCol - 1, playerSpawnCol + 1]) {
            if (adj >= 0 && adj < cols &&
                map[r][adj] !== TILE_EMPTY &&
                !isTileSolid(map[r][adj])) {
                map[r][adj] = TILE_EMPTY;
            }
        }
    }

    map[playerSpawnRow][playerSpawnCol] = TILE_PLAYER_SPAWN;

    // No enemies near player start
    for (let r = 0; r < rows; r++) {
        for (let c = 0; c < Math.min(playerSpawnCol + 5, cols); c++) {
            if (map[r][c] === TILE_ENEMY_SPAWN) {
                map[r][c] = TILE_EMPTY;
            }
        }
    }

    return { playerSpawnCol, playerSpawnRow };
}
