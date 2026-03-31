// ── Preloader — load sprites + generate procedural textures ─────────
import { Scene } from 'phaser';
import {
    TILE_SIZE,
    COLORS,
    SPRITE_FRAME_SIZE,
    SPRITE_TOTAL_FRAMES,
    BREEDER_ATTACK_FRAMES,
    MIG_SPRITES,
    BREEDER_SPRITES,
    BIRDWING_SPRITES,
    MUN_SPRITES,
    WARMACHINE_SPRITES,
    NUNA_SPRITES,
    DRAKO_SPRITES,
    ENEMY,
    Biome,
    BIOME_TILESET,
} from '../core/Constants';
import { AudioManager } from '../systems/AudioManager';

/** Helper: load a full 5-action sprite set (idle/run/walk/jump/attack) */
function loadCharacter(scene: Scene, sprites: Record<string, string>, folder: string): void {
    const S = SPRITE_FRAME_SIZE;
    scene.load.spritesheet(sprites.IDLE, `sprites/${folder}/idle.png`, { frameWidth: S, frameHeight: S });
    scene.load.spritesheet(sprites.RUN, `sprites/${folder}/run.png`, { frameWidth: S, frameHeight: S });
    scene.load.spritesheet(sprites.WALK, `sprites/${folder}/walk.png`, { frameWidth: S, frameHeight: S });
    scene.load.spritesheet(sprites.JUMP, `sprites/${folder}/jump.png`, { frameWidth: S, frameHeight: S });
    scene.load.spritesheet(sprites.ATTACK, `sprites/${folder}/attack.png`, { frameWidth: S, frameHeight: S });
}

/** Helper: create standard 5-anim set for a character */
function createCharacterAnims(scene: Scene, prefix: string, sprites: Record<string, string>, rate: number, skipAttack = false): void {
    const end = SPRITE_TOTAL_FRAMES - 1;
    scene.anims.create({ key: `${prefix}-idle-anim`, frames: scene.anims.generateFrameNumbers(sprites.IDLE, { start: 0, end }), frameRate: rate, repeat: -1 });
    scene.anims.create({ key: `${prefix}-run-anim`, frames: scene.anims.generateFrameNumbers(sprites.RUN, { start: 0, end }), frameRate: rate * 1.2, repeat: -1 });
    scene.anims.create({ key: `${prefix}-walk-anim`, frames: scene.anims.generateFrameNumbers(sprites.WALK, { start: 0, end }), frameRate: rate, repeat: -1 });
    scene.anims.create({ key: `${prefix}-jump-anim`, frames: scene.anims.generateFrameNumbers(sprites.JUMP, { start: 0, end }), frameRate: rate, repeat: 0 });
    if (!skipAttack) {
        scene.anims.create({ key: `${prefix}-attack-anim`, frames: scene.anims.generateFrameNumbers(sprites.ATTACK, { start: 0, end }), frameRate: rate * 1.5, repeat: 0 });
    }
}

export class Preloader extends Scene {
    constructor() {
        super('Preloader');
    }

    preload(): void {
        // ── Load all biome tilesets ──────────────────────────────────
        for (const biome of Object.values(Biome)) {
            const info = BIOME_TILESET[biome];
            const folder = biome; // folder name matches biome key
            for (let r = 0; r < info.rows; r++) {
                for (let c = 0; c < info.cols; c++) {
                    this.load.image(
                        `${info.prefix}-${r}_${c}`,
                        `tiles/${folder}/${info.prefix}_${r}_${c}.png`
                    );
                }
            }
        }

        // ── Item sprites ─────────────────────────────────────────
        this.load.image('drone-sprite', 'sprites/drone.png');
        this.load.image('grenade-sprite', 'sprites/grenade.png');

        // ── Forest tileable background ─────────────────────────────
        this.load.image('forest-bg', 'tiles/tileableforest.png');

        // ── BGM audio ────────────────────────────────────────────
        AudioManager.preload(this);

        // ── Characters ─────────────────────────────────────────────
        loadCharacter(this, MIG_SPRITES, 'mig');
        loadCharacter(this, BREEDER_SPRITES, 'breeder');
        loadCharacter(this, BIRDWING_SPRITES, 'birdwing');
        loadCharacter(this, MUN_SPRITES, 'mun');
        loadCharacter(this, WARMACHINE_SPRITES, 'warmachine');
        loadCharacter(this, NUNA_SPRITES, 'nuna');
        loadCharacter(this, DRAKO_SPRITES, 'drako');

        // Breeder attack override — different frame height (1280×1024 = 5×4 = 20 frames)
        this.load.spritesheet(BREEDER_SPRITES.ATTACK, 'sprites/breeder/attack.png', {
            frameWidth: SPRITE_FRAME_SIZE,
            frameHeight: 256,
        });

        // Turret spritesheet — 8 frames in a row (1536×1024, 192px per frame)
        // Content sits in rows ~409-551, so origin needs adjustment
        this.load.spritesheet('turret-sheet', 'sprites/turret.png', {
            frameWidth: 192,
            frameHeight: 1024,
        });
    }

    create(): void {
        this.createAnimations();
        this.generateTileTextures();
        this.scene.start('Game');
    }

    private createAnimations(): void {
        const rate = ENEMY.ANIM_RATE;

        // MIG — custom attack with wind-up speed
        const end = SPRITE_TOTAL_FRAMES - 1;
        this.anims.create({ key: 'mig-idle-anim', frames: this.anims.generateFrameNumbers(MIG_SPRITES.IDLE, { start: 0, end }), frameRate: rate, repeat: -1 });
        this.anims.create({ key: 'mig-run-anim', frames: this.anims.generateFrameNumbers(MIG_SPRITES.RUN, { start: 0, end }), frameRate: rate * 1.2, repeat: -1 });
        this.anims.create({ key: 'mig-walk-anim', frames: this.anims.generateFrameNumbers(MIG_SPRITES.WALK, { start: 0, end }), frameRate: rate, repeat: -1 });
        this.anims.create({ key: 'mig-jump-anim', frames: this.anims.generateFrameNumbers(MIG_SPRITES.JUMP, { start: 0, end }), frameRate: rate, repeat: 0 });
        // MIG attack — fast swing, very quick wind-up
        const attackFrames = this.anims.generateFrameNumbers(MIG_SPRITES.ATTACK, { start: 0, end });
        const windUpEnd = Math.floor(SPRITE_TOTAL_FRAMES * 0.3);
        const normalMs = 1000 / (rate * 3);   // 2x faster swing
        const fastMs = normalMs * 0.25;        // very fast wind-up
        for (let i = 0; i < attackFrames.length; i++) {
            (attackFrames[i] as Phaser.Types.Animations.AnimationFrame).duration = i < windUpEnd ? fastMs : normalMs;
        }
        this.anims.create({ key: 'mig-attack-anim', frames: attackFrames, repeat: 0 });

        // Breeder — custom attack frame count (skip standard attack, create with correct 20 frames)
        createCharacterAnims(this, 'breeder', BREEDER_SPRITES, rate, true);
        this.anims.create({ key: 'breeder-attack-anim', frames: this.anims.generateFrameNumbers(BREEDER_SPRITES.ATTACK, { start: 0, end: BREEDER_ATTACK_FRAMES - 1 }), frameRate: rate * 1.5, repeat: 0 });

        // Standard characters
        createCharacterAnims(this, 'birdwing', BIRDWING_SPRITES, rate);
        createCharacterAnims(this, 'mun', MUN_SPRITES, rate);
        createCharacterAnims(this, 'warmachine', WARMACHINE_SPRITES, rate);
        createCharacterAnims(this, 'nuna', NUNA_SPRITES, rate);
        // Override nuna run with much faster feet animation
        this.anims.remove('nuna-run-anim');
        this.anims.create({
            key: 'nuna-run-anim',
            frames: this.anims.generateFrameNumbers(NUNA_SPRITES.RUN, { start: 0, end: SPRITE_TOTAL_FRAMES - 1 }),
            frameRate: rate * 2.5,  // 25 fps — fast scrambling feet
            repeat: -1,
        });

        // DRAKO — own recolored sprites (black body, blue armor)
        createCharacterAnims(this, 'drako', DRAKO_SPRITES, rate);
        this.anims.remove('drako-run-anim');
        this.anims.create({
            key: 'drako-run-anim',
            frames: this.anims.generateFrameNumbers(DRAKO_SPRITES.RUN, { start: 0, end: SPRITE_TOTAL_FRAMES - 1 }),
            frameRate: rate * 2.5,
            repeat: -1,
        });
    }

    // ── Procedural tile textures (spawn markers + heart only) ────────
    private generateTileTextures(): void {
        const S = TILE_SIZE;

        this.makeTexture('tile-enemy-spawn', S, S, (g) => {
            g.fillStyle(COLORS.SPAWN_RED, 0.35);
            g.fillRect(0, 0, S, S);
            g.lineStyle(2, COLORS.ENEMY_RED, 0.9);
            g.strokeRect(2, 2, S - 4, S - 4);
            g.lineStyle(2, COLORS.ENEMY_RED, 0.8);
            g.lineBetween(8, 8, S - 8, S - 8);
            g.lineBetween(S - 8, 8, 8, S - 8);
        });

        this.makeTexture('tile-player-spawn', S, S, (g) => {
            g.fillStyle(COLORS.SPAWN_GREEN, 0.25);
            g.fillRect(0, 0, S, S);
            g.lineStyle(2, COLORS.SPAWN_GREEN, 0.9);
            g.strokeRect(2, 2, S - 4, S - 4);
            g.fillStyle(COLORS.SPAWN_GREEN, 0.8);
            g.fillTriangle(S / 2, 10, S / 2 - 14, S / 2, S / 2 + 14, S / 2);
            g.fillRect(S / 2 - 5, S / 2, 10, S * 0.35);
        });

        const HS = 40;
        this.makeTexture('heart', HS, HS, (g) => {
            g.fillStyle(0xff2266);
            g.fillCircle(HS * 0.3, HS * 0.3, HS * 0.22);
            g.fillCircle(HS * 0.7, HS * 0.3, HS * 0.22);
            g.fillTriangle(HS * 0.08, HS * 0.38, HS * 0.92, HS * 0.38, HS * 0.5, HS * 0.92);
            g.fillStyle(0xff6699, 0.6);
            g.fillCircle(HS * 0.35, HS * 0.26, HS * 0.1);
        });
    }

    private makeTexture(key: string, w: number, h: number, draw: (g: Phaser.GameObjects.Graphics) => void): void {
        const g = this.add.graphics();
        draw(g);
        g.generateTexture(key, w, h);
        g.destroy();
    }
}
