// ── Main Game Scene — world gen + editor + play ─────────────────────
import { Scene } from 'phaser';
import {
    TILE_SIZE,
    COLORS,
    GRAVITY,
    GAME_HEIGHT,
    GameMode,
    UI_PANEL_WIDTH,
    UI_PADDING,
    UI_FONT,
    UI_FONT_SIZE,
    GEN_ROWS,
    TILE_EMPTY,
    TILE_ENEMY_SPAWN,
    isTileSolid,
    isWoodTile,
    ENEMY_DAMAGE,
    HP_BAR,
    HEART_HEAL,
    HEART_SIZE,
    HEART_SPAWN_CHANCE,
    SLASH_PARTICLE_COUNT,
    SLASH_PARTICLE_SPEED,
    SLASH_PARTICLE_LIFE,
    SLASH_PARTICLE_SIZE,
    SLASH_COLORS,
    ENEMY_SCORE,
    MUN_PROJECTILE,
    PLAYER_PROJECTILE,
    NUNA,
    PARALLAX,
    DUST,
    SCORE_POPUP,
    SCENE_FADE_MS,
    Biome,
    setActiveBiome,
    getActiveBiome,
    FOREST_COLORS,
    FOREST_PARALLAX,
    GAME_WIDTH,
    BIOME_TILESET,
    deleteTileForBiome,
    POWER_SCALING,
    ENEMY,
    GRENADE,
    DRONE,
    DRAKO,
    NUNA_SPRITES,
    DRAKO_SPRITES,
} from '../core/Constants';
import { EventBus, EVENTS } from '../core/EventBus';
import { GameState } from '../core/GameState';
import { generateWorld } from '../objects/WorldGenerator';
import { Player } from '../objects/Player';
import { Enemy } from '../objects/Enemy';
import { Nuna, CompanionConfig } from '../objects/Nuna';
import { TileEditor } from '../systems/TileEditor';
import { DefenseSystem } from '../systems/DefensePhase';
import { AudioManager } from '../systems/AudioManager';
import { Turret } from '../objects/Turret';
import { DefensePhase } from '../core/Constants';

export class Game extends Scene {
    private state = GameState.instance;
    private tileEditor!: TileEditor;
    private player: Player | null = null;
    private nuna: Nuna | null = null;
    private drako: Nuna | null = null;
    private enemies: Enemy[] = [];
    private hearts: Phaser.GameObjects.Sprite[] = [];
    private colliders: Phaser.Physics.Arcade.Collider[] = [];
    private platformGroup!: Phaser.Physics.Arcade.StaticGroup;
    private enemyGroup!: Phaser.Physics.Arcade.Group;
    private heartGroup!: Phaser.Physics.Arcade.StaticGroup;

    // Pickup crates (FPV / GREN)
    private pickupCrates: Phaser.GameObjects.Container[] = [];
    private pickupGroup!: Phaser.Physics.Arcade.StaticGroup;

    // UI elements (fixed to camera)
    private uiContainer!: Phaser.GameObjects.Container;
    private playToggleBtn!: Phaser.GameObjects.Container;
    private modeText!: Phaser.GameObjects.Text;

    // Sliders stored as value refs
    private sliderDensity = 0.5;
    private sliderTerrain = 0.5;
    private sliderEnemy = 0.3;
    private sliderLength = 0.5;
    private selectedBiome: Biome = Biome.CITY3;
    private biomeLabel!: Phaser.GameObjects.Text;

    // HP bar (visible in play mode)
    private hpBarContainer!: Phaser.GameObjects.Container;
    private hpBarFill!: Phaser.GameObjects.Graphics;
    private hpText!: Phaser.GameObjects.Text;
    // Nuna HP bar
    private nunaHpBarFill!: Phaser.GameObjects.Graphics;
    private nunaHpText!: Phaser.GameObjects.Text;
    // Drako HP bar
    private drakoHpBarFill!: Phaser.GameObjects.Graphics;
    private drakoHpText!: Phaser.GameObjects.Text;

    // Defense system
    private defenseSystem!: DefenseSystem;
    // Audio
    private audioManager!: AudioManager;

    // Background & parallax
    private bgGfx!: Phaser.GameObjects.Graphics;
    private starLayer!: Phaser.GameObjects.Container;
    private cityFarLayer!: Phaser.GameObjects.Graphics;
    private cityNearLayer!: Phaser.GameObjects.Graphics;
    // Forest tileable background
    private forestBgTiles: Phaser.GameObjects.TileSprite | null = null;
    // Forest parallax layers
    private treeFarLayer!: Phaser.GameObjects.Graphics;
    private treeMidLayer!: Phaser.GameObjects.Graphics;
    private treeNearLayer!: Phaser.GameObjects.Graphics;
    private fogLayer!: Phaser.GameObjects.Graphics;
    // Landing dust tracking
    private playerWasAirborne = false;
    private nunaWasAirborne = false;
    private drakoWasAirborne = false;

    // Grenade system
    private grenadeCount = GRENADE.MAX_COUNT;
    private grenadeAiming = false;           // true while G is held
    private grenadeAimLine: Phaser.GameObjects.Graphics | null = null;
    private grenades: Phaser.GameObjects.Image[] = [];
    private keyG!: Phaser.Input.Keyboard.Key;

    // FPV Drone system
    private droneCount = DRONE.MAX_COUNT;
    private activeDrone: Phaser.GameObjects.Image | null = null;
    private droneGlow: Phaser.GameObjects.Rectangle | null = null;
    private droneTrailTimer = 0;
    private isDroneMode = false;
    private keyF!: Phaser.Input.Keyboard.Key;

    // Ability HUD
    private abilityText: Phaser.GameObjects.Text | null = null;

    // Regular-phase building
    private keyC!: Phaser.Input.Keyboard.Key;
    private keyT!: Phaser.Input.Keyboard.Key;
    private regularTurret: Turret | null = null;
    private regularTurretProjectiles: Phaser.GameObjects.Rectangle[] = [];

    constructor() {
        super('Game');
    }

    create(): void {
        // Reset state
        this.state.reset();

        // Physics gravity
        this.physics.world.gravity.y = GRAVITY;

        // Draw sky background (will scroll)
        this.bgGfx = this.add.graphics();
        this.drawSkyBg(200 * TILE_SIZE); // large enough initial bg

        // Parallax layers
        this.buildParallaxLayers(200 * TILE_SIZE);

        // Tile editor
        this.tileEditor = new TileEditor(this);

        // Defense phase system
        this.defenseSystem = new DefenseSystem(this, this.tileEditor);

        // Audio manager
        this.audioManager = new AudioManager(this);
        this.audioManager.init();

        // Platform group for physics
        this.platformGroup = this.physics.add.staticGroup();
        this.enemyGroup = this.physics.add.group();
        this.heartGroup = this.physics.add.staticGroup();
        this.pickupGroup = this.physics.add.staticGroup();

        // Generate initial world
        this.doGenerate();

        // Build the UI panel
        this.buildUI();

        // Input: edit-mode click
        this.input.on('pointerdown', (pointer: Phaser.Input.Pointer) => {
            if (this.state.mode !== GameMode.EDIT) return;
            const worldX = pointer.worldX;
            const worldY = pointer.worldY;
            const c = Math.floor(worldX / TILE_SIZE);
            const r = Math.floor(worldY / TILE_SIZE);
            this.tileEditor.handleClick(worldX, worldY);
            if (r >= 0 && r < this.state.rows && c >= 0 && c < this.state.cols) {
                this.lastEditedTile = { r, c };
            }
        });

        // EventBus listeners
        EventBus.on(EVENTS.PLAYER_DIED, this.onPlayerDied, this);
        EventBus.on(EVENTS.PLAYER_ATTACK, this.onPlayerAttack, this);
        EventBus.on('nuna:attack', this.onNunaAttack, this);
        EventBus.on('drako:attack', this.onDrakoAttack, this);

        // Grenade / Drone / Build keys
        if (this.input.keyboard) {
            this.keyG = this.input.keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.G, false);
            this.keyF = this.input.keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.F, false);
            this.keyC = this.input.keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.C, false);
            this.keyT = this.input.keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.T, false);
        }

        // Camera
        this.cameras.main.setBackgroundColor(COLORS.VOID);
        this.cameras.main.fadeIn(SCENE_FADE_MS, 0, 0, 0);

        // Build HP bar (hidden until play mode)
        this.buildHpBar();

        // Start in EDIT mode — show full map
        this.enterEditMode();
    }

    private hasWon = false;
    private bossKilled = false;
    private bossSpawnPos: { r: number; c: number } | null = null;
    // Block HP: tracks hits per tile. Key = "r,c", value = hits taken.
    private tileHits = new Map<string, number>();
    private readonly TILE_BREAK_HITS = 2;
    // Player projectiles
    private playerProjectiles: Phaser.GameObjects.Rectangle[] = [];
    // Last edited tile — for flip/delete operations
    private lastEditedTile: { r: number; c: number } | null = null;

    update(_time: number, delta: number): void {
        // Update parallax layers every frame
        this.updateParallax();

        if (this.state.mode === GameMode.PLAY && this.player) {
            // Skip player input during drone mode (player is frozen)
            if (!this.isDroneMode) this.player.update(_time, delta);
            if (this.nuna?.active) {
                this.nuna.update(_time, delta, this.enemies);
            }
            if (this.drako?.active) {
                this.drako.update(_time, delta, this.enemies);
            }
            for (const enemy of this.enemies) {
                if (enemy.active) {
                    // All enemies chase the player
                    if (this.player) {
                        enemy.setChaseTarget(this.player.x, this.player.y);
                    }
                    enemy.update(_time, delta);
                }
            }
            // Clean up enemies that fell off the world
            this.cleanupOffWorldEnemies();
            // MUN projectile collision
            this.checkProjectileHits();
            // Player projectile updates
            this.updatePlayerProjectiles();
            // Update Nuna HUD bar
            this.updateNunaHpBar();
            // Landing dust
            this.checkLandingDust();
            // Grenade & Drone updates
            this.updateGrenadeAiming();
            this.updateGrenades(delta);
            this.updateDrone(delta);
            // Regular-phase building
            this.updateRegularBuilding();
            // Defense phase
            this.defenseSystem.update(delta);
            // Win check
            this.checkWin();
        }
    }

    private checkWin(): void {
        if (this.hasWon) return;
        // Defense phase handles its own victory
        if (this.defenseSystem.currentPhase !== DefensePhase.NONE) return;

        if (!this.player) return;

        // Clamp player to world bounds (left + right edges)
        const worldW = this.state.cols * TILE_SIZE;
        const halfBody = TILE_SIZE * 0.2; // half the player's physics body width
        if (this.player.x < halfBody) {
            this.player.x = halfBody;
            this.player.setVelocityX(0);
        } else if (this.player.x > worldW - halfBody) {
            if (!this.bossKilled) {
                // Can't pass right edge until boss is dead
                this.player.x = worldW - halfBody;
                this.player.setVelocityX(0);
            }
        }
    }

    private checkProjectileHits(): void {
        const projectiles = (this as any)._munProjectiles as Phaser.GameObjects.Rectangle[] | undefined;
        if (!projectiles || !this.player) return;

        for (let i = projectiles.length - 1; i >= 0; i--) {
            const bullet = projectiles[i];
            if (!bullet.active) {
                projectiles.splice(i, 1);
                continue;
            }

            // ── Wall collision — bullets don't pass through tiles ──
            const bCol = Math.floor(bullet.x / TILE_SIZE);
            const bRow = Math.floor(bullet.y / TILE_SIZE);
            if (bRow >= 0 && bRow < this.state.rows && bCol >= 0 && bCol < this.state.cols
                && isTileSolid(this.state.tileMap[bRow][bCol])) {
                // Projectiles chip away at blocks (except bottom row)
                if (bRow < this.state.rows - 1) {
                    const key = `${bRow},${bCol}`;
                    const hits = (this.tileHits.get(key) ?? 0) + 1;
                    this.tileHits.set(key, hits);
                    // Flash the tile to show damage
                    const tx = bCol * TILE_SIZE + TILE_SIZE / 2;
                    const ty = bRow * TILE_SIZE + TILE_SIZE / 2;
                    const sprite = this.tileEditor.getCollidableSprites().find(s =>
                        Math.abs(s.x - tx) < 2 && Math.abs(s.y - ty) < 2
                    );
                    if (sprite) {
                        sprite.setTint(0x00ff66);
                        this.time.delayedCall(100, () => {
                            if (sprite.active) sprite.clearTint();
                        });
                    }
                    if (hits >= this.TILE_BREAK_HITS) {
                        this.tileHits.delete(key);
                        this.tileEditor.removeTile(bRow, bCol);
                        this.defenseSystem.defenseBlocks.delete(key);
                        this.defenseSystem.playerPassableBlocks.delete(key);
                        this.spawnBlockBreakParticles(tx, ty);
                        this.rebuildAllPhysics();
                    }
                }
                // Bullet always stops on wall hit
                projectiles.splice(i, 1);
                bullet.destroy();
                continue;
            }

            const dist = Phaser.Math.Distance.Between(
                bullet.x, bullet.y,
                this.player.x, this.player.y - TILE_SIZE * 0.3
            );
            if (dist < TILE_SIZE * 0.5) {
                // Hit player
                if (!this.player.isInvulnerable) {
                    const dmg = (bullet as any)._damage ?? MUN_PROJECTILE.DAMAGE;
                    this.state.hp -= dmg;
                    if (this.state.hp < 0) this.state.hp = 0;
                    this.player.takeHit(bullet.x);
                    this.updateHpBar();
                    EventBus.emit(EVENTS.PLAYER_DAMAGED);

                    if (this.state.hp <= 0) {
                        this.player.setTint(0xff0000);
                        this.player.setVelocity(0, 0);
                        (this.player.body as Phaser.Physics.Arcade.Body).setAllowGravity(false);
                        this.time.delayedCall(500, () => {
                            EventBus.emit(EVENTS.PLAYER_DIED);
                        });
                    }
                }
                // Destroy bullet
                projectiles.splice(i, 1);
                bullet.destroy();
                continue;
            }

            // Check turret hits (enemy projectiles damage turrets)
            if (this.defenseSystem.currentPhase === DefensePhase.WAVE) {
                let hitTurret = false;
                for (const turret of this.defenseSystem.activeTurrets) {
                    const td = Phaser.Math.Distance.Between(bullet.x, bullet.y, turret.x, turret.y);
                    if (td < TILE_SIZE * 0.7) {
                        const dmg = (bullet as any)._damage ?? MUN_PROJECTILE.DAMAGE;
                        const destroyed = turret.takeDamage(dmg * 0.1); // projectiles do reduced damage to turrets
                        if (destroyed) {
                            this.spawnBlockBreakParticles(turret.x, turret.y);
                            this.defenseSystem.removeTurret(turret);
                            turret.destroy();
                        }
                        projectiles.splice(i, 1);
                        bullet.destroy();
                        hitTurret = true;
                        break;
                    }
                }
                if (hitTurret) continue;
            }

            // Check Nuna hit
            if (this.nuna?.active && !this.nunaInvuln) {
                const nunaDist = Phaser.Math.Distance.Between(
                    bullet.x, bullet.y,
                    this.nuna.x, this.nuna.y - TILE_SIZE * 0.2
                );
                if (nunaDist < TILE_SIZE * 0.5) {
                    const nunaDmg = (bullet as any)._damage ?? MUN_PROJECTILE.DAMAGE;
                    const killed = this.nuna.takeDamage(nunaDmg);
                    this.nunaInvuln = true;
                    this.updateNunaHpBar();
                    this.time.delayedCall(800, () => { this.nunaInvuln = false; });

                    if (killed) {
                        this.spawnDeathParticles(this.nuna.x, this.nuna.y);
                        this.nuna.destroy();
                        this.nuna = null;
                    }

                    projectiles.splice(i, 1);
                    bullet.destroy();
                    continue;
                }
            }

            // Check Drako hit
            if (this.drako?.active && !this.drakoInvuln) {
                const drakoDist = Phaser.Math.Distance.Between(
                    bullet.x, bullet.y,
                    this.drako.x, this.drako.y - TILE_SIZE * 0.2
                );
                if (drakoDist < TILE_SIZE * 0.5) {
                    const drakoDmg = (bullet as any)._damage ?? MUN_PROJECTILE.DAMAGE;
                    const killed = this.drako.takeDamage(drakoDmg);
                    this.drakoInvuln = true;
                    this.updateDrakoHpBar();
                    this.time.delayedCall(800, () => { this.drakoInvuln = false; });

                    if (killed) {
                        this.spawnDeathParticles(this.drako.x, this.drako.y);
                        this.drako.destroy();
                        this.drako = null;
                    }

                    projectiles.splice(i, 1);
                    bullet.destroy();
                }
            }
        }
    }

    // ── World generation ────────────────────────────────────────────
    private doGenerate(): void {
        // Clean previous
        this.tileEditor.clearGrid();
        this.clearEnemies();
        this.clearHearts();
        this.clearColliders();
        if (this.player) {
            this.player.destroy();
            this.player = null;
        }

        setActiveBiome(this.selectedBiome);
        this.state.generatorParams = {
            density: this.sliderDensity,
            terrainStyle: this.sliderTerrain,
            enemyFrequency: this.sliderEnemy,
            levelLength: this.sliderLength,
            biome: this.selectedBiome,
        };

        const world = generateWorld(this.state.generatorParams);
        this.state.tileMap = world.map;
        this.state.cols = world.cols;
        this.state.rows = world.rows;
        this.state.playerSpawnCol = world.playerSpawnCol;
        this.state.playerSpawnRow = world.playerSpawnRow;

        // Update physics world bounds
        const worldW = world.cols * TILE_SIZE;
        const worldH = world.rows * TILE_SIZE;
        this.physics.world.setBounds(0, 0, worldW, worldH + TILE_SIZE * 4);

        // Redraw bg + parallax
        this.bgGfx.clear();
        this.drawSkyBg(worldW);
        this.rebuildParallax(worldW);

        // Build tile sprites
        this.tileEditor.buildGrid();

        EventBus.emit(EVENTS.WORLD_GENERATED);
    }

    // ── Mode switching ──────────────────────────────────────────────
    private enterEditMode(): void {
        this.state.mode = GameMode.EDIT;
        if (this.modeText) this.modeText.setText('Mode: EDIT');

        // Destroy player and Nuna
        if (this.player) {
            this.player.destroy();
            this.player = null;
        }
        if (this.nuna) {
            this.nuna.destroy();
            this.nuna = null;
        }
        if (this.drako) {
            this.drako.destroy();
            this.drako = null;
        }
        this.nunaInvuln = false;
        this.drakoInvuln = false;
        this.clearEnemies();
        this.clearHearts();
        this.clearPickupCrates();
        this.clearColliders();

        // Clean up grenades, drone, turret
        for (const g of this.grenades) g.destroy();
        this.grenades = [];
        if (this.activeDrone) { this.activeDrone.destroy(); this.activeDrone = null; }
        if (this.droneGlow) { this.droneGlow.destroy(); this.droneGlow = null; }
        this.isDroneMode = false;
        this.grenadeAimLine?.destroy();
        this.grenadeAimLine = null;
        this.grenadeAiming = false;
        if (this.regularTurret) { this.regularTurret.destroy(); this.regularTurret = null; }
        for (const p of this.regularTurretProjectiles) p.destroy();
        this.regularTurretProjectiles = [];
        if (this.abilityText) { this.abilityText.setVisible(false); }

        // Show editor panel, hide play toggle + HP bar
        if (this.uiContainer) this.uiContainer.setVisible(true);
        if (this.playToggleBtn) this.playToggleBtn.setVisible(false);
        if (this.hpBarContainer) this.hpBarContainer.setVisible(false);

        // Camera: show map overview, allow scroll
        const cam = this.cameras.main;
        cam.stopFollow();
        cam.setScroll(0, 0);
        cam.setZoom(1);
        cam.setBounds(0, 0, this.state.cols * TILE_SIZE, this.state.rows * TILE_SIZE);

        // Enable camera drag
        this.input.on('pointermove', this.handleCameraDrag, this);

        EventBus.emit(EVENTS.GAME_MODE_CHANGED, GameMode.EDIT);
    }

    private enterPlayMode(): void {
        this.state.mode = GameMode.PLAY;
        this.hasWon = false;
        this.tileHits.clear();
        if (this.modeText) this.modeText.setText('Mode: PLAY');

        // Hide editor panel, show small edit button + HP bar
        if (this.uiContainer) this.uiContainer.setVisible(false);
        if (this.playToggleBtn) this.playToggleBtn.setVisible(true);
        if (this.hpBarContainer) this.hpBarContainer.setVisible(true);

        // Reset HP
        this.state.hp = this.state.maxHp;
        this.updateHpBar();

        // Reset grenades & drones
        this.grenadeCount = GRENADE.MAX_COUNT;
        this.droneCount = DRONE.MAX_COUNT;
        this.isDroneMode = false;
        this.activeDrone = null;
        this.grenadeAiming = false;
        this.regularTurret = null;
        this.updateAbilityHud();

        // Remove camera drag
        this.input.off('pointermove', this.handleCameraDrag, this);

        // Rebuild colliders
        this.rebuildColliders();

        // Spawn player
        this.player = new Player(this, this.state.playerSpawnCol, this.state.playerSpawnRow);

        // Spawn NUNA (companion dog) next to player
        this.nuna = new Nuna(
            this,
            this.player.x - TILE_SIZE,
            this.player.y,
            this.player
        );

        // Spawn DRAKO (second companion dog) — black body, blue armor
        const drakoConfig: CompanionConfig = {
            name: 'drako',
            animPrefix: 'drako',
            idleTexture: DRAKO_SPRITES.IDLE,
            attackEvent: 'drako:attack',
            stats: DRAKO,
        };
        this.drako = new Nuna(
            this,
            this.player.x - TILE_SIZE * 2,
            this.player.y,
            this.player,
            drakoConfig
        );

        // Spawn enemies, hearts, and pickup crates
        this.spawnEnemies();
        this.spawnHearts();
        this.spawnPickupCrates();

        // Collide player with platform group (skips passable defense blocks)
        const playerCollider = this.physics.add.collider(
            this.player, this.platformGroup, undefined,
            this.playerPlatformProcess as Phaser.Types.Physics.Arcade.ArcadePhysicsCallback, this
        );
        this.colliders.push(playerCollider);

        // Collide NUNA with platform group
        const nunaCollider = this.physics.add.collider(this.nuna, this.platformGroup);
        this.colliders.push(nunaCollider);

        // Collide DRAKO with platform group
        const drakoCollider = this.physics.add.collider(this.drako, this.platformGroup);
        this.colliders.push(drakoCollider);

        // Collide enemies with platform group
        const enemyPlatformCollider = this.physics.add.collider(this.enemyGroup, this.platformGroup);
        this.colliders.push(enemyPlatformCollider);

        // Player overlaps enemy → damage
        const playerEnemyOverlap = this.physics.add.overlap(
            this.player,
            this.enemyGroup,
            this.onPlayerHitEnemy as Phaser.Types.Physics.Arcade.ArcadePhysicsCallback,
            undefined,
            this
        );
        this.colliders.push(playerEnemyOverlap);

        // Player overlaps heart → heal
        const playerHeartOverlap = this.physics.add.overlap(
            this.player,
            this.heartGroup,
            this.onPlayerCollectHeart as Phaser.Types.Physics.Arcade.ArcadePhysicsCallback,
            undefined,
            this
        );
        this.colliders.push(playerHeartOverlap);

        // Player overlaps pickup crate
        const playerPickupOverlap = this.physics.add.overlap(
            this.player,
            this.pickupGroup,
            this.onPlayerCollectPickup as Phaser.Types.Physics.Arcade.ArcadePhysicsCallback,
            undefined,
            this
        );
        this.colliders.push(playerPickupOverlap);

        // Nuna overlaps enemy → Nuna takes damage
        const nunaEnemyOverlap = this.physics.add.overlap(
            this.nuna,
            this.enemyGroup,
            this.onNunaHitEnemy as Phaser.Types.Physics.Arcade.ArcadePhysicsCallback,
            undefined,
            this
        );
        this.colliders.push(nunaEnemyOverlap);

        // Drako overlaps enemy → Drako takes damage
        const drakoEnemyOverlap = this.physics.add.overlap(
            this.drako,
            this.enemyGroup,
            this.onDrakoHitEnemy as Phaser.Types.Physics.Arcade.ArcadePhysicsCallback,
            undefined,
            this
        );
        this.colliders.push(drakoEnemyOverlap);

        // Camera follow
        const cam = this.cameras.main;
        const worldW = this.state.cols * TILE_SIZE;
        const worldH = this.state.rows * TILE_SIZE;
        cam.setBounds(0, 0, worldW, worldH);
        cam.startFollow(this.player, true, 0.08, 0.08);

        // Update companion HP bars
        this.updateNunaHpBar();
        this.updateDrakoHpBar();

        // Wire defense system
        this.defenseSystem.init(
            this.enemies,
            this.enemyGroup,
            this.platformGroup,
            () => this.player,
            () => this.rebuildAllPhysics(),
        );

        EventBus.emit(EVENTS.GAME_MODE_CHANGED, GameMode.PLAY);
    }

    private spawnEnemies(): void {
        this.clearEnemies();
        const map = this.state.tileMap;

        // Collect all spawn positions
        const spawnPoints: { r: number; c: number }[] = [];
        for (let r = 0; r < this.state.rows; r++) {
            for (let c = 0; c < this.state.cols; c++) {
                if (map[r][c] === TILE_ENEMY_SPAWN) {
                    spawnPoints.push({ r, c });
                }
            }
        }

        // Last spawn point → Birdwing boss
        let bossSpawn: { r: number; c: number } | null = null;
        if (spawnPoints.length > 0) {
            // Rightmost spawn point = boss
            spawnPoints.sort((a, b) => a.c - b.c);
            bossSpawn = spawnPoints.pop()!;
        }

        // Spawn regular enemies (breeder/mun)
        for (const sp of spawnPoints) {
            const enemy = new Enemy(this, sp.c, sp.r);
            this.enemyGroup.add(enemy);
            this.enemies.push(enemy);
        }

        // Spawn Birdwing boss at the end
        if (bossSpawn) {
            this.bossSpawnPos = bossSpawn;
            this.bossKilled = false;
            const boss = new Enemy(this, bossSpawn.c, bossSpawn.r, 'birdwing');
            this.enemyGroup.add(boss);
            this.enemies.push(boss);
        }
    }

    private clearEnemies(): void {
        for (const e of this.enemies) {
            e.destroy();
        }
        this.enemies = [];
        this.enemyGroup?.clear(true, true);
    }

    /** Push enemies back into the world if they walk off-screen; destroy only if fallen below */
    private cleanupOffWorldEnemies(): void {
        const worldH = this.state.rows * TILE_SIZE;
        const worldW = this.state.cols * TILE_SIZE;
        for (let i = this.enemies.length - 1; i >= 0; i--) {
            const e = this.enemies[i];
            if (!e.active) {
                this.enemies.splice(i, 1);
                e.destroy();
                continue;
            }
            // Fell off the bottom — destroy
            if (e.y > worldH + TILE_SIZE * 5) {
                this.enemies.splice(i, 1);
                e.destroy();
                continue;
            }
            // Walked off left edge — push back
            if (e.x < 0) {
                e.x = TILE_SIZE;
                e.setVelocityX(Math.abs(e.body?.velocity.x ?? ENEMY.SPEED));
            }
            // Walked off right edge — push back
            if (e.x > worldW) {
                e.x = worldW - TILE_SIZE;
                e.setVelocityX(-Math.abs(e.body?.velocity.x ?? ENEMY.SPEED));
            }
        }
    }

    // ── Hearts ───────────────────────────────────────────────────────
    private spawnHearts(): void {
        this.clearHearts();
        const map = this.state.tileMap;
        for (let r = 1; r < this.state.rows; r++) {
            for (let c = 0; c < this.state.cols; c++) {
                // Spawn hearts above ground-top tiles randomly
                if (
                    isTileSolid(map[r][c]) &&
                    map[r - 1][c] === TILE_EMPTY &&
                    Math.random() < HEART_SPAWN_CHANCE
                ) {
                    const x = c * TILE_SIZE + TILE_SIZE / 2;
                    const y = (r - 1) * TILE_SIZE + TILE_SIZE / 2;
                    const heart = this.heartGroup.create(x, y, 'heart') as Phaser.Physics.Arcade.Sprite;
                    heart.setDisplaySize(HEART_SIZE, HEART_SIZE);
                    heart.refreshBody();
                    // Bobbing animation
                    this.tweens.add({
                        targets: heart,
                        y: y - 6,
                        duration: 800,
                        yoyo: true,
                        repeat: -1,
                        ease: 'Sine.easeInOut',
                    });
                    this.hearts.push(heart);
                }
            }
        }
    }

    private clearHearts(): void {
        for (const h of this.hearts) {
            h.destroy();
        }
        this.hearts = [];
        this.heartGroup?.clear(true, true);
    }

    private onPlayerCollectHeart = (_player: Phaser.GameObjects.GameObject, heartObj: Phaser.GameObjects.GameObject): void => {
        const heart = heartObj as Phaser.Physics.Arcade.Sprite;

        // Remove from array
        const idx = this.hearts.indexOf(heart);
        if (idx >= 0) this.hearts.splice(idx, 1);

        // Heal player
        this.state.hp = Math.min(this.state.hp + HEART_HEAL, this.state.maxHp);
        this.updateHpBar();

        // Revive NUNA if dead
        if (!this.nuna && this.player) {
            this.nuna = new Nuna(
                this,
                this.player.x - TILE_SIZE,
                this.player.y,
                this.player
            );
            // Add colliders for revived Nuna
            const nunaCol = this.physics.add.collider(this.nuna, this.platformGroup);
            this.colliders.push(nunaCol);
            const nunaOverlap = this.physics.add.overlap(
                this.nuna,
                this.enemyGroup,
                this.onNunaHitEnemy as Phaser.Types.Physics.Arcade.ArcadePhysicsCallback,
                undefined,
                this
            );
            this.colliders.push(nunaOverlap);
            this.updateNunaHpBar();
        } else if (this.nuna?.active) {
            // Also heal Nuna a bit
            this.nuna.hp = Math.min(this.nuna.hp + HEART_HEAL, this.nuna.maxHp);
            this.updateNunaHpBar();
        }

        // Revive DRAKO if dead
        if (!this.drako && this.player) {
            const drakoCfg: CompanionConfig = {
                name: 'drako',
                animPrefix: 'drako',
                idleTexture: DRAKO_SPRITES.IDLE,
                attackEvent: 'drako:attack',
                stats: DRAKO,
            };
            this.drako = new Nuna(
                this,
                this.player.x - TILE_SIZE * 2,
                this.player.y,
                this.player,
                drakoCfg
            );
            const drakoCol = this.physics.add.collider(this.drako, this.platformGroup);
            this.colliders.push(drakoCol);
            const drakoOverlap = this.physics.add.overlap(
                this.drako,
                this.enemyGroup,
                this.onDrakoHitEnemy as Phaser.Types.Physics.Arcade.ArcadePhysicsCallback,
                undefined,
                this
            );
            this.colliders.push(drakoOverlap);
            this.updateDrakoHpBar();
        } else if (this.drako?.active) {
            this.drako.hp = Math.min(this.drako.hp + HEART_HEAL, this.drako.maxHp);
            this.updateDrakoHpBar();
        }

        // Quick scale-up + fade effect
        this.tweens.add({
            targets: heart,
            scaleX: heart.scaleX * 1.5,
            scaleY: heart.scaleY * 1.5,
            alpha: 0,
            duration: 200,
            ease: 'Quad.easeOut',
            onComplete: () => heart.destroy(),
        });

        EventBus.emit(EVENTS.HEART_COLLECTED);
    };

    // ── Pickup Crates (FPV / GREN) ──────────────────────────────────────
    private spawnPickupCrates(): void {
        this.clearPickupCrates();
        const map = this.state.tileMap;
        const crateChance = 0.025; // per ground-top tile

        for (let r = 1; r < this.state.rows; r++) {
            for (let c = 0; c < this.state.cols; c++) {
                if (!isTileSolid(map[r][c])) continue;
                if (map[r - 1][c] !== TILE_EMPTY) continue;
                if (Math.random() > crateChance) continue;

                const type = Math.random() < 0.5 ? 'FPV' : 'GREN';
                const x = c * TILE_SIZE + TILE_SIZE / 2;
                const y = (r - 1) * TILE_SIZE + TILE_SIZE / 2;

                // Create crate visual
                const boxSize = TILE_SIZE * 0.6;
                const boxColor = type === 'FPV' ? 0xff8800 : 0x44aa00;
                const box = this.add.rectangle(0, 0, boxSize, boxSize, boxColor, 0.85);
                box.setStrokeStyle(2, 0xffffff, 0.6);
                const label = this.add.text(0, 0, type, {
                    fontFamily: 'Arial Black',
                    fontSize: '9px',
                    color: '#ffffff',
                    stroke: '#000000',
                    strokeThickness: 2,
                }).setOrigin(0.5);

                const container = this.add.container(x, y, [box, label]);
                container.setDepth(75);
                container.setSize(boxSize, boxSize);
                (container as any)._pickupType = type;

                // Add to physics for overlap detection
                this.physics.add.existing(container, true); // static
                this.pickupGroup.add(container);
                this.pickupCrates.push(container);
            }
        }
    }

    private clearPickupCrates(): void {
        for (const c of this.pickupCrates) c.destroy();
        this.pickupCrates = [];
        this.pickupGroup?.clear(true, true);
    }

    private onPlayerCollectPickup = (_player: Phaser.GameObjects.GameObject, crateObj: Phaser.GameObjects.GameObject): void => {
        const crate = crateObj as Phaser.GameObjects.Container;
        const type = (crate as any)._pickupType as string;

        // Remove from array
        const idx = this.pickupCrates.indexOf(crate);
        if (idx >= 0) this.pickupCrates.splice(idx, 1);

        if (type === 'FPV') {
            this.droneCount += 2;
        } else {
            this.grenadeCount += 2;
        }
        this.updateAbilityHud();

        // Popup text
        const popupText = type === 'FPV' ? '+2 DRONE' : '+2 GRENADE';
        const popupColor = type === 'FPV' ? '#ff8800' : '#44ff00';
        const popup = this.add.text(crate.x, crate.y - 10, popupText, {
            fontFamily: 'Arial Black',
            fontSize: '14px',
            color: popupColor,
            stroke: '#000000',
            strokeThickness: 3,
        }).setOrigin(0.5).setDepth(100);
        this.tweens.add({
            targets: popup,
            y: crate.y - 40,
            alpha: 0,
            duration: 800,
            ease: 'Power2',
            onComplete: () => popup.destroy(),
        });

        // Scale up + fade
        this.tweens.add({
            targets: crate,
            scaleX: 1.5, scaleY: 1.5, alpha: 0,
            duration: 200,
            onComplete: () => crate.destroy(),
        });

        EventBus.emit(EVENTS.HEART_COLLECTED); // reuse the cheerful pickup sound
    };

    /** Process callback: skip collision if the platform tile is a passable defense block */
    private playerPlatformProcess = (_player: any, platform: any): boolean => {
        return !this.defenseSystem.isPassableForPlayer(platform.x, platform.y);
    };

    private enemyHitCooldowns = new Map<Enemy, number>();

    private onPlayerHitEnemy = (_player: Phaser.GameObjects.GameObject, _enemy: Phaser.GameObjects.GameObject): void => {
        if (!this.player) return;

        // If player is attacking, damage the enemy (debounced per-enemy)
        if (this.player.isAttacking) {
            const enemy = _enemy as Enemy;
            const now = this.time.now;
            const lastHit = this.enemyHitCooldowns.get(enemy) ?? 0;
            if (now - lastHit < 300) return; // 300ms cooldown per enemy
            this.enemyHitCooldowns.set(enemy, now);
            this.damageEnemy(enemy);
            return;
        }

        // If invulnerable, ignore
        if (this.player.isInvulnerable) return;

        // Take damage
        this.state.hp -= ENEMY_DAMAGE;
        this.updateHpBar();

        // Knockback + flash
        this.player.takeHit(_enemy.body!.position.x);

        // Camera shake on hit
        this.cameras.main.shake(150, 0.012);

        // Dead?
        if (this.state.hp <= 0) {
            this.state.hp = 0;
            this.updateHpBar();
            this.time.delayedCall(300, () => {
                EventBus.emit(EVENTS.PLAYER_DIED);
            });
        }
    };

    private nunaInvuln = false;
    private onNunaHitEnemy = (_nunaObj: Phaser.GameObjects.GameObject, _enemyObj: Phaser.GameObjects.GameObject): void => {
        if (!this.nuna || this.nunaInvuln) return;

        // Nuna takes damage from touching enemies
        const killed = this.nuna.takeDamage(ENEMY_DAMAGE);
        this.nunaInvuln = true;
        this.updateNunaHpBar();

        // Brief invulnerability
        this.time.delayedCall(800, () => {
            this.nunaInvuln = false;
        });

        // Knockback
        const enemy = _enemyObj as Enemy;
        const dir = this.nuna.x < enemy.x ? -1 : 1;
        this.nuna.setVelocityX(300 * dir);
        this.nuna.setVelocityY(-200);

        if (killed) {
            // Nuna dies — play death effect
            this.spawnDeathParticles(this.nuna.x, this.nuna.y);
            this.nuna.destroy();
            this.nuna = null;
        }
    };

    private onNunaAttack = (data: { x: number; y: number; range: number }): void => {
        // NUNA's bite — powerful burst at impact point
        this.spawnBiteExplosion(data.x, data.y);
        for (const enemy of [...this.enemies]) {
            if (!enemy.active) continue;
            const dist = Phaser.Math.Distance.Between(data.x, data.y, enemy.x, enemy.y);
            if (dist <= data.range) {
                this.damageEnemy(enemy, 4); // Nuna bites hard — 4x damage
            }
        }
    };

    // ── DRAKO (second companion dog) ─────────────────────────────────
    private drakoInvuln = false;
    private onDrakoHitEnemy = (_drakoObj: Phaser.GameObjects.GameObject, _enemyObj: Phaser.GameObjects.GameObject): void => {
        if (!this.drako || this.drakoInvuln) return;

        const killed = this.drako.takeDamage(ENEMY_DAMAGE);
        this.drakoInvuln = true;
        this.updateDrakoHpBar();

        this.time.delayedCall(800, () => {
            this.drakoInvuln = false;
        });

        const enemy = _enemyObj as Enemy;
        const dir = this.drako.x < enemy.x ? -1 : 1;
        this.drako.setVelocityX(300 * dir);
        this.drako.setVelocityY(-200);

        if (killed) {
            this.spawnDeathParticles(this.drako.x, this.drako.y);
            this.drako.destroy();
            this.drako = null;
        }
    };

    private onDrakoAttack = (data: { x: number; y: number; range: number }): void => {
        this.spawnBiteExplosion(data.x, data.y);
        for (const enemy of [...this.enemies]) {
            if (!enemy.active) continue;
            const dist = Phaser.Math.Distance.Between(data.x, data.y, enemy.x, enemy.y);
            if (dist <= data.range) {
                this.damageEnemy(enemy, 4);
            }
        }
    };

    private spawnBiteExplosion(x: number, y: number): void {
        const biteColors = [0xffaa00, 0xff6600, 0xffcc44, 0xff4400, 0xffffaa];
        const count = 16;
        // Central flash
        const flash = this.add.circle(x, y, TILE_SIZE * 0.4, 0xffcc00, 0.8);
        flash.setDepth(91);
        this.tweens.add({
            targets: flash,
            scaleX: 2,
            scaleY: 2,
            alpha: 0,
            duration: 200,
            ease: 'Power2',
            onComplete: () => flash.destroy(),
        });
        // Ring of particles
        for (let i = 0; i < count; i++) {
            const color = biteColors[Math.floor(Math.random() * biteColors.length)];
            const size = 3 + Math.random() * 5;
            const p = this.add.rectangle(x, y, size, size, color, 1);
            p.setDepth(91);
            const angle = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.4;
            const speed = 100 + Math.random() * 120;
            const dur = 200 + Math.random() * 150;
            this.tweens.add({
                targets: p,
                x: x + Math.cos(angle) * speed * (dur / 1000),
                y: y + Math.sin(angle) * speed * (dur / 1000),
                alpha: 0,
                scaleX: 0.2,
                scaleY: 0.2,
                duration: dur,
                ease: 'Power2',
                onComplete: () => p.destroy(),
            });
        }
        // Small camera shake on bite
        this.cameras.main.shake(80, 0.006);
    }

    private onPlayerAttack = (data: { x: number; y: number; range: number }): void => {
        // Slash particle burst at impact point
        this.spawnSlashParticles(data.x, data.y);

        // Check all enemies within attack range — two hit zones:
        // 1) Original: chest-height in front of player
        // 2) Lower: bottom-right/bottom-left (feet level, in front)
        const lowerY = data.y + TILE_SIZE * 0.8; // feet-level hit zone
        const hitSet = new Set<Enemy>();
        for (const enemy of [...this.enemies]) {
            if (!enemy.active) continue;
            const d1 = Phaser.Math.Distance.Between(data.x, data.y, enemy.x, enemy.y);
            const d2 = Phaser.Math.Distance.Between(data.x, lowerY, enemy.x, enemy.y);
            if (d1 <= data.range || d2 <= data.range) {
                hitSet.add(enemy);
            }
        }
        for (const enemy of hitSet) {
            this.damageEnemy(enemy);
            // Melee stun on birdwing
            if (enemy.enemyType === 'birdwing') {
                enemy.tryStun();
            }
        }

        // Hit tiles for block-breaking (original height only, not lower zone)
        this.hitTilesNear(data.x, data.y, data.range);

        // Fire a player projectile in the attack direction
        this.firePlayerProjectile(data.x, data.y);
    };

    private damageEnemy(enemy: Enemy, damage = 1): void {
        // Scale damage by kill power
        const scaledDamage = damage * this.state.meleeDamageMult;
        const killed = enemy.takeDamage(scaledDamage);
        this.spawnSlashParticles(enemy.x, enemy.y - TILE_SIZE * 0.3);
        EventBus.emit(EVENTS.SPECTACLE_HIT);

        if (killed) {
            // Remove from array
            const idx = this.enemies.indexOf(enemy);
            if (idx >= 0) this.enemies.splice(idx, 1);

            // Death particle explosion
            this.spawnDeathParticles(enemy.x, enemy.y);

            // Big screen shake for tough enemies
            if (enemy.maxHp >= 5) {
                this.cameras.main.shake(200, 0.015);
                this.cameras.main.flash(100, 255, 100, 0, true);
            }

            // Boss killed → start defense phase
            if (enemy.enemyType === 'birdwing') {
                this.bossKilled = true;
                EventBus.emit(EVENTS.BOSS_KILLED);
                this.time.delayedCall(1500, () => {
                    this.defenseSystem.startPrep();
                    // Resupply for defense phase
                    this.grenadeCount += 2;
                    this.droneCount += 2;
                    this.updateAbilityHud();
                });
            }

            // Flash and destroy
            enemy.setTint(0xff0000);
            this.time.delayedCall(100, () => {
                enemy.destroy();
            });

            // Score — per-type
            const score = ENEMY_SCORE[enemy.enemyType] ?? 100;
            this.state.score += score;
            this.spawnScorePopup(enemy.x, enemy.y, score);
            EventBus.emit(EVENTS.SCORE_CHANGED, { score: this.state.score, delta: score });
            EventBus.emit(EVENTS.ENEMY_KILLED);

            // Power scaling — each kill makes the player stronger
            const oldMax = this.state.maxHp;
            this.state.kills++;
            const newMax = this.state.maxHp;
            // Gain the bonus HP immediately
            this.state.hp += (newMax - oldMax);
            this.updateHpBar();
            // Speed up attack animation
            this.updateAttackAnimSpeed();
        }
    }

    // ── Particles ───────────────────────────────────────────────────
    private spawnSlashParticles(x: number, y: number): void {
        for (let i = 0; i < SLASH_PARTICLE_COUNT; i++) {
            const color = SLASH_COLORS[Math.floor(Math.random() * SLASH_COLORS.length)];
            const size = SLASH_PARTICLE_SIZE * (0.5 + Math.random());
            const p = this.add.rectangle(x, y, size, size, color, 1);
            p.setDepth(90);

            // Random direction — biased forward in the attack direction
            const angle = (Math.random() - 0.5) * Math.PI * 1.2; // ~±108° spread
            const speed = SLASH_PARTICLE_SPEED * (0.4 + Math.random() * 0.6);
            const vx = Math.cos(angle) * speed;
            const vy = Math.sin(angle) * speed;

            this.tweens.add({
                targets: p,
                x: x + vx * (SLASH_PARTICLE_LIFE / 1000),
                y: y + vy * (SLASH_PARTICLE_LIFE / 1000),
                alpha: 0,
                scaleX: 0.2,
                scaleY: 0.2,
                duration: SLASH_PARTICLE_LIFE,
                ease: 'Power2',
                onComplete: () => p.destroy(),
            });
        }
    }

    private spawnDeathParticles(x: number, y: number): void {
        const count = 18;
        const deathColors = [0xff2244, 0xff6644, 0xffaa00, 0xff0066];
        for (let i = 0; i < count; i++) {
            const color = deathColors[Math.floor(Math.random() * deathColors.length)];
            const size = 3 + Math.random() * 5;
            const p = this.add.rectangle(x, y, size, size, color, 1);
            p.setDepth(90);

            const angle = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.5;
            const speed = 80 + Math.random() * 160;
            const dur = 300 + Math.random() * 200;

            this.tweens.add({
                targets: p,
                x: x + Math.cos(angle) * speed * (dur / 1000),
                y: y + Math.sin(angle) * speed * (dur / 1000) + 30, // slight gravity
                alpha: 0,
                scaleX: 0.1,
                scaleY: 0.1,
                duration: dur,
                ease: 'Power2',
                onComplete: () => p.destroy(),
            });
        }
    }

    // ── Block Breaking ─────────────────────────────────────────────────
    private hitTilesNear(x: number, y: number, range: number): void {
        // Only hit the tile directly in front of the attack point —
        // same row as the attack, in the direction the attack is facing.
        // Don't damage tiles above or below.
        const attackRow = Math.floor(y / TILE_SIZE);
        const c0 = Math.floor((x - range) / TILE_SIZE);
        const c1 = Math.floor((x + range) / TILE_SIZE);

        for (let r = attackRow; r <= attackRow; r++) {
            for (let c = c0; c <= c1; c++) {
                if (r < 0 || r >= this.state.rows || c < 0 || c >= this.state.cols) continue;
                if (!isTileSolid(this.state.tileMap[r][c])) continue;
                // Bottom row is indestructible
                if (r >= this.state.rows - 1) continue;

                // Only check horizontal distance — tile must be in front
                const tx = c * TILE_SIZE + TILE_SIZE / 2;
                const ty = r * TILE_SIZE + TILE_SIZE / 2;
                const horizDist = Math.abs(x - tx);
                if (horizDist > range + TILE_SIZE * 0.3) continue;
                // Skip if too far vertically (shouldn't happen since same row, but safety)
                if (Math.abs(y - ty) > TILE_SIZE) continue;

                const key = `${r},${c}`;
                const tileVal = this.state.tileMap[r][c];
                // Wood tiles break in 1 hit
                const breakHits = isWoodTile(tileVal) ? 1 : this.TILE_BREAK_HITS;
                const hits = (this.tileHits.get(key) ?? 0) + 1;
                this.tileHits.set(key, hits);

                if (hits >= breakHits) {
                    // Break the block
                    this.tileHits.delete(key);
                    this.tileEditor.removeTile(r, c);
                    this.spawnBlockBreakParticles(tx, ty);
                    this.rebuildAllPhysics();
                } else {
                    // Visual crack feedback — flash the tile
                    const sprite = this.tileEditor.getCollidableSprites().find(s =>
                        Math.abs(s.x - tx) < 2 && Math.abs(s.y - ty) < 2
                    );
                    if (sprite) {
                        sprite.setTint(0xff8800);
                        this.time.delayedCall(100, () => {
                            if (sprite.active) sprite.clearTint();
                        });
                    }
                }
            }
        }
    }

    // ── Player Projectile ────────────────────────────────────────────
    private firePlayerProjectile(x: number, y: number): void {
        if (!this.player) return;
        const dir = this.player.flipX ? -1 : 1;
        // Triple projectile unlocks at 1.5x attack speed (~63 kills)
        const atMax = this.state.attackSpeedMult >= 1.5;

        if (atMax) {
            // Triple projectile spread at max power
            const angles = [-15, 0, 15];
            for (const angleDeg of angles) {
                const rad = (angleDeg * Math.PI) / 180;
                this.spawnProjectile(x, y, dir, rad);
            }
        } else {
            this.spawnProjectile(x, y, dir, 0);
        }
    }

    private spawnProjectile(x: number, y: number, dir: number, angleRad: number): void {
        const sz = PLAYER_PROJECTILE.SIZE;
        const speed = PLAYER_PROJECTILE.SPEED;
        const vx = Math.cos(angleRad) * speed * dir;
        const vy = Math.sin(angleRad) * speed;
        const bullet = this.add.rectangle(x, y, sz * 2, sz, PLAYER_PROJECTILE.COLOR, 1);
        bullet.setDepth(80);
        (bullet as any)._vx = vx;
        (bullet as any)._vy = vy;
        (bullet as any)._startX = x;
        (bullet as any)._wallPenalty = 1.0; // damage multiplier, reduced on wall pass
        // Glow effect
        const glow = this.add.rectangle(x, y, sz * 3, sz * 2, PLAYER_PROJECTILE.GLOW_COLOR, 0.3);
        glow.setDepth(79);
        (bullet as any)._glow = glow;
        this.playerProjectiles.push(bullet);
    }

    private updatePlayerProjectiles(): void {
        const dt = 1 / 60;
        for (let i = this.playerProjectiles.length - 1; i >= 0; i--) {
            const bullet = this.playerProjectiles[i];
            if (!bullet.active) {
                this.playerProjectiles.splice(i, 1);
                continue;
            }
            const vx = (bullet as any)._vx as number;
            const vy = ((bullet as any)._vy as number) || 0;
            bullet.x += vx * dt;
            bullet.y += vy * dt;
            // Update glow position
            const glow = (bullet as any)._glow as Phaser.GameObjects.Rectangle | undefined;
            if (glow?.active) { glow.x = bullet.x; glow.y = bullet.y; }

            // Range check
            const startX = (bullet as any)._startX as number;
            const maxRange = (bullet as any)._turretBullet ? TILE_SIZE * 10 : PLAYER_PROJECTILE.RANGE;
            if (Math.abs(bullet.x - startX) > maxRange) {
                glow?.destroy();
                bullet.destroy();
                this.playerProjectiles.splice(i, 1);
                continue;
            }
            // Wall pass-through — reduce damage by 30% each time
            const bCol = Math.floor(bullet.x / TILE_SIZE);
            const bRow = Math.floor(bullet.y / TILE_SIZE);
            const inWall = bRow >= 0 && bRow < this.state.rows && bCol >= 0 && bCol < this.state.cols
                && isTileSolid(this.state.tileMap[bRow][bCol]);
            const wasInWall = (bullet as any)._inWall as boolean;
            if (inWall && !wasInWall) {
                // Just entered a wall — apply 30% damage penalty
                (bullet as any)._wallPenalty *= 0.7;
                bullet.setAlpha(bullet.alpha * 0.7);
                if (glow?.active) glow.setAlpha(glow.alpha * 0.7);
            }
            (bullet as any)._inWall = inWall;

            // Enemy hit check — projectile passes through enemies too (piercing)
            for (const enemy of [...this.enemies]) {
                if (!enemy.active) continue;
                const dist = Phaser.Math.Distance.Between(bullet.x, bullet.y, enemy.x, enemy.y - TILE_SIZE * 0.3);
                if (dist < TILE_SIZE * 0.5) {
                    const penalty = (bullet as any)._wallPenalty as number;
                    const baseDmg = (bullet as any)._damage ?? PLAYER_PROJECTILE.DAMAGE;
                    const isTurret = (bullet as any)._turretBullet;
                    this.damageEnemy(enemy, baseDmg * (isTurret ? 1 : this.state.projDamageMult) * penalty);
                    // Destroy on enemy hit (not piercing through enemies)
                    glow?.destroy();
                    bullet.destroy();
                    this.playerProjectiles.splice(i, 1);
                    break;
                }
            }
        }
    }

    // ── Grenade System ─────────────────────────────────────────────────
    private updateGrenadeAiming(): void {
        if (!this.player || !this.keyG) return;

        if (this.keyG.isDown && this.grenadeCount > 0 && !this.isDroneMode) {
            if (!this.grenadeAiming) {
                this.grenadeAiming = true;
                this.grenadeAimLine = this.add.graphics();
                this.grenadeAimLine.setDepth(90);
            }
            // Draw aim arc preview
            if (this.grenadeAimLine) {
                this.grenadeAimLine.clear();
                const pointer = this.input.activePointer;
                const worldPt = this.cameras.main.getWorldPoint(pointer.x, pointer.y);
                const dx = worldPt.x - this.player.x;
                const dy = worldPt.y - this.player.y;
                const angle = Math.atan2(dy, dx);
                const dist = Math.min(Math.sqrt(dx * dx + dy * dy), 400);
                const power = GRENADE.MIN_POWER + (dist / 400) * (GRENADE.MAX_POWER - GRENADE.MIN_POWER);
                const vx = Math.cos(angle) * power;
                const vy = Math.sin(angle) * power;

                // Draw predicted path
                this.grenadeAimLine.lineStyle(2, GRENADE.COLOR, 0.6);
                this.grenadeAimLine.beginPath();
                this.grenadeAimLine.moveTo(this.player.x, this.player.y - TILE_SIZE * 0.3);
                const steps = 30;
                const dt = 0.03;
                for (let s = 1; s <= steps; s++) {
                    const t = s * dt;
                    const px = this.player.x + vx * t;
                    const py = (this.player.y - TILE_SIZE * 0.3) + vy * t + 0.5 * GRENADE.GRAVITY * t * t;
                    this.grenadeAimLine.lineTo(px, py);
                }
                this.grenadeAimLine.strokePath();

                // Draw crosshair dot at end
                const tEnd = steps * dt;
                const endX = this.player.x + vx * tEnd;
                const endY = (this.player.y - TILE_SIZE * 0.3) + vy * tEnd + 0.5 * GRENADE.GRAVITY * tEnd * tEnd;
                this.grenadeAimLine.fillStyle(GRENADE.COLOR, 0.8);
                this.grenadeAimLine.fillCircle(endX, endY, 4);
            }
        } else if (this.grenadeAiming && !this.keyG.isDown) {
            // Release — throw grenade
            this.grenadeAiming = false;
            this.grenadeAimLine?.destroy();
            this.grenadeAimLine = null;
            this.throwGrenade();
        }
    }

    private throwGrenade(): void {
        if (!this.player || this.grenadeCount <= 0) return;
        this.grenadeCount--;
        this.updateAbilityHud();

        const pointer = this.input.activePointer;
        const worldPt = this.cameras.main.getWorldPoint(pointer.x, pointer.y);
        const dx = worldPt.x - this.player.x;
        const dy = worldPt.y - this.player.y;
        const angle = Math.atan2(dy, dx);
        const dist = Math.min(Math.sqrt(dx * dx + dy * dy), 400);
        const power = GRENADE.MIN_POWER + (dist / 400) * (GRENADE.MAX_POWER - GRENADE.MIN_POWER);

        const sz = GRENADE.SIZE;
        const grenade = this.add.image(
            this.player.x, this.player.y - TILE_SIZE * 0.3,
            'grenade-sprite'
        );
        grenade.setDisplaySize(sz * 2, sz * 2.5);
        grenade.setDepth(82);
        (grenade as any)._vx = Math.cos(angle) * power;
        (grenade as any)._vy = Math.sin(angle) * power;
        (grenade as any)._time = 0;
        this.grenades.push(grenade);

        EventBus.emit(EVENTS.GRENADE_THROWN);
    }

    private updateGrenades(delta: number): void {
        const dt = delta / 1000;
        for (let i = this.grenades.length - 1; i >= 0; i--) {
            const g = this.grenades[i];
            if (!g.active) { this.grenades.splice(i, 1); continue; }

            const vx = (g as any)._vx as number;
            let vy = (g as any)._vy as number;
            vy += GRENADE.GRAVITY * dt;
            (g as any)._vy = vy;

            g.x += vx * dt;
            g.y += vy * dt;
            (g as any)._time += dt;

            // Trail particles
            if (Math.random() < 0.3) {
                const trail = this.add.rectangle(g.x, g.y, 3, 3, GRENADE.TRAIL_COLOR, 0.6);
                trail.setDepth(81);
                this.tweens.add({
                    targets: trail, alpha: 0, scaleX: 0.1, scaleY: 0.1,
                    duration: 200, onComplete: () => trail.destroy(),
                });
            }

            // Hit ground (solid tile) or went below world — explode
            const col = Math.floor(g.x / TILE_SIZE);
            const row = Math.floor(g.y / TILE_SIZE);
            const hitTile = row >= 0 && row < this.state.rows && col >= 0 && col < this.state.cols
                && isTileSolid(this.state.tileMap[row][col]);
            const belowWorld = g.y > this.state.rows * TILE_SIZE + TILE_SIZE * 2;
            const tooOld = (g as any)._time > 3;

            if (hitTile || belowWorld || tooOld) {
                this.grenades.splice(i, 1);
                if (!belowWorld) this.explode(g.x, g.y, GRENADE.DAMAGE, GRENADE.BLAST_RADIUS);
                g.destroy();
            }
        }
    }

    // ── FPV Drone System ─────────────────────────────────────────────
    private updateDrone(delta: number): void {
        if (!this.player || !this.keyF) return;

        // Launch drone
        if (Phaser.Input.Keyboard.JustDown(this.keyF) && !this.isDroneMode && this.droneCount > 0) {
            this.launchDrone();
        }

        // F while flying → cancel (recall drone without exploding)
        if (this.isDroneMode && this.activeDrone) {
            if (Phaser.Input.Keyboard.JustDown(this.keyF)) {
                this.cancelDrone();
                return;
            }

            // Drone controls — WASD/arrows control the drone
            const left = this.input.keyboard?.addKey('A')?.isDown || this.input.keyboard?.addKey('LEFT')?.isDown;
            const right = this.input.keyboard?.addKey('D')?.isDown || this.input.keyboard?.addKey('RIGHT')?.isDown;
            const up = this.input.keyboard?.addKey('W')?.isDown || this.input.keyboard?.addKey('UP')?.isDown;
            const down = this.input.keyboard?.addKey('S')?.isDown || this.input.keyboard?.addKey('DOWN')?.isDown;

            let dvx = 0, dvy = 0;
            if (left) dvx = -DRONE.SPEED;
            if (right) dvx = DRONE.SPEED;
            if (up) dvy = -DRONE.SPEED;
            if (down) dvy = DRONE.SPEED;

            const dt = delta / 1000;
            this.activeDrone.x += dvx * dt;
            this.activeDrone.y += dvy * dt;

            // Update glow
            if (this.droneGlow?.active) {
                this.droneGlow.x = this.activeDrone.x;
                this.droneGlow.y = this.activeDrone.y;
            }

            // Camera follows drone
            this.cameras.main.startFollow(this.activeDrone, true, 0.1, 0.1);

            // Drone trail
            this.droneTrailTimer += delta;
            if (this.droneTrailTimer > 50) {
                this.droneTrailTimer = 0;
                const trail = this.add.rectangle(
                    this.activeDrone.x, this.activeDrone.y + 5,
                    4, 4, DRONE.TRAIL_COLOR, 0.5
                );
                trail.setDepth(79);
                this.tweens.add({
                    targets: trail, alpha: 0, scaleX: 0.2, scaleY: 0.2,
                    duration: 300, onComplete: () => trail.destroy(),
                });
            }

            // Auto-explode if drone hits an enemy
            for (const enemy of this.enemies) {
                if (!enemy.active) continue;
                const d = Phaser.Math.Distance.Between(
                    this.activeDrone.x, this.activeDrone.y,
                    enemy.x, enemy.y - TILE_SIZE * 0.3
                );
                if (d < TILE_SIZE * 0.6) {
                    this.explodeDrone();
                    return;
                }
            }

            // Player is frozen while drone is active
            this.player?.setVelocityX(0);
        }
    }

    private launchDrone(): void {
        if (!this.player) return;
        this.droneCount--;
        this.isDroneMode = true;
        this.droneTrailTimer = 0;
        this.updateAbilityHud();

        const x = this.player.x;
        const y = this.player.y - TILE_SIZE;

        this.activeDrone = this.add.image(x, y, 'drone-sprite');
        this.activeDrone.setDisplaySize(DRONE.SIZE * 4, DRONE.SIZE * 2.5);
        this.activeDrone.setDepth(85);

        this.droneGlow = this.add.rectangle(x, y, DRONE.SIZE * 2, DRONE.SIZE * 1.5, DRONE.GLOW_COLOR, 0.25);
        this.droneGlow.setDepth(84);

        EventBus.emit(EVENTS.DRONE_LAUNCHED);
    }

    private explodeDrone(): void {
        if (!this.activeDrone) return;
        const x = this.activeDrone.x;
        const y = this.activeDrone.y;

        this.explode(x, y, DRONE.DAMAGE, DRONE.BLAST_RADIUS);

        this.activeDrone.destroy();
        this.activeDrone = null;
        this.droneGlow?.destroy();
        this.droneGlow = null;
        this.isDroneMode = false;

        // Return camera to player
        if (this.player) {
            this.cameras.main.startFollow(this.player, true, 0.08, 0.08);
        }
    }

    /** Cancel FPV — recall drone without exploding, refund the drone */
    private cancelDrone(): void {
        if (!this.activeDrone) return;
        this.activeDrone.destroy();
        this.activeDrone = null;
        this.droneGlow?.destroy();
        this.droneGlow = null;
        this.isDroneMode = false;
        this.droneCount++;
        this.updateAbilityHud();

        if (this.player) {
            this.cameras.main.startFollow(this.player, true, 0.08, 0.08);
        }
    }

    // ── Shared Explosion ──────────────────────────────────────────────
    private explode(x: number, y: number, damage: number, radius: number): void {
        // Damage all enemies in radius
        for (const enemy of [...this.enemies]) {
            if (!enemy.active) continue;
            const d = Phaser.Math.Distance.Between(x, y, enemy.x, enemy.y);
            if (d < radius) {
                // Damage falls off with distance
                const falloff = 1 - (d / radius) * 0.5;
                this.damageEnemy(enemy, damage * falloff * this.state.meleeDamageMult);
            }
        }

        // Screen shake
        this.cameras.main.shake(300, 0.02);

        // Explosion visual — expanding rings + particles
        const ring = this.add.graphics();
        ring.setDepth(95);
        let ringSize = 0;
        const maxRing = radius;
        const ringTween = this.tweens.addCounter({
            from: 0, to: maxRing, duration: 300, ease: 'Cubic.easeOut',
            onUpdate: () => {
                ringSize = ringTween.getValue();
                ring.clear();
                ring.lineStyle(3, 0xff8800, 1 - ringSize / maxRing);
                ring.strokeCircle(x, y, ringSize);
                ring.lineStyle(2, 0xffcc00, (1 - ringSize / maxRing) * 0.7);
                ring.strokeCircle(x, y, ringSize * 0.6);
            },
            onComplete: () => ring.destroy(),
        });

        // Flash
        const flash = this.add.rectangle(x, y, radius * 2, radius * 2, 0xffaa00, 0.5);
        flash.setDepth(94);
        this.tweens.add({
            targets: flash, alpha: 0, scaleX: 1.5, scaleY: 1.5,
            duration: 200, onComplete: () => flash.destroy(),
        });

        // Debris particles
        const colors = [0xff4400, 0xff8800, 0xffcc00, 0xff2200, 0xffee88];
        for (let i = 0; i < 20; i++) {
            const c = colors[Math.floor(Math.random() * colors.length)];
            const sz = 3 + Math.random() * 5;
            const p = this.add.rectangle(x, y, sz, sz, c, 1);
            p.setDepth(93);
            const angle = Math.random() * Math.PI * 2;
            const speed = 80 + Math.random() * 200;
            const dur = 300 + Math.random() * 300;
            this.tweens.add({
                targets: p,
                x: x + Math.cos(angle) * speed * (dur / 1000),
                y: y + Math.sin(angle) * speed * (dur / 1000) + 40,
                alpha: 0, scaleX: 0.1, scaleY: 0.1,
                duration: dur, ease: 'Power2',
                onComplete: () => p.destroy(),
            });
        }

        EventBus.emit(EVENTS.EXPLOSION);
    }

    // ── Regular-phase Building (C = block, T = turret) ────────────────
    private updateRegularBuilding(): void {
        if (!this.player || this.defenseSystem.currentPhase !== DefensePhase.NONE) return;

        const body = this.player.body as Phaser.Physics.Arcade.Body;
        const centerY = body ? body.center.y : this.player.y;
        const col = Math.floor(this.player.x / TILE_SIZE);
        const row = Math.floor(centerY / TILE_SIZE);

        // C — place a block
        if (this.keyC && Phaser.Input.Keyboard.JustDown(this.keyC)) {
            if (row >= 0 && row < this.state.rows && col >= 0 && col < this.state.cols) {
                if (this.state.tileMap[row][col] === TILE_EMPTY) {
                    this.tileEditor.placeTile(row, col, 1);
                    this.rebuildAllPhysics();
                    const tx = col * TILE_SIZE + TILE_SIZE / 2;
                    const ty = row * TILE_SIZE + TILE_SIZE / 2;
                    const flash = this.add.rectangle(tx, ty, TILE_SIZE, TILE_SIZE, 0xffffff, 0.5);
                    flash.setDepth(90);
                    this.tweens.add({ targets: flash, alpha: 0, duration: 200, onComplete: () => flash.destroy() });
                }
            }
        }

        // T — place/replace one turret (same Turret class as defense mode)
        if (this.keyT && Phaser.Input.Keyboard.JustDown(this.keyT)) {
            if (this.regularTurret) {
                this.regularTurret.destroy();
                this.regularTurret = null;
            }
            const tx = col * TILE_SIZE + TILE_SIZE / 2;
            const ty = row * TILE_SIZE + TILE_SIZE / 2;
            this.regularTurret = new Turret(this, tx, ty);
            this.regularTurret.showPlacementFlash();
        }

        // Update regular turret — uses same Turret.update() as defense mode
        if (this.regularTurret?.active) {
            const result = this.regularTurret.update(0, this.game.loop.delta, this.enemies);
            if (result) {
                this.fireRegularTurretProjectile(result.x, result.y, result.target);
            }
        }

        // Update regular turret projectiles
        this.updateRegularTurretProjectiles();
    }

    private fireRegularTurretProjectile(fromX: number, fromY: number, target: Enemy): void {
        const angle = Phaser.Math.Angle.Between(fromX, fromY, target.x, target.y);
        const speed = 400;
        const bullet = this.add.rectangle(fromX, fromY, 6, 6, 0x00ccff, 1);
        bullet.setDepth(84);
        this.physics.add.existing(bullet);
        const bBody = bullet.body as Phaser.Physics.Arcade.Body;
        bBody.setVelocity(Math.cos(angle) * speed, Math.sin(angle) * speed);
        bBody.setAllowGravity(false);
        this.regularTurretProjectiles.push(bullet);

        // Auto-destroy after 2s
        this.time.delayedCall(2000, () => {
            const idx = this.regularTurretProjectiles.indexOf(bullet);
            if (idx >= 0) this.regularTurretProjectiles.splice(idx, 1);
            bullet.destroy();
        });
    }

    private updateRegularTurretProjectiles(): void {
        for (let i = this.regularTurretProjectiles.length - 1; i >= 0; i--) {
            const bullet = this.regularTurretProjectiles[i];
            if (!bullet.active) {
                this.regularTurretProjectiles.splice(i, 1);
                continue;
            }
            for (const enemy of this.enemies) {
                if (!enemy.active) continue;
                const d = Phaser.Math.Distance.Between(bullet.x, bullet.y, enemy.x, enemy.y);
                if (d < TILE_SIZE * 0.5) {
                    this.damageEnemy(enemy, 4);
                    this.regularTurretProjectiles.splice(i, 1);
                    bullet.destroy();
                    break;
                }
            }
        }
    }

    // ── Ability HUD ───────────────────────────────────────────────────
    private updateAbilityHud(): void {
        if (!this.abilityText) return;
        this.abilityText.setText(
            `G: Grenade x${this.grenadeCount}  |  F: Drone x${this.droneCount}`
        );
        this.abilityText.setVisible(this.state.mode === GameMode.PLAY);
    }

    private spawnBlockBreakParticles(x: number, y: number): void {
        const colors = [0x886644, 0xaa8866, 0x664422, 0xccaa88];
        for (let i = 0; i < 10; i++) {
            const color = colors[Math.floor(Math.random() * colors.length)];
            const size = 4 + Math.random() * 6;
            const p = this.add.rectangle(x, y, size, size, color, 1);
            p.setDepth(90);
            const angle = (Math.PI * 2 * i) / 10 + (Math.random() - 0.5) * 0.5;
            const speed = 60 + Math.random() * 100;
            const dur = 300 + Math.random() * 200;
            this.tweens.add({
                targets: p,
                x: x + Math.cos(angle) * speed * (dur / 1000),
                y: y + Math.sin(angle) * speed * (dur / 1000) + 40,
                alpha: 0,
                duration: dur,
                ease: 'Power2',
                onComplete: () => p.destroy(),
            });
        }
    }

    // ── HP Bar ────────────────────────────────────────────────────────
    private buildHpBar(): void {
        this.hpBarContainer = this.add.container(0, 0);
        this.hpBarContainer.setScrollFactor(0);
        this.hpBarContainer.setDepth(101);
        this.hpBarContainer.setVisible(false);

        // Background
        const bg = this.add.graphics();
        bg.fillStyle(HP_BAR.BG_COLOR, 0.8);
        bg.fillRoundedRect(HP_BAR.X, HP_BAR.Y, HP_BAR.WIDTH, HP_BAR.HEIGHT, 4);
        bg.lineStyle(1, HP_BAR.BORDER_COLOR, 0.6);
        bg.strokeRoundedRect(HP_BAR.X, HP_BAR.Y, HP_BAR.WIDTH, HP_BAR.HEIGHT, 4);
        this.hpBarContainer.add(bg);

        // Fill bar
        this.hpBarFill = this.add.graphics();
        this.hpBarContainer.add(this.hpBarFill);

        // HP text
        this.hpText = this.add.text(
            HP_BAR.X + HP_BAR.WIDTH / 2,
            HP_BAR.Y + HP_BAR.HEIGHT / 2,
            `${this.state.maxHp} / ${this.state.maxHp}`,
            {
                fontFamily: UI_FONT,
                fontSize: '11px',
                color: '#ffffff',
                fontStyle: 'bold',
            }
        ).setOrigin(0.5);
        this.hpBarContainer.add(this.hpText);

        // NUNA HP bar — below MIG's
        const nunaY = HP_BAR.Y + HP_BAR.HEIGHT + 6;
        const nunaLabel = this.add.text(HP_BAR.X, nunaY - 1, 'NUNA', {
            fontFamily: UI_FONT,
            fontSize: '9px',
            color: '#ffaa00',
            fontStyle: 'bold',
        });
        this.hpBarContainer.add(nunaLabel);

        const nunaBg = this.add.graphics();
        nunaBg.fillStyle(HP_BAR.BG_COLOR, 0.8);
        nunaBg.fillRoundedRect(HP_BAR.X + 36, nunaY, HP_BAR.WIDTH - 36, 12, 3);
        nunaBg.lineStyle(1, 0xffaa00, 0.4);
        nunaBg.strokeRoundedRect(HP_BAR.X + 36, nunaY, HP_BAR.WIDTH - 36, 12, 3);
        this.hpBarContainer.add(nunaBg);

        this.nunaHpBarFill = this.add.graphics();
        this.hpBarContainer.add(this.nunaHpBarFill);

        this.nunaHpText = this.add.text(
            HP_BAR.X + 36 + (HP_BAR.WIDTH - 36) / 2,
            nunaY + 6,
            `${NUNA.MAX_HP} / ${NUNA.MAX_HP}`,
            {
                fontFamily: UI_FONT,
                fontSize: '9px',
                color: '#ffffff',
                fontStyle: 'bold',
            }
        ).setOrigin(0.5);
        this.hpBarContainer.add(this.nunaHpText);

        // DRAKO HP bar — below NUNA's
        const drakoY = nunaY + 16;
        const drakoLabel = this.add.text(HP_BAR.X, drakoY - 1, 'DRAKO', {
            fontFamily: UI_FONT,
            fontSize: '9px',
            color: '#4488ff',
            fontStyle: 'bold',
        });
        this.hpBarContainer.add(drakoLabel);

        const drakoBg = this.add.graphics();
        drakoBg.fillStyle(HP_BAR.BG_COLOR, 0.8);
        drakoBg.fillRoundedRect(HP_BAR.X + 36, drakoY, HP_BAR.WIDTH - 36, 12, 3);
        drakoBg.lineStyle(1, 0x4488ff, 0.4);
        drakoBg.strokeRoundedRect(HP_BAR.X + 36, drakoY, HP_BAR.WIDTH - 36, 12, 3);
        this.hpBarContainer.add(drakoBg);

        this.drakoHpBarFill = this.add.graphics();
        this.hpBarContainer.add(this.drakoHpBarFill);

        this.drakoHpText = this.add.text(
            HP_BAR.X + 36 + (HP_BAR.WIDTH - 36) / 2,
            drakoY + 6,
            `${DRAKO.MAX_HP} / ${DRAKO.MAX_HP}`,
            {
                fontFamily: UI_FONT,
                fontSize: '9px',
                color: '#ffffff',
                fontStyle: 'bold',
            }
        ).setOrigin(0.5);
        this.hpBarContainer.add(this.drakoHpText);

        // Ability HUD text (grenade/drone counts) — shifted down to make room
        this.abilityText = this.add.text(10, 88, '', {
            fontFamily: UI_FONT,
            fontSize: '11px',
            color: '#ffffff',
            stroke: '#000000',
            strokeThickness: 3,
        }).setScrollFactor(0).setDepth(102).setVisible(false);

        this.updateHpBar();
    }

    private updateHpBar(): void {
        if (!this.hpBarFill) return;
        this.hpBarFill.clear();

        const pct = Math.max(0, this.state.hp / this.state.maxHp);
        const fillW = (HP_BAR.WIDTH - 4) * pct;

        let color = HP_BAR.FILL_COLOR;
        if (pct < 0.3) color = HP_BAR.LOW_COLOR;
        else if (pct < 0.6) color = HP_BAR.MID_COLOR;

        this.hpBarFill.fillStyle(color, 0.9);
        this.hpBarFill.fillRoundedRect(HP_BAR.X + 2, HP_BAR.Y + 2, fillW, HP_BAR.HEIGHT - 4, 3);

        if (this.hpText) {
            this.hpText.setText(`${Math.max(0, Math.round(this.state.hp))} / ${this.state.maxHp}`);
        }
    }

    /** Speed up the mig-attack-anim based on kill count */
    private updateAttackAnimSpeed(): void {
        const anim = this.anims.get('mig-attack-anim');
        if (!anim) return;
        // Scale frame durations — make everything faster
        const speedMult = this.state.attackSpeedMult;
        for (const frame of anim.frames) {
            // Original durations were set in Preloader — scale them down
            if ((frame as any)._origDuration === undefined) {
                (frame as any)._origDuration = frame.duration ?? 0;
            }
            frame.duration = ((frame as any)._origDuration || 0) / speedMult;
        }
    }

    private updateNunaHpBar(): void {
        if (!this.nunaHpBarFill) return;
        this.nunaHpBarFill.clear();

        const nunaHp = this.nuna?.hp ?? 0;
        const nunaMaxHp = this.nuna?.maxHp ?? NUNA.MAX_HP;
        const pct = Math.max(0, nunaHp / nunaMaxHp);
        const barX = HP_BAR.X + 36;
        const barW = HP_BAR.WIDTH - 36;
        const nunaY = HP_BAR.Y + HP_BAR.HEIGHT + 6;
        const fillW = (barW - 4) * pct;

        let color = 0x00ff66;
        if (pct < 0.3) color = 0xff4444;
        else if (pct < 0.6) color = 0xffaa00;

        this.nunaHpBarFill.fillStyle(color, 0.9);
        this.nunaHpBarFill.fillRoundedRect(barX + 2, nunaY + 2, fillW, 8, 2);

        if (this.nunaHpText) {
            this.nunaHpText.setText(`${Math.max(0, nunaHp)} / ${nunaMaxHp}`);
        }
    }

    private updateDrakoHpBar(): void {
        if (!this.drakoHpBarFill) return;
        this.drakoHpBarFill.clear();

        const drakoHp = this.drako?.hp ?? 0;
        const drakoMaxHp = this.drako?.maxHp ?? DRAKO.MAX_HP;
        const pct = Math.max(0, drakoHp / drakoMaxHp);
        const barX = HP_BAR.X + 36;
        const barW = HP_BAR.WIDTH - 36;
        const nunaY = HP_BAR.Y + HP_BAR.HEIGHT + 6;
        const drakoY = nunaY + 16;
        const fillW = (barW - 4) * pct;

        let color = 0x4488ff;
        if (pct < 0.3) color = 0xff4444;
        else if (pct < 0.6) color = 0xffaa00;

        this.drakoHpBarFill.fillStyle(color, 0.9);
        this.drakoHpBarFill.fillRoundedRect(barX + 2, drakoY + 2, fillW, 8, 2);

        if (this.drakoHpText) {
            this.drakoHpText.setText(`${Math.max(0, drakoHp)} / ${drakoMaxHp}`);
        }
    }

    private rebuildColliders(): void {
        this.clearColliders();
        this.platformGroup.clear(true, true);

        const sprites = this.tileEditor.getCollidableSprites();
        for (const s of sprites) {
            // Add a static physics body — slightly shorter (2px) to prevent
            // corner-catching when characters jump diagonally past tile seams
            const body = this.platformGroup.create(s.x, s.y + 1, s.texture.key) as Phaser.Physics.Arcade.Sprite;
            body.setDisplaySize(TILE_SIZE, TILE_SIZE);
            body.refreshBody();
            // Shrink physics body by 4px on top and 2px on sides — prevents
            // characters catching on tile corners when jumping diagonally
            const b = body.body as Phaser.Physics.Arcade.StaticBody;
            b.setSize(TILE_SIZE - 4, TILE_SIZE - 4);
            b.setOffset(2, 4);
            body.setVisible(false);
        }
    }

    /** Rebuild platform colliders and re-add all physics overlaps */
    private rebuildAllPhysics(): void {
        this.rebuildColliders();
        if (this.player) {
            this.colliders.push(this.physics.add.collider(
                this.player, this.platformGroup, undefined,
                this.playerPlatformProcess as Phaser.Types.Physics.Arcade.ArcadePhysicsCallback, this
            ));
            this.colliders.push(this.physics.add.overlap(
                this.player, this.enemyGroup,
                this.onPlayerHitEnemy as Phaser.Types.Physics.Arcade.ArcadePhysicsCallback,
                undefined, this
            ));
            this.colliders.push(this.physics.add.overlap(
                this.player, this.heartGroup,
                this.onPlayerCollectHeart as Phaser.Types.Physics.Arcade.ArcadePhysicsCallback,
                undefined, this
            ));
            this.colliders.push(this.physics.add.overlap(
                this.player, this.pickupGroup,
                this.onPlayerCollectPickup as Phaser.Types.Physics.Arcade.ArcadePhysicsCallback,
                undefined, this
            ));
        }
        if (this.nuna?.active) {
            this.colliders.push(this.physics.add.collider(this.nuna, this.platformGroup));
            this.colliders.push(this.physics.add.overlap(
                this.nuna, this.enemyGroup,
                this.onNunaHitEnemy as Phaser.Types.Physics.Arcade.ArcadePhysicsCallback,
                undefined, this
            ));
        }
        if (this.drako?.active) {
            this.colliders.push(this.physics.add.collider(this.drako, this.platformGroup));
            this.colliders.push(this.physics.add.overlap(
                this.drako, this.enemyGroup,
                this.onDrakoHitEnemy as Phaser.Types.Physics.Arcade.ArcadePhysicsCallback,
                undefined, this
            ));
        }
        this.colliders.push(this.physics.add.collider(this.enemyGroup, this.platformGroup));
    }

    private clearColliders(): void {
        for (const c of this.colliders) {
            this.physics.world.removeCollider(c);
        }
        this.colliders = [];
        this.platformGroup?.clear(true, true);
    }

    // ── Camera drag in edit mode ────────────────────────────────────
    private handleCameraDrag = (pointer: Phaser.Input.Pointer): void => {
        if (!pointer.isDown || pointer.rightButtonDown()) return;
        // Only drag if the middle mouse or if pointer started outside UI panel
        const startScreenX = pointer.downX;
        if (startScreenX < UI_PANEL_WIDTH) return;

        // Suppress drag when we just want to click tiles
        // Use right-click or middle-click for panning, left-click for tile editing
        if (pointer.middleButtonDown()) {
            const cam = this.cameras.main;
            cam.scrollX -= (pointer.x - pointer.prevPosition.x) / cam.zoom;
            cam.scrollY -= (pointer.y - pointer.prevPosition.y) / cam.zoom;
        }
    };

    // ── Player death ────────────────────────────────────────────────
    private onPlayerDied = (): void => {
        // Screen flash red + fade out
        this.cameras.main.flash(200, 255, 0, 0);
        this.cameras.main.fadeOut(SCENE_FADE_MS, 0, 0, 0);
        this.cameras.main.once('camerafadeoutcomplete', () => {
            this.scene.start('GameOver');
        });
    };

    // ── Export JSON ─────────────────────────────────────────────────
    private exportJSON(): void {
        const data = {
            cols: this.state.cols,
            rows: this.state.rows,
            params: this.state.generatorParams,
            map: this.state.tileMap,
        };
        const json = JSON.stringify(data, null, 2);
        const blob = new Blob([json], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = 'megaworld-level.json';
        a.click();
        URL.revokeObjectURL(url);
        EventBus.emit(EVENTS.WORLD_EXPORTED);
    }

    // ── Landing dust puff ─────────────────────────────────────────
    private checkLandingDust(): void {
        // Player landing
        if (this.player) {
            const pBody = this.player.body as Phaser.Physics.Arcade.Body;
            const onGround = pBody?.blocked.down;
            if (onGround && this.playerWasAirborne) {
                this.spawnDust(this.player.x, this.player.y);
            }
            this.playerWasAirborne = !onGround;
        }
        // Nuna landing
        if (this.nuna?.active) {
            const nBody = this.nuna.body as Phaser.Physics.Arcade.Body;
            const onGround = nBody?.blocked.down;
            if (onGround && this.nunaWasAirborne) {
                this.spawnDust(this.nuna.x, this.nuna.y, 0.6);
            }
            this.nunaWasAirborne = !onGround;
        }
        // Drako landing
        if (this.drako?.active) {
            const dBody = this.drako.body as Phaser.Physics.Arcade.Body;
            const onGround = dBody?.blocked.down;
            if (onGround && this.drakoWasAirborne) {
                this.spawnDust(this.drako.x, this.drako.y, 0.6);
            }
            this.drakoWasAirborne = !onGround;
        }
    }

    private spawnDust(x: number, y: number, scale = 1): void {
        const count = Math.round(DUST.COUNT * scale);
        for (let i = 0; i < count; i++) {
            const size = DUST.SIZE * (0.5 + Math.random() * 0.5);
            const p = this.add.circle(
                x + (Math.random() - 0.5) * TILE_SIZE * 0.5,
                y,
                size,
                DUST.COLOR,
                0.6
            );
            p.setDepth(85);
            const dir = Math.random() > 0.5 ? 1 : -1;
            this.tweens.add({
                targets: p,
                x: p.x + dir * (DUST.SPEED * 0.5 + Math.random() * DUST.SPEED),
                y: p.y - 5 - Math.random() * 15,
                alpha: 0,
                scaleX: 0.3,
                scaleY: 0.3,
                duration: DUST.LIFE + Math.random() * 100,
                ease: 'Power2',
                onComplete: () => p.destroy(),
            });
        }
    }

    // ── Score popup ─────────────────────────────────────────────────
    private spawnScorePopup(x: number, y: number, score: number): void {
        const color = score >= 200 ? '#ffcc00' : score >= 100 ? '#00e5ff' : '#ffffff';
        const text = this.add.text(x, y - TILE_SIZE * 0.5, `+${score}`, {
            fontFamily: 'Arial Black',
            fontSize: SCORE_POPUP.FONT_SIZE,
            color,
            stroke: '#000000',
            strokeThickness: 3,
        }).setOrigin(0.5).setDepth(95);

        this.tweens.add({
            targets: text,
            y: text.y - SCORE_POPUP.RISE,
            alpha: 0,
            scaleX: 1.3,
            scaleY: 1.3,
            duration: SCORE_POPUP.DURATION,
            ease: 'Power2',
            onComplete: () => text.destroy(),
        });
    }

    // ── Parallax background ──────────────────────────────────────
    private buildParallaxLayers(width: number): void {
        const biome = getActiveBiome();
        if (biome === Biome.FOREST) {
            this.buildForestParallax(width);
        } else {  // All city/cyberpunk biomes use city parallax
            this.buildCityParallax(width);
        }
    }

    private buildCityParallax(width: number): void {
        const h = GEN_ROWS * TILE_SIZE;

        // Stars layer — small dots that barely move
        this.starLayer = this.add.container(0, 0);
        this.starLayer.setDepth(-9);
        for (let i = 0; i < PARALLAX.STAR_COUNT; i++) {
            const sx = Math.random() * width;
            const sy = Math.random() * h * 0.6;
            const size = 1 + Math.random() * 1.5;
            const alpha = 0.3 + Math.random() * 0.7;
            const star = this.add.circle(sx, sy, size, 0xffffff, alpha);
            this.starLayer.add(star);
            this.tweens.add({
                targets: star,
                alpha: alpha * 0.3,
                duration: 1500 + Math.random() * 2000,
                yoyo: true,
                repeat: -1,
                ease: 'Sine.easeInOut',
                delay: Math.random() * 2000,
            });
        }

        // Far city silhouette
        this.cityFarLayer = this.add.graphics();
        this.cityFarLayer.setDepth(-8);
        this.drawCitySilhouette(this.cityFarLayer, width, h, PARALLAX.CITY_FAR_COLOR, 0.7, 80);

        // Near city silhouette
        this.cityNearLayer = this.add.graphics();
        this.cityNearLayer.setDepth(-7);
        this.drawCitySilhouette(this.cityNearLayer, width, h, PARALLAX.CITY_NEAR_COLOR, 0.85, 50);
    }

    // Forest parallax tile sprites (used instead of procedural trees)
    private forestParallaxFar: Phaser.GameObjects.TileSprite | null = null;
    private forestParallaxMid: Phaser.GameObjects.TileSprite | null = null;
    private forestParallaxNear: Phaser.GameObjects.TileSprite | null = null;

    private buildForestParallax(width: number): void {
        const h = GEN_ROWS * TILE_SIZE;

        // Fog layer — subtle misty band
        this.fogLayer = this.add.graphics();
        this.fogLayer.setDepth(-9);
        this.fogLayer.fillStyle(FOREST_COLORS.FOG_COLOR, 0.06);
        this.fogLayer.fillRect(0, h * 0.3, width, h * 0.4);

        // Use the tileable forest image at 3 parallax depths — darker and more transparent as distance increases
        // Far layer — very dark, small
        this.forestParallaxFar = this.add.tileSprite(0, 0, width, h, 'forest-bg');
        this.forestParallaxFar.setOrigin(0, 0);
        this.forestParallaxFar.setDepth(-8);
        this.forestParallaxFar.setAlpha(0.12);
        this.forestParallaxFar.setTint(0x0a1a0a);
        this.forestParallaxFar.setScale(1, 0.8);
        this.forestParallaxFar.y = h * 0.2;

        // Mid layer
        this.forestParallaxMid = this.add.tileSprite(0, 0, width, h, 'forest-bg');
        this.forestParallaxMid.setOrigin(0, 0);
        this.forestParallaxMid.setDepth(-7);
        this.forestParallaxMid.setAlpha(0.18);
        this.forestParallaxMid.setTint(0x142814);
        this.forestParallaxMid.setScale(1, 0.9);
        this.forestParallaxMid.y = h * 0.1;

        // Near layer — slightly more visible
        this.forestParallaxNear = this.add.tileSprite(0, 0, width, h, 'forest-bg');
        this.forestParallaxNear.setOrigin(0, 0);
        this.forestParallaxNear.setDepth(-6);
        this.forestParallaxNear.setAlpha(0.22);
        this.forestParallaxNear.setTint(0x1e3a1e);
    }

    /** Draw a row of tree silhouettes for forest parallax */
    private drawTreeSilhouette(
        g: Phaser.GameObjects.Graphics,
        width: number, baseH: number,
        color: number, yFactor: number,
        minH: number, maxH: number, alpha: number
    ): void {
        const baseY = baseH * yFactor;
        let x = -20;

        while (x < width + 20) {
            const treeW = 15 + Math.random() * 35;
            const treeH = minH + Math.random() * (maxH - minH);
            const topY = baseY - treeH;

            // Tree trunk
            const trunkW = treeW * 0.15;
            g.fillStyle(color, alpha * 0.7);
            g.fillRect(x + treeW / 2 - trunkW / 2, baseY - treeH * 0.4, trunkW, treeH * 0.4 + baseH);

            // Canopy — layered triangles for pine/evergreen shape
            g.fillStyle(color, alpha);
            const layers = 2 + Math.floor(Math.random() * 3);
            for (let l = 0; l < layers; l++) {
                const layerY = topY + (treeH * 0.6 * l / layers);
                const layerW = treeW * (0.3 + 0.7 * (l + 1) / layers);
                const layerH = treeH * 0.4;
                g.fillTriangle(
                    x + treeW / 2, layerY,
                    x + treeW / 2 - layerW / 2, layerY + layerH,
                    x + treeW / 2 + layerW / 2, layerY + layerH,
                );
            }

            // Some trees get extra bushy circle canopy
            if (Math.random() < 0.3) {
                g.fillStyle(color, alpha * 0.8);
                g.fillCircle(x + treeW / 2, topY + treeH * 0.2, treeW * 0.4);
            }

            // Fill ground below tree line
            g.fillStyle(color, alpha * 0.5);
            g.fillRect(x, baseY, treeW + 5, baseH);

            x += treeW + 2 + Math.random() * 15;
        }
    }

    private drawCitySilhouette(g: Phaser.GameObjects.Graphics, width: number, baseH: number, color: number, yFactor: number, maxBuildingH: number): void {
        g.fillStyle(color, 1);
        const baseY = baseH * yFactor;
        let x = 0;
        while (x < width) {
            const bw = 20 + Math.random() * 40;
            const bh = 10 + Math.random() * maxBuildingH;
            g.fillRect(x, baseY - bh, bw, bh + baseH);
            // Occasionally add a narrow spire
            if (Math.random() < 0.2) {
                g.fillRect(x + bw * 0.3, baseY - bh - 10 - Math.random() * 20, bw * 0.15, 30);
            }
            // Window dots
            const windowColor = Phaser.Display.Color.IntegerToColor(color);
            const lighter = Phaser.Display.Color.GetColor(
                Math.min(255, windowColor.red + 30),
                Math.min(255, windowColor.green + 25),
                Math.min(255, windowColor.blue + 40)
            );
            g.fillStyle(lighter, 0.4);
            for (let wy = baseY - bh + 5; wy < baseY; wy += 8) {
                for (let wx = x + 4; wx < x + bw - 4; wx += 7) {
                    if (Math.random() < 0.4) {
                        g.fillRect(wx, wy, 3, 3);
                    }
                }
            }
            g.fillStyle(color, 1);
            x += bw + Math.random() * 8;
        }
    }

    private rebuildParallax(width: number): void {
        this.starLayer?.destroy();
        this.cityFarLayer?.destroy();
        this.cityNearLayer?.destroy();
        this.treeFarLayer?.destroy();
        this.treeMidLayer?.destroy();
        this.treeNearLayer?.destroy();
        this.fogLayer?.destroy();
        this.forestParallaxFar?.destroy();
        this.forestParallaxMid?.destroy();
        this.forestParallaxNear?.destroy();
        this.forestParallaxFar = null;
        this.forestParallaxMid = null;
        this.forestParallaxNear = null;
        this.buildParallaxLayers(width);
    }

    private updateParallax(): void {
        const cam = this.cameras.main;
        // City parallax
        if (this.starLayer?.active) {
            this.starLayer.setPosition(-cam.scrollX * (1 - PARALLAX.STAR_SCROLL), -cam.scrollY * (1 - PARALLAX.STAR_SCROLL));
        }
        if (this.cityFarLayer?.active) {
            this.cityFarLayer.setPosition(-cam.scrollX * (1 - PARALLAX.CITY_FAR_SCROLL), -cam.scrollY * (1 - PARALLAX.CITY_FAR_SCROLL));
        }
        if (this.cityNearLayer?.active) {
            this.cityNearLayer.setPosition(-cam.scrollX * (1 - PARALLAX.CITY_NEAR_SCROLL), -cam.scrollY * (1 - PARALLAX.CITY_NEAR_SCROLL));
        }
        // Forest parallax
        const FP = FOREST_PARALLAX;
        if (this.fogLayer?.active) {
            this.fogLayer.setPosition(-cam.scrollX * (1 - FP.FOG_SCROLL), -cam.scrollY * (1 - FP.FOG_SCROLL));
        }
        if (this.treeFarLayer?.active) {
            this.treeFarLayer.setPosition(-cam.scrollX * (1 - FP.TREE_FAR_SCROLL), -cam.scrollY * (1 - FP.TREE_FAR_SCROLL));
        }
        if (this.treeMidLayer?.active) {
            this.treeMidLayer.setPosition(-cam.scrollX * (1 - FP.TREE_MID_SCROLL), -cam.scrollY * (1 - FP.TREE_MID_SCROLL));
        }
        // Forest tileable bg parallax
        if (this.forestBgTiles?.active) {
            this.forestBgTiles.tilePositionX = cam.scrollX * 0.08;
        }
        // Forest TileSprite parallax layers — each scrolls at a different rate
        if (this.forestParallaxFar?.active) {
            this.forestParallaxFar.tilePositionX = cam.scrollX * 0.12;
        }
        if (this.forestParallaxMid?.active) {
            this.forestParallaxMid.tilePositionX = cam.scrollX * 0.2;
        }
        if (this.forestParallaxNear?.active) {
            this.forestParallaxNear.tilePositionX = cam.scrollX * 0.3;
        }
        if (this.treeNearLayer?.active) {
            this.treeNearLayer.setPosition(-cam.scrollX * (1 - FP.TREE_NEAR_SCROLL), -cam.scrollY * (1 - FP.TREE_NEAR_SCROLL));
        }
    }

    // ── Sky background ──────────────────────────────────────────────
    private drawSkyBg(width: number): void {
        const h = GEN_ROWS * TILE_SIZE;

        // Clean up old forest bg tiles
        if (this.forestBgTiles) {
            this.forestBgTiles.destroy();
            this.forestBgTiles = null;
        }

        const biome = getActiveBiome();

        if (biome === Biome.FOREST) {
            // Dark green gradient base
            const steps = 32;
            const stepH = h / steps;
            for (let i = 0; i < steps; i++) {
                const t = i / steps;
                const color = Phaser.Display.Color.Interpolate.ColorWithColor(
                    Phaser.Display.Color.IntegerToColor(FOREST_COLORS.SKY_TOP),
                    Phaser.Display.Color.IntegerToColor(FOREST_COLORS.SKY_BOTTOM),
                    1, t
                );
                const c = Phaser.Display.Color.GetColor(color.r, color.g, color.b);
                this.bgGfx.fillStyle(c);
                this.bgGfx.fillRect(0, i * stepH, width, stepH + 1);
            }
            this.bgGfx.setDepth(-10);
            // Tileable forest image on top — very dark, barely visible, parallax scroll
            const bgTile = this.add.tileSprite(0, 0, width, h, 'forest-bg');
            bgTile.setOrigin(0, 0);
            bgTile.setDepth(-9);
            bgTile.setAlpha(0.15); // barely visible
            bgTile.setTint(0x1a3a2a); // dark green tint
            this.forestBgTiles = bgTile;
        } else {
            const skyTop = COLORS.SKY_TOP;
            const skyBot = COLORS.SKY_BOTTOM;
            const steps = 32;
            const stepH = h / steps;

            for (let i = 0; i < steps; i++) {
                const t = i / steps;
                const color = Phaser.Display.Color.Interpolate.ColorWithColor(
                    Phaser.Display.Color.IntegerToColor(skyTop),
                    Phaser.Display.Color.IntegerToColor(skyBot),
                    1,
                    t
                );
                const c = Phaser.Display.Color.GetColor(color.r, color.g, color.b);
                this.bgGfx.fillStyle(c);
                this.bgGfx.fillRect(0, i * stepH, width, stepH + 1);
            }
            this.bgGfx.setDepth(-10);
        }
    }

    // ── UI Panel ────────────────────────────────────────────────────
    private buildUI(): void {
        const P = UI_PADDING;
        const W = UI_PANEL_WIDTH;

        // Container fixed to camera (setScrollFactor 0)
        this.uiContainer = this.add.container(0, 0);
        this.uiContainer.setScrollFactor(0);
        this.uiContainer.setDepth(100);

        // Panel background
        const bg = this.add.graphics();
        bg.fillStyle(COLORS.UI_PANEL, 0.92);
        bg.fillRoundedRect(0, 0, W, GAME_HEIGHT, 0);
        bg.lineStyle(1, COLORS.UI_ACCENT, 0.5);
        bg.strokeRect(W - 1, 0, 1, GAME_HEIGHT);
        this.uiContainer.add(bg);

        // Title
        const title = this.add.text(P, P, 'MEGAWORLD', {
            fontFamily: UI_FONT,
            fontSize: '16px',
            color: '#00e5ff',
            fontStyle: 'bold',
        });
        this.uiContainer.add(title);

        let y = P + 28;

        // Mode text
        this.modeText = this.add.text(P, y, 'Mode: EDIT', {
            fontFamily: UI_FONT,
            fontSize: `${UI_FONT_SIZE}px`,
            color: '#ffffff',
        });
        this.uiContainer.add(this.modeText);
        y += 24;

        // --- Sliders ---
        y = this.addSlider(y, 'Density', this.sliderDensity, (v) => { this.sliderDensity = v; });
        y = this.addSlider(y, 'Terrain', this.sliderTerrain, (v) => { this.sliderTerrain = v; });
        y = this.addSlider(y, 'Enemies', this.sliderEnemy, (v) => { this.sliderEnemy = v; });
        y = this.addSlider(y, 'Length', this.sliderLength, (v) => { this.sliderLength = v; });

        y += 8;

        // --- Biome toggle ---
        this.biomeLabel = this.add.text(P, y, `Biome: ${this.selectedBiome.toUpperCase()}`, {
            fontFamily: UI_FONT,
            fontSize: `${UI_FONT_SIZE}px`,
            color: '#ffffff',
        });
        this.uiContainer.add(this.biomeLabel);

        const biomeZone = this.add.zone(P + 90, y + 8, 180, 20).setInteractive({ useHandCursor: true });
        this.uiContainer.add(biomeZone);
        biomeZone.on('pointerdown', () => {
            const biomes = Object.values(Biome);
            const idx = biomes.indexOf(this.selectedBiome);
            this.selectedBiome = biomes[(idx + 1) % biomes.length];
            this.biomeLabel.setText(`Biome: ${this.selectedBiome.toUpperCase()}`);
        });
        y += 22;

        y += 4;

        // --- Buttons ---
        y = this.addButton(y, 'GENERATE', COLORS.UI_BUTTON, () => {
            if (this.state.mode === GameMode.PLAY) {
                this.enterEditMode();
            }
            this.doGenerate();
        });
        y += 4;

        y = this.addButton(y, 'PLAY / EDIT', COLORS.UI_ACCENT, () => {
            if (this.state.mode === GameMode.EDIT) {
                this.enterPlayMode();
            } else {
                this.enterEditMode();
            }
        });
        y += 4;

        y = this.addButton(y, 'EXPORT JSON', 0xffaa00, () => {
            this.exportJSON();
        });
        y += 4;

        // --- DELETE TILE — removes current tile type from biome permanently ---
        y = this.addButton(y, 'DEL TILE TYPE', 0xff4444, () => {
            if (!this.lastEditedTile) return;
            const { r, c } = this.lastEditedTile;
            const tile = this.state.tileMap[r]?.[c];
            if (tile >= 1 && tile <= 96) {
                const idx = tile - 1;
                deleteTileForBiome(this.selectedBiome, idx);
                // Remove all instances of this tile from current map
                for (let mr = 0; mr < this.state.rows; mr++) {
                    for (let mc = 0; mc < this.state.cols; mc++) {
                        if (this.state.tileMap[mr][mc] === tile) {
                            this.tileEditor.removeTile(mr, mc);
                        }
                    }
                }
            }
        });
        y += 4;

        // --- FLIP X / FLIP Y — mirror the last placed tile sprite ---
        y = this.addButton(y, 'FLIP X', 0x8888cc, () => {
            if (!this.lastEditedTile) return;
            this.tileEditor.flipLastTile(this.lastEditedTile.r, this.lastEditedTile.c, 'x');
        });
        y += 2;
        y = this.addButton(y, 'FLIP Y', 0x8888cc, () => {
            if (!this.lastEditedTile) return;
            this.tileEditor.flipLastTile(this.lastEditedTile.r, this.lastEditedTile.c, 'y');
        });
        y += 4;
        const muteLabel = { text: 'MUTE: OFF' };
        y = this.addButton(y, muteLabel.text, 0x666688, () => {
            const muted = this.audioManager.toggleMute();
            muteLabel.text = muted ? 'MUTE: ON' : 'MUTE: OFF';
        });

        // Instructions at bottom
        const instr = this.add.text(P, GAME_HEIGHT - 90, [
            'EDIT: Click tile to cycle',
            'Middle-drag to pan',
            'PLAY: Arrow/WASD + Space',
            'X to attack',
        ].join('\n'), {
            fontFamily: UI_FONT,
            fontSize: '10px',
            color: '#888899',
            lineSpacing: 3,
        });
        this.uiContainer.add(instr);

        // ── Small "EDIT" button visible during PLAY mode ─────────────
        this.playToggleBtn = this.add.container(GAME_HEIGHT > 400 ? 10 : 6, 10);
        this.playToggleBtn.setScrollFactor(0);
        this.playToggleBtn.setDepth(100);
        this.playToggleBtn.setVisible(false);

        const toggleBg = this.add.graphics();
        toggleBg.fillStyle(COLORS.UI_PANEL, 0.8);
        toggleBg.fillRoundedRect(0, 0, 80, 32, 6);
        toggleBg.lineStyle(1, COLORS.UI_ACCENT, 0.6);
        toggleBg.strokeRoundedRect(0, 0, 80, 32, 6);
        this.playToggleBtn.add(toggleBg);

        const toggleText = this.add.text(40, 16, 'EDIT', {
            fontFamily: UI_FONT,
            fontSize: '13px',
            color: '#00e5ff',
            fontStyle: 'bold',
        }).setOrigin(0.5);
        this.playToggleBtn.add(toggleText);

        const toggleZone = this.add.zone(40, 16, 80, 32)
            .setInteractive({ useHandCursor: true });
        toggleZone.setScrollFactor(0);
        this.playToggleBtn.add(toggleZone);

        toggleZone.on('pointerdown', () => {
            this.enterEditMode();
        });
    }

    /**
     * Add a labelled slider to the UI. Returns the new Y position.
     */
    private addSlider(
        y: number,
        label: string,
        initial: number,
        onChange: (v: number) => void
    ): number {
        const P = UI_PADDING;
        const SW = UI_PANEL_WIDTH - P * 2; // slider track width

        const lbl = this.add.text(P, y, label, {
            fontFamily: UI_FONT,
            fontSize: `${UI_FONT_SIZE}px`,
            color: '#aaaacc',
        });
        this.uiContainer.add(lbl);
        y += 18;

        // Track
        const track = this.add.graphics();
        track.fillStyle(0x333355);
        track.fillRoundedRect(P, y + 4, SW, 6, 3);
        this.uiContainer.add(track);

        // Thumb
        const thumbX = P + initial * SW;
        const thumb = this.add.circle(thumbX, y + 7, 8, COLORS.UI_ACCENT);
        thumb.setInteractive({ draggable: true, useHandCursor: true });
        this.uiContainer.add(thumb);

        // Value label
        const valText = this.add.text(P + SW + 4, y, initial.toFixed(2), {
            fontFamily: UI_FONT,
            fontSize: '11px',
            color: '#ffffff',
        });
        this.uiContainer.add(valText);

        thumb.on('drag', (_pointer: Phaser.Input.Pointer, dragX: number) => {
            const minX = P;
            const maxX = P + SW;
            const clampedX = Phaser.Math.Clamp(dragX, minX, maxX);
            thumb.x = clampedX;
            const val = (clampedX - minX) / SW;
            onChange(val);
            valText.setText(val.toFixed(2));
        });

        return y + 24;
    }

    /**
     * Add a button to the UI. Returns the new Y position.
     */
    private addButton(
        y: number,
        label: string,
        color: number,
        onClick: () => void
    ): number {
        const P = UI_PADDING;
        const BW = UI_PANEL_WIDTH - P * 2;
        const BH = 28;

        const btnBg = this.add.graphics();
        btnBg.fillStyle(color, 0.85);
        btnBg.fillRoundedRect(P, y, BW, BH, 4);
        this.uiContainer.add(btnBg);

        const btnText = this.add.text(P + BW / 2, y + BH / 2, label, {
            fontFamily: UI_FONT,
            fontSize: `${UI_FONT_SIZE}px`,
            color: '#000000',
            fontStyle: 'bold',
        }).setOrigin(0.5);
        this.uiContainer.add(btnText);

        // Hit zone
        const zone = this.add.zone(P + BW / 2, y + BH / 2, BW, BH)
            .setInteractive({ useHandCursor: true });
        zone.setScrollFactor(0);
        this.uiContainer.add(zone);

        zone.on('pointerover', () => {
            btnBg.clear();
            btnBg.fillStyle(color, 1);
            btnBg.fillRoundedRect(P, y, BW, BH, 4);
        });
        zone.on('pointerout', () => {
            btnBg.clear();
            btnBg.fillStyle(color, 0.85);
            btnBg.fillRoundedRect(P, y, BW, BH, 4);
        });
        zone.on('pointerdown', () => {
            onClick();
        });

        return y + BH + 4;
    }

    // ── Cleanup ─────────────────────────────────────────────────────
    shutdown(): void {
        EventBus.off(EVENTS.PLAYER_DIED, this.onPlayerDied, this);
        EventBus.off(EVENTS.PLAYER_ATTACK, this.onPlayerAttack, this);
        EventBus.off('nuna:attack', this.onNunaAttack, this);
        EventBus.off('drako:attack', this.onDrakoAttack, this);
        this.input.off('pointermove', this.handleCameraDrag, this);
        this.defenseSystem?.shutdown();
        this.audioManager?.shutdown();
        this.starLayer?.destroy();
        this.cityFarLayer?.destroy();
        this.cityNearLayer?.destroy();
        this.forestParallaxFar?.destroy();
        this.forestParallaxMid?.destroy();
        this.forestParallaxNear?.destroy();
        this.forestBgTiles?.destroy();
        this.tileEditor.shutdown();
        this.clearEnemies();
        this.clearHearts();
        this.clearColliders();
        for (const p of this.playerProjectiles) {
            (p as any)._glow?.destroy();
            p.destroy();
        }
        this.playerProjectiles = [];
        for (const g of this.grenades) g.destroy();
        this.grenades = [];
        this.activeDrone?.destroy();
        this.droneGlow?.destroy();
        this.regularTurret?.destroy();
        for (const p of this.regularTurretProjectiles) p.destroy();
        this.regularTurretProjectiles = [];
        this.grenadeAimLine?.destroy();
        this.abilityText?.destroy();
    }
}
