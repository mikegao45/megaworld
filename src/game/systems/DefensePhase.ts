// ── Defense Phase System ─────────────────────────────────────────────
// Manages the post-boss defense phase: prep timer, building, wave spawning
import Phaser from 'phaser';
import {
    TILE_SIZE,
    TILE_EMPTY,
    DEFENSE,
    DefensePhase as Phase,
    GAME_WIDTH,
    GAME_HEIGHT,
    EnemyType,
    isTileSolid,
    ENEMY_SCORE,
    SCENE_FADE_MS,
} from '../core/Constants';
import { EventBus, EVENTS } from '../core/EventBus';
import { GameState } from '../core/GameState';
import { Enemy } from '../objects/Enemy';
import { Turret } from '../objects/Turret';
import type { TileEditor } from './TileEditor';

export class DefenseSystem {
    private scene: Phaser.Scene;
    private state = GameState.instance;
    private tileEditor: TileEditor;
    private phase: Phase = Phase.NONE;
    private prepTimer = 0;

    // Building
    private turretsPlaced = 0;
    private blocksPlaced = 0;
    /** All defense block positions "row,col" */
    public defenseBlocks = new Set<string>();
    /** Blocks the player is currently standing in — temporarily passable */
    public playerPassableBlocks = new Set<string>();
    private turrets: Turret[] = [];
    private turretProjectiles: Phaser.GameObjects.Rectangle[] = [];
    private keyT!: Phaser.Input.Keyboard.Key;
    private keyC!: Phaser.Input.Keyboard.Key;

    // Wave
    private waveSpawned = 0;
    private waveSpawnTimer = 0;
    private waveComplete = false;

    // HUD
    private hudContainer!: Phaser.GameObjects.Container;
    private timerText!: Phaser.GameObjects.Text;
    private infoText!: Phaser.GameObjects.Text;
    private resourceText!: Phaser.GameObjects.Text;

    // References injected from Game scene
    private enemies!: Enemy[];
    private enemyGroup!: Phaser.Physics.Arcade.Group;
    private getPlayer!: () => Phaser.Physics.Arcade.Sprite | null;
    private rebuildPhysics!: () => void;

    constructor(scene: Phaser.Scene, tileEditor: TileEditor) {
        this.scene = scene;
        this.tileEditor = tileEditor;

        if (scene.input.keyboard) {
            this.keyT = scene.input.keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.T, false);
            this.keyC = scene.input.keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.C, false);
        }

        this.buildHud();
    }

    /** Wire in references from Game scene */
    init(
        enemies: Enemy[],
        enemyGroup: Phaser.Physics.Arcade.Group,
        _platformGroup: Phaser.Physics.Arcade.StaticGroup,
        getPlayer: () => Phaser.Physics.Arcade.Sprite | null,
        rebuildPhysics: () => void,
    ): void {
        this.enemies = enemies;
        this.enemyGroup = enemyGroup;
        this.getPlayer = getPlayer;
        this.rebuildPhysics = rebuildPhysics;
    }

    get currentPhase(): Phase {
        return this.phase;
    }

    /** Active turrets (for projectile collision checks) */
    get activeTurrets(): Turret[] {
        return this.turrets.filter(t => t.active);
    }

    /** Remove a destroyed turret from the list */
    removeTurret(turret: Turret): void {
        const idx = this.turrets.indexOf(turret);
        if (idx >= 0) this.turrets.splice(idx, 1);
        this.turretsPlaced = this.turrets.length;
    }

    /** Start the 3 minute prep phase */
    startPrep(): void {
        this.phase = Phase.PREP;
        this.prepTimer = DEFENSE.PREP_DURATION;
        this.turretsPlaced = 0;
        this.blocksPlaced = 0;
        this.waveSpawned = 0;
        this.waveComplete = false;
        this.turrets = [];
        this.turretProjectiles = [];

        this.hudContainer.setVisible(true);
        this.updateHud();

        // Announcement
        const announce = this.scene.add.text(GAME_WIDTH / 2, GAME_HEIGHT * 0.3,
            'BOSS DEFEATED!\nBUILD YOUR DEFENSES!', {
                fontFamily: 'Arial Black',
                fontSize: '28px',
                color: '#ffcc00',
                stroke: '#000000',
                strokeThickness: 5,
                align: 'center',
            }).setOrigin(0.5).setScrollFactor(0).setDepth(110);

        this.scene.tweens.add({
            targets: announce,
            alpha: 0,
            y: GAME_HEIGHT * 0.25,
            duration: 3000,
            ease: 'Power2',
            onComplete: () => announce.destroy(),
        });

        this.scene.cameras.main.flash(400, 255, 204, 0, true);
        EventBus.emit(EVENTS.DEFENSE_PREP_START);
    }

    /** Fill terrain gaps so wave enemies have a clear path */
    private fillGaps(): void {
        const map = this.state.tileMap;
        const groundRow = this.state.rows - 1;
        for (let c = 0; c < this.state.cols; c++) {
            // Check if this column has any solid ground
            let hasSolid = false;
            for (let r = 0; r < this.state.rows; r++) {
                if (isTileSolid(map[r][c])) { hasSolid = true; break; }
            }
            if (!hasSolid) {
                // Fill the bottom row with a tile to bridge the gap
                this.tileEditor.placeTile(groundRow, c, DEFENSE.BLOCK_TILE);
            }
        }
        this.rebuildPhysics();
    }

    /** Start the enemy wave */
    private startWave(): void {
        this.phase = Phase.WAVE;
        this.waveSpawnTimer = 0;

        // Fill terrain gaps so enemies can traverse the level
        this.fillGaps();

        const announce = this.scene.add.text(GAME_WIDTH / 2, GAME_HEIGHT * 0.3,
            'WAVE INCOMING!', {
                fontFamily: 'Arial Black',
                fontSize: '36px',
                color: '#ff2244',
                stroke: '#000000',
                strokeThickness: 6,
            }).setOrigin(0.5).setScrollFactor(0).setDepth(110);

        this.scene.tweens.add({
            targets: announce,
            alpha: 0,
            scaleX: 1.5,
            scaleY: 1.5,
            duration: 2000,
            ease: 'Power2',
            onComplete: () => announce.destroy(),
        });

        this.scene.cameras.main.shake(500, 0.01);
        EventBus.emit(EVENTS.DEFENSE_WAVE_START);
    }

    update(delta: number): void {
        if (this.phase === Phase.NONE) return;

        // Check if player has left any passable blocks → make them solid again
        this.updatePassableBlocks();

        if (this.phase === Phase.PREP) {
            this.prepTimer -= delta;
            if (this.prepTimer <= 0) {
                this.prepTimer = 0;
                this.startWave();
            }
            this.checkPlacement();
            this.updateHud();
        }

        if (this.phase === Phase.WAVE) {
            // Spawn wave enemies
            if (this.waveSpawned < DEFENSE.WAVE_TOTAL) {
                this.waveSpawnTimer += delta;
                if (this.waveSpawnTimer >= DEFENSE.WAVE_SPAWN_INTERVAL) {
                    this.waveSpawnTimer = 0;
                    this.spawnWaveEnemy();
                }
            } else if (!this.waveComplete) {
                this.waveComplete = true;
            }

            // Can still place during wave (but limited)
            this.checkPlacement();

            // Assign turret targets to wave enemies
            this.assignTurretTargets();

            // Update turrets
            this.updateTurrets(delta);
            this.updateTurretProjectiles();

            // Wave enemies attack turrets
            this.checkWaveTurretAttacks(delta);

            // Wave enemy block-breaking
            this.checkWaveBlockBreaking(delta);

            // Warmachine staircase building
            this.checkWarmachineBuilding(delta);

            // Victory check
            if (this.waveComplete) {
                const alive = this.enemies.filter(e => e.active && e.isWaveEnemy).length;
                if (alive === 0) {
                    this.onVictory();
                }
            }

            this.updateHud();
        }
    }

    /** Once the player leaves a defense block tile, it becomes solid */
    private updatePassableBlocks(): void {
        if (this.playerPassableBlocks.size === 0) return;
        const player = this.getPlayer();
        if (!player) return;

        const playerCol = Math.floor(player.x / TILE_SIZE);
        const playerRow = Math.floor(player.y / TILE_SIZE);
        const playerKey = `${playerRow},${playerCol}`;

        for (const key of [...this.playerPassableBlocks]) {
            if (key !== playerKey) {
                // Player has left this tile — make it solid
                this.playerPassableBlocks.delete(key);
            }
        }
    }

    /** Check if a platform sprite at (x,y) is a passable defense block for the player */
    isPassableForPlayer(tileX: number, tileY: number): boolean {
        if (this.playerPassableBlocks.size === 0) return false;
        const col = Math.floor(tileX / TILE_SIZE);
        const row = Math.floor(tileY / TILE_SIZE);
        return this.playerPassableBlocks.has(`${row},${col}`);
    }

    private checkPlacement(): void {
        const player = this.getPlayer();
        if (!player) return;

        // Use body center for tile calculation (player origin is at feet)
        const body = player.body as Phaser.Physics.Arcade.Body;
        const centerY = body ? body.center.y : player.y;
        const col = Math.floor(player.x / TILE_SIZE);
        const row = Math.floor(centerY / TILE_SIZE);
        const tx = col * TILE_SIZE + TILE_SIZE / 2;
        const ty = row * TILE_SIZE + TILE_SIZE / 2;

        // t — place turret (if over limit, delete oldest)
        if (Phaser.Input.Keyboard.JustDown(this.keyT)) {
            if (this.turrets.length >= DEFENSE.MAX_TURRETS) {
                const oldest = this.turrets.shift()!;
                oldest.destroy();
            }
            const turret = new Turret(this.scene, tx, ty);
            turret.showPlacementFlash();
            this.turrets.push(turret);
            this.turretsPlaced = this.turrets.length;
            EventBus.emit(EVENTS.TURRET_PLACED);
        }

        // c — place block at player's tile (player can walk through it)
        if (Phaser.Input.Keyboard.JustDown(this.keyC) && this.blocksPlaced < DEFENSE.MAX_BLOCKS) {
            if (row >= 0 && row < this.state.rows && col >= 0 && col < this.state.cols) {
                if (this.state.tileMap[row][col] === TILE_EMPTY) {
                    const key = `${row},${col}`;
                    this.tileEditor.placeTile(row, col, DEFENSE.BLOCK_TILE);
                    this.defenseBlocks.add(key);
                    // Player is standing in it — make passable until they leave
                    this.playerPassableBlocks.add(key);
                    this.rebuildPhysics();
                    this.blocksPlaced++;

                    // Visual flash
                    const flash = this.scene.add.rectangle(tx, ty, TILE_SIZE, TILE_SIZE, 0xffffff, 0.6);
                    flash.setDepth(90);
                    this.scene.tweens.add({
                        targets: flash,
                        alpha: 0,
                        duration: 200,
                        onComplete: () => flash.destroy(),
                    });

                    EventBus.emit(EVENTS.BLOCK_PLACED);
                }
            }
        }
    }

    private spawnWaveEnemy(): void {
        // Weighted random type: 40% breeder, 35% mun, 25% warmachine
        const roll = Math.random();
        let type: EnemyType;
        if (roll < 0.4) type = 'breeder';
        else if (roll < 0.75) type = 'mun';
        else type = 'warmachine';

        // Spawn at roughly halfway through the level
        const col = Math.floor(this.state.cols / 2) + Math.floor(Math.random() * 5 - 2);
        // Find ground row at spawn column
        let spawnRow = 0;
        for (let r = 0; r < this.state.rows; r++) {
            if (isTileSolid(this.state.tileMap[r][col])) {
                spawnRow = r - 1;
                break;
            }
        }
        if (spawnRow < 0) spawnRow = this.state.rows - 2;

        const enemy = new Enemy(this.scene, col, spawnRow, type);
        enemy.isWaveEnemy = true;
        // Wave enemies are tougher
        enemy.hp *= DEFENSE.WAVE_HP_MULT;
        enemy.maxHp = enemy.hp;
        // Multi-jump: 60% single, 30% double, 10% triple
        const jumpRoll = Math.random();
        enemy.waveMaxJumps = jumpRoll < 0.6 ? 1 : (jumpRoll < 0.9 ? 2 : 3);
        this.enemyGroup.add(enemy);
        this.enemies.push(enemy);
        this.waveSpawned++;
    }

    private updateTurrets(delta: number): void {
        for (const turret of this.turrets) {
            const result = turret.update(0, delta, this.enemies);
            if (result) {
                this.fireTurretProjectile(result.x, result.y, result.target);
            }
        }
    }

    private fireTurretProjectile(fromX: number, fromY: number, target: Enemy): void {
        const angle = Phaser.Math.Angle.Between(fromX, fromY, target.x, target.y);
        const bullet = this.scene.add.rectangle(fromX, fromY, 6, 6, DEFENSE.TURRET_COLOR, 1);
        bullet.setDepth(85);
        this.scene.physics.add.existing(bullet);
        const bBody = bullet.body as Phaser.Physics.Arcade.Body;
        bBody.setVelocity(
            Math.cos(angle) * DEFENSE.TURRET_PROJECTILE_SPEED,
            Math.sin(angle) * DEFENSE.TURRET_PROJECTILE_SPEED
        );
        bBody.setAllowGravity(false);
        this.turretProjectiles.push(bullet);

        // Auto-destroy after 2s
        this.scene.time.delayedCall(2000, () => {
            const idx = this.turretProjectiles.indexOf(bullet);
            if (idx >= 0) this.turretProjectiles.splice(idx, 1);
            bullet.destroy();
        });
    }

    private updateTurretProjectiles(): void {
        for (let i = this.turretProjectiles.length - 1; i >= 0; i--) {
            const bullet = this.turretProjectiles[i];
            if (!bullet.active) {
                this.turretProjectiles.splice(i, 1);
                continue;
            }

            // Check hit against enemies
            for (const enemy of this.enemies) {
                if (!enemy.active) continue;
                const d = Phaser.Math.Distance.Between(bullet.x, bullet.y, enemy.x, enemy.y);
                if (d < TILE_SIZE * 0.5) {
                    const killed = enemy.takeDamage(DEFENSE.TURRET_DAMAGE);
                    if (killed) {
                        const idx = this.enemies.indexOf(enemy);
                        if (idx >= 0) this.enemies.splice(idx, 1);

                        // Death particles
                        this.spawnDeathParticles(enemy.x, enemy.y);
                        enemy.destroy();

                        // Score
                        const score = ENEMY_SCORE[enemy.enemyType] ?? 100;
                        this.state.score += score;
                        EventBus.emit(EVENTS.SCORE_CHANGED, { score: this.state.score, delta: score });
                        EventBus.emit(EVENTS.ENEMY_KILLED);
                    }

                    // Destroy bullet
                    this.turretProjectiles.splice(i, 1);
                    bullet.destroy();
                    break;
                }
            }
        }
    }

    /** Assign nearest turret as target for wave enemies — or player if no turrets */
    private assignTurretTargets(): void {
        const activeTurrets = this.turrets.filter(t => t.active);
        const player = this.getPlayer();
        for (const enemy of this.enemies) {
            if (!enemy.active || !enemy.isWaveEnemy) continue;
            // Always update player position for fallback chasing
            if (player) enemy.setPlayerTarget(player.x, player.y);
            if (activeTurrets.length === 0) {
                enemy.setTurretTarget(null);
                continue;
            }
            // Find nearest turret
            let nearest = activeTurrets[0];
            let nearestDist = Phaser.Math.Distance.Between(enemy.x, enemy.y, nearest.x, nearest.y);
            for (let i = 1; i < activeTurrets.length; i++) {
                const d = Phaser.Math.Distance.Between(enemy.x, enemy.y, activeTurrets[i].x, activeTurrets[i].y);
                if (d < nearestDist) {
                    nearestDist = d;
                    nearest = activeTurrets[i];
                }
            }
            enemy.setTurretTarget({ x: nearest.x, y: nearest.y, obj: nearest });
        }
    }

    /** Wave enemies damage turrets when close enough */
    private turretDmgTimer = 0;
    private checkWaveTurretAttacks(delta: number): void {
        // Global tick — check every 500ms for all enemies near turrets
        this.turretDmgTimer += delta;
        if (this.turretDmgTimer < 500) return;
        this.turretDmgTimer = 0;

        for (let ti = this.turrets.length - 1; ti >= 0; ti--) {
            const turret = this.turrets[ti];
            if (!turret.active) continue;

            // Count all wave enemies within attack range of this turret
            let hitsThisTick = 0;
            for (const enemy of this.enemies) {
                if (!enemy.active || !enemy.isWaveEnemy) continue;
                // Use generous horizontal + vertical check (enemies walk through turrets)
                const dx = Math.abs(enemy.x - turret.x);
                const dy = Math.abs(enemy.y - turret.y);
                if (dx < TILE_SIZE * 2 && dy < TILE_SIZE * 2) {
                    hitsThisTick++;
                    // Visual: enemy does attack anim
                    enemy.playAttackAnim();
                }
            }

            if (hitsThisTick > 0) {
                const destroyed = turret.takeDamage(hitsThisTick);
                if (destroyed) {
                    this.spawnBlockBreakParticles(turret.x, turret.y);
                    turret.destroy();
                    this.turrets.splice(ti, 1);
                    this.turretsPlaced = this.turrets.length;
                }
            }
        }
    }

    /** Wave enemies break blocks they're pushing against */
    private waveBlockHits = new Map<string, number>();

    private checkWaveBlockBreaking(_delta: number): void {
        for (const enemy of this.enemies) {
            if (!enemy.active || !enemy.isWaveEnemy) continue;
            if (!enemy.isBlockedForward) continue;

            // Find the tile in the direction the enemy is moving
            const body = enemy.body as Phaser.Physics.Arcade.Body;
            const dir = body?.blocked.right ? 1 : (body?.blocked.left ? -1 : 1);
            const col = Math.floor(enemy.x / TILE_SIZE) + dir;
            const row = Math.floor(enemy.y / TILE_SIZE);

            if (col < 0 || col >= this.state.cols || row < 0 || row >= this.state.rows) continue;
            if (!isTileSolid(this.state.tileMap[row][col])) continue;
            // Bottom row is indestructible floor
            if (row >= this.state.rows - 1) continue;

            const key = `${row},${col}`;
            const hits = (this.waveBlockHits.get(key) ?? 0) + 1;
            this.waveBlockHits.set(key, hits);

            if (hits >= DEFENSE.WAVE_BLOCK_BREAK_HITS) {
                this.waveBlockHits.delete(key);
                this.defenseBlocks.delete(key);
                this.playerPassableBlocks.delete(key);
                const tx = col * TILE_SIZE + TILE_SIZE / 2;
                const ty = row * TILE_SIZE + TILE_SIZE / 2;
                this.tileEditor.removeTile(row, col);
                this.spawnBlockBreakParticles(tx, ty);
                this.rebuildPhysics();
            }
        }
    }

    /**
     * Warmachine wave enemies aggressively build staircase blocks toward the player.
     * They place blocks around themselves to create ramps upward, and build on top
     * of walls they're stuck against. Any warmachine will build when player is above.
     */
    private wmBuildTimer = 0;
    private checkWarmachineBuilding(delta: number): void {
        this.wmBuildTimer += delta;
        if (this.wmBuildTimer < DEFENSE.WM_BUILD_INTERVAL) return;
        this.wmBuildTimer = 0;

        const player = this.getPlayer();
        if (!player) return;

        let didBuild = false;
        for (const enemy of this.enemies) {
            if (!enemy.active || !enemy.isWaveEnemy) continue;
            if (enemy.enemyType !== 'warmachine') continue;

            // Build if player is even slightly above
            const heightDiff = enemy.y - player.y;
            if (heightDiff < TILE_SIZE * DEFENSE.WM_BUILD_HEIGHT_TRIGGER) continue;

            const body = enemy.body as Phaser.Physics.Arcade.Body;
            if (!body) continue;

            const enemyCol = Math.floor(body.center.x / TILE_SIZE);
            const dirToPlayer = player.x > enemy.x ? 1 : -1;

            // Find the ground row below the enemy
            let groundRow = this.state.rows - 1;
            for (let r = Math.floor(body.bottom / TILE_SIZE); r < this.state.rows; r++) {
                if (isTileSolid(this.state.tileMap[r][enemyCol])) {
                    groundRow = r;
                    break;
                }
            }

            // Strategy 1: If blocked, build on top of the blocking wall
            if (body.blocked.right || body.blocked.left) {
                const wallCol = body.blocked.right ? enemyCol + 1 : enemyCol - 1;
                if (wallCol >= 0 && wallCol < this.state.cols) {
                    // Find the top of this wall column
                    for (let r = 0; r < this.state.rows; r++) {
                        if (isTileSolid(this.state.tileMap[r][wallCol])) {
                            const buildRow = r - 1;
                            if (buildRow >= 0 && !isTileSolid(this.state.tileMap[buildRow][wallCol])) {
                                this.tileEditor.placeTile(buildRow, wallCol, DEFENSE.BLOCK_TILE);
                                didBuild = true;
                                this.flashBlock(wallCol, buildRow);
                                enemy.playAttackAnim();
                            }
                            break;
                        }
                    }
                }
            }

            // Strategy 2: Place a step block ahead and above current position
            const aheadCol = enemyCol + dirToPlayer;
            if (aheadCol >= 0 && aheadCol < this.state.cols) {
                const stepRow = groundRow - 1;
                if (stepRow >= 0 && !isTileSolid(this.state.tileMap[stepRow][aheadCol])) {
                    this.tileEditor.placeTile(stepRow, aheadCol, DEFENSE.BLOCK_TILE);
                    didBuild = true;
                    this.flashBlock(aheadCol, stepRow);
                    enemy.playAttackAnim();
                }
            }

            // Strategy 3: Randomly place a block in the column directly toward player
            // at a height between enemy and player — scaffolding
            if (Math.random() < 0.4) {
                const playerRow = Math.floor(player.y / TILE_SIZE);
                const randRow = playerRow + 1 + Math.floor(Math.random() * Math.max(1, groundRow - playerRow - 1));
                const randCol = enemyCol + dirToPlayer * Math.floor(Math.random() * 3);
                if (randRow >= 0 && randRow < this.state.rows && randCol >= 0 && randCol < this.state.cols) {
                    if (!isTileSolid(this.state.tileMap[randRow][randCol])) {
                        this.tileEditor.placeTile(randRow, randCol, DEFENSE.BLOCK_TILE);
                        didBuild = true;
                        this.flashBlock(randCol, randRow);
                    }
                }
            }
        }

        if (didBuild) {
            this.rebuildPhysics();
        }
    }

    private flashBlock(col: number, row: number): void {
        const tx = col * TILE_SIZE + TILE_SIZE / 2;
        const ty = row * TILE_SIZE + TILE_SIZE / 2;
        const flash = this.scene.add.rectangle(tx, ty, TILE_SIZE, TILE_SIZE, 0xff8800, 0.5);
        flash.setDepth(90);
        this.scene.tweens.add({
            targets: flash,
            alpha: 0,
            duration: 300,
            onComplete: () => flash.destroy(),
        });
    }

    private onVictory(): void {
        this.phase = Phase.NONE;
        this.hudContainer.setVisible(false);

        this.scene.cameras.main.flash(300, 255, 204, 0, true);
        this.scene.cameras.main.fadeOut(SCENE_FADE_MS + 200, 0, 0, 0);
        this.scene.cameras.main.once('camerafadeoutcomplete', () => {
            (this.scene as any).scene.start('Victory', { score: this.state.score });
        });

        EventBus.emit(EVENTS.DEFENSE_VICTORY);
    }

    // ── HUD ──────────────────────────────────────────────────────────
    private buildHud(): void {
        this.hudContainer = this.scene.add.container(0, 0);
        this.hudContainer.setScrollFactor(0);
        this.hudContainer.setDepth(105);
        this.hudContainer.setVisible(false);

        // Timer — top center
        this.timerText = this.scene.add.text(GAME_WIDTH / 2, 12, '3:00', {
            fontFamily: 'Arial Black',
            fontSize: '32px',
            color: '#ffcc00',
            stroke: '#000000',
            strokeThickness: 4,
        }).setOrigin(0.5, 0);
        this.hudContainer.add(this.timerText);

        // Info text — below timer
        this.infoText = this.scene.add.text(GAME_WIDTH / 2, 48, 'BUILD DEFENSES!', {
            fontFamily: 'Arial',
            fontSize: '14px',
            color: '#00e5ff',
            stroke: '#000000',
            strokeThickness: 2,
        }).setOrigin(0.5, 0);
        this.hudContainer.add(this.infoText);

        // Resource text — below info
        this.resourceText = this.scene.add.text(GAME_WIDTH / 2, 66, '', {
            fontFamily: 'Arial',
            fontSize: '12px',
            color: '#ffffff',
            stroke: '#000000',
            strokeThickness: 2,
        }).setOrigin(0.5, 0);
        this.hudContainer.add(this.resourceText);
    }

    private updateHud(): void {
        if (this.phase === Phase.PREP) {
            const secs = Math.ceil(this.prepTimer / 1000);
            const min = Math.floor(secs / 60);
            const sec = secs % 60;
            this.timerText.setText(`${min}:${sec.toString().padStart(2, '0')}`);

            // Urgent color when under 30s
            if (secs <= 30) {
                this.timerText.setColor('#ff2244');
            } else if (secs <= 60) {
                this.timerText.setColor('#ffaa00');
            } else {
                this.timerText.setColor('#ffcc00');
            }

            this.infoText.setText('T = Turret  |  C = Block');
            this.resourceText.setText(
                `Turrets: ${this.turretsPlaced}/${DEFENSE.MAX_TURRETS}  |  Blocks: ${this.blocksPlaced}/${DEFENSE.MAX_BLOCKS}`
            );
        } else if (this.phase === Phase.WAVE) {
            const alive = this.enemies.filter(e => e.active && e.isWaveEnemy).length;
            this.timerText.setText(`${alive}`);
            this.timerText.setColor('#ff2244');
            this.infoText.setText('ENEMIES REMAINING');
            this.resourceText.setText(
                `Turrets: ${this.turretsPlaced}/${DEFENSE.MAX_TURRETS}  |  Blocks: ${this.blocksPlaced}/${DEFENSE.MAX_BLOCKS}`
            );
        }
    }

    // ── Particle helpers ─────────────────────────────────────────────
    private spawnDeathParticles(x: number, y: number): void {
        const colors = [0xff2244, 0xff6644, 0xffaa00, 0xff0066];
        for (let i = 0; i < 12; i++) {
            const color = colors[Math.floor(Math.random() * colors.length)];
            const size = 3 + Math.random() * 4;
            const p = this.scene.add.rectangle(x, y, size, size, color, 1);
            p.setDepth(90);
            const angle = (Math.PI * 2 * i) / 12 + (Math.random() - 0.5) * 0.5;
            const speed = 80 + Math.random() * 120;
            const dur = 250 + Math.random() * 150;
            this.scene.tweens.add({
                targets: p,
                x: x + Math.cos(angle) * speed * (dur / 1000),
                y: y + Math.sin(angle) * speed * (dur / 1000) + 20,
                alpha: 0,
                scaleX: 0.1,
                scaleY: 0.1,
                duration: dur,
                ease: 'Power2',
                onComplete: () => p.destroy(),
            });
        }
    }

    private spawnBlockBreakParticles(x: number, y: number): void {
        const colors = [0x886644, 0xaa8866, 0x664422, 0xccaa88];
        for (let i = 0; i < 8; i++) {
            const color = colors[Math.floor(Math.random() * colors.length)];
            const size = 4 + Math.random() * 5;
            const p = this.scene.add.rectangle(x, y, size, size, color, 1);
            p.setDepth(90);
            const angle = (Math.PI * 2 * i) / 8 + (Math.random() - 0.5) * 0.5;
            const speed = 50 + Math.random() * 80;
            const dur = 250 + Math.random() * 150;
            this.scene.tweens.add({
                targets: p,
                x: x + Math.cos(angle) * speed * (dur / 1000),
                y: y + Math.sin(angle) * speed * (dur / 1000) + 30,
                alpha: 0,
                duration: dur,
                ease: 'Power2',
                onComplete: () => p.destroy(),
            });
        }
    }

    shutdown(): void {
        for (const t of this.turrets) t.destroy();
        for (const p of this.turretProjectiles) p.destroy();
        this.turrets = [];
        this.turretProjectiles = [];
        this.hudContainer?.destroy();
        this.phase = Phase.NONE;
    }
}
