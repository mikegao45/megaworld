// ── Centralised mutable game state ──────────────────────────────────
import { GameMode, GEN_DEFAULTS, PLAYER_MAX_HP, Biome, POWER_SCALING } from './Constants';

export interface GeneratorParams {
    density: number;
    terrainStyle: number;
    enemyFrequency: number;
    levelLength: number;
    biome: Biome;
}

export class GameState {
    // Singleton
    private static _inst: GameState;
    static get instance(): GameState {
        if (!GameState._inst) GameState._inst = new GameState();
        return GameState._inst;
    }

    mode: GameMode = GameMode.EDIT;
    tileMap: number[][] = [];
    cols = 0;
    rows = 0;
    generatorParams: GeneratorParams = { ...GEN_DEFAULTS, biome: Biome.CITY3 };
    playerSpawnCol = 1;
    playerSpawnRow = 0;
    score = 0;
    hp = PLAYER_MAX_HP;
    kills = 0;

    /** Current max HP (base + kills bonus) */
    get maxHp(): number {
        return PLAYER_MAX_HP + this.kills * POWER_SCALING.HP_PER_KILL;
    }

    /** Current melee damage multiplier */
    get meleeDamageMult(): number {
        return Math.min(1 + this.kills * POWER_SCALING.DAMAGE_PER_KILL, POWER_SCALING.MAX_DAMAGE_MULT);
    }

    /** Current projectile damage multiplier */
    get projDamageMult(): number {
        return Math.min(1 + this.kills * POWER_SCALING.PROJ_DAMAGE_PER_KILL, POWER_SCALING.MAX_DAMAGE_MULT);
    }

    /** Current attack speed multiplier (higher = faster) */
    get attackSpeedMult(): number {
        return Math.min(1 + this.kills * POWER_SCALING.ATTACK_SPEED_PER_KILL, POWER_SCALING.MAX_ATTACK_SPEED_MULT);
    }

    reset(): void {
        this.mode = GameMode.EDIT;
        this.tileMap = [];
        this.cols = 0;
        this.rows = 0;
        this.generatorParams = { ...GEN_DEFAULTS, biome: Biome.CITY3 };
        this.playerSpawnCol = 1;
        this.playerSpawnRow = 0;
        this.score = 0;
        this.hp = PLAYER_MAX_HP;
        this.kills = 0;
    }
}
