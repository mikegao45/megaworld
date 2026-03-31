// ── Singleton EventBus ──────────────────────────────────────────────
import Phaser from 'phaser';

export const EventBus = new Phaser.Events.EventEmitter();

// Event name constants
export const EVENTS = {
    WORLD_GENERATED: 'world:generated',
    WORLD_TILE_CHANGED: 'world:tile-changed',
    WORLD_EXPORTED: 'world:exported',
    GAME_MODE_CHANGED: 'game:mode-changed',
    GAME_OVER: 'game:over',
    GAME_WON: 'game:won',
    PLAYER_DIED: 'player:died',
    PLAYER_JUMP: 'player:jump',
    SCORE_CHANGED: 'score:changed',
    // Combat
    PLAYER_ATTACK: 'player:attack',
    PLAYER_DAMAGED: 'player:damaged',
    ENEMY_KILLED: 'enemy:killed',
    HEART_COLLECTED: 'heart:collected',
    // Defense phase
    BOSS_KILLED: 'boss:killed',
    DEFENSE_PREP_START: 'defense:prep-start',
    DEFENSE_WAVE_START: 'defense:wave-start',
    DEFENSE_VICTORY: 'defense:victory',
    TURRET_PLACED: 'turret:placed',
    BLOCK_PLACED: 'block:placed',
    // Grenade & Drone
    GRENADE_THROWN: 'grenade:thrown',
    DRONE_LAUNCHED: 'drone:launched',
    EXPLOSION: 'explosion',
    // Spectacle hooks (for later polish)
    SPECTACLE_ENTRANCE: 'spectacle:entrance',
    SPECTACLE_ACTION: 'spectacle:action',
    SPECTACLE_HIT: 'spectacle:hit',
};
