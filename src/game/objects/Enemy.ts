// ── Enemy Entity — Breeder, Birdwing (boss), Mun (ranged) ───────────
import Phaser from 'phaser';
import {
    TILE_SIZE,
    ENEMY,
    ENEMY_TYPES,
    ENEMY_HP,
    EnemyType,
    BREEDER_SPRITES,
    BIRDWING_SPRITES,
    MUN_SPRITES,
    WARMACHINE_SPRITES,
    MUN_PROJECTILE,
    BIRDWING_PROJECTILE,
    WARMACHINE_PROJECTILE,
    DEFENSE,
} from '../core/Constants';

// Scale factors per enemy type
const ENEMY_SCALE: Record<string, number> = {
    breeder: 1.5,
    birdwing: 3.0, // final boss — 3x size
    mun: 1.5,
    warmachine: 1.8,
};

export class Enemy extends Phaser.Physics.Arcade.Sprite {
    public enemyType: EnemyType;
    public hp: number;
    public maxHp: number;
    private direction: number = -1;
    private patrolTimer = 0;
    private patrolFlipTime: number;
    // Direction debounce — prevents rapid back-and-forth flipping
    private dirLockTimer = 0;
    private readonly DIR_LOCK_MS = 500;
    // Mun shooting / Birdwing attack timer
    private fireTimer = 0;
    private isDoingAttack = false;
    private hpBar?: Phaser.GameObjects.Graphics;
    // Birdwing chase target (player position updated each frame)
    private chaseTarget: { x: number; y: number } | null = null;
    private birdwingActivated = false;
    // Birdwing multi-jump (fly)
    private birdwingJumpCount = 0;
    private birdwingJumpCooldown = 0;
    private readonly BIRDWING_MAX_JUMPS = 4;
    // Stun system (birdwing)
    private stunTimer = 0;
    private stunCooldown = 0;
    // Wave enemy properties
    public isWaveEnemy = false;
    private jumpTimer = 0;
    private blockHitTimer = 0;
    // Turret targeting for wave enemies
    private turretTarget: { x: number; y: number; obj: any } | null = null;
    // Drunken chaos mode — each enemy has its own behavior that shifts randomly
    private waveBehavior: 'turret' | 'player' | 'wander' | 'rampage' = 'turret';
    private behaviorTimer = 0;
    private wanderDir = 1;
    private wanderOffset = 0; // random Y-offset so they don't stack
    // Multi-jump for wave enemies — 30% get double jump, 10% get triple
    public waveMaxJumps = 1;
    private waveJumpCount = 0;
    // Oscillation detection for wave enemies
    private lastWaveDir = 0;
    private waveFlipCount = 0;
    private waveFlipResetTimer = 0;

    constructor(scene: Phaser.Scene, col: number, row: number, type?: EnemyType) {
        // Weighted random: 40% breeder, 40% mun, 20% warmachine
        let eType: EnemyType;
        if (type) {
            eType = type;
        } else {
            const roll = Math.random();
            eType = roll < 0.4 ? 'breeder' : roll < 0.8 ? 'mun' : 'warmachine';
        }
        const idleKey = Enemy.getIdleKey(eType);

        const x = col * TILE_SIZE + TILE_SIZE / 2;
        const y = (row + 1) * TILE_SIZE;
        super(scene, x, y, idleKey, 0);

        this.enemyType = eType;
        this.hp = ENEMY_HP[eType];
        this.maxHp = this.hp;
        this.patrolFlipTime = 2000 + Math.random() * 2000;

        scene.add.existing(this);
        scene.physics.add.existing(this);

        // Display size
        const enemyScale = ENEMY_SCALE[eType] ?? 1;
        const size = ENEMY.DISPLAY_SIZE * enemyScale;
        this.setDisplaySize(size, size);

        // Origin — birdwing needs feet closer to bottom due to large size
        const originY = eType === 'birdwing' ? 0.74 : 0.84;
        this.setOrigin(0.5, originY);

        const scale = size / this.width;
        const bodyW = TILE_SIZE * (eType === 'birdwing' ? 1.0 : 0.5);
        const bodyH = TILE_SIZE * (eType === 'birdwing' ? 1.5 : 0.7);
        this.body!.setSize(bodyW / scale, bodyH / scale);
        this.body!.setOffset(
            (this.width - bodyW / scale) / 2,
            this.width * originY - bodyH / scale
        );

        const body = this.body as Phaser.Physics.Arcade.Body;
        body.setGravityY(0);
        body.setCollideWorldBounds(false);

        this.direction = Math.random() > 0.5 ? 1 : -1;
        this.setFlipX(this.direction < 0);

        this.playEnemyAnim('idle');

        // HP bar for enemies with more than 1 HP
        if (this.maxHp > 1) {
            this.hpBar = scene.add.graphics();
            this.hpBar.setDepth(91);
        }
    }

    /** Stun this enemy (birdwing only). 1s stun, 5s cooldown. */
    tryStun(): void {
        if (this.enemyType !== 'birdwing') return;
        if (this.stunCooldown > 0 || this.stunTimer > 0) return;
        this.stunTimer = 1000;
        this.stunCooldown = 5000;
        this.setVelocityX(0);
        this.setVelocityY(0);
        this.setTint(0x8888ff); // blue tint = stunned
    }

    /** Take damage. Returns true if killed. */
    takeDamage(amount: number): boolean {
        this.hp -= amount;

        // Flash red
        this.setTint(0xff0000);
        if (this.scene) {
            this.scene.time.delayedCall(120, () => {
                if (this.active) this.clearTint();
            });
        }

        this.updateHpBar();

        return this.hp <= 0;
    }

    update(_time: number, delta: number): void {
        const body = this.body as Phaser.Physics.Arcade.Body;
        if (!body) return;

        // Tick direction lock timer
        if (this.dirLockTimer > 0) this.dirLockTimer -= delta;

        // Tick stun timers
        if (this.stunCooldown > 0) this.stunCooldown -= delta;
        if (this.stunTimer > 0) {
            this.stunTimer -= delta;
            this.setVelocityX(0);
            if (this.stunTimer <= 0) {
                this.clearTint();
            } else {
                // Wobble effect while stunned
                this.setTint(0x8888ff);
            }
            this.updateHpBar();
            return; // skip all AI while stunned
        }

        // ── Wave enemy AI — aggressive leftward push ─────────────────
        if (this.isWaveEnemy) {
            this.updateWaveAI(body, delta);
            this.updateHpBar();
            if (this.y > 2000) this.destroy();
            return;
        }

        // Patrol fallback
        this.patrolTimer += delta;
        if (this.patrolTimer >= this.patrolFlipTime) {
            this.patrolTimer = 0;
            this.trySetDirection(this.direction * -1);
        }

        // Skip movement if doing an attack animation
        if (this.isDoingAttack) {
            this.updateHpBar();
            return;
        }

        // Movement speed — birdwing is fast, warmachine medium, others normal
        const baseSpeed = this.enemyType === 'birdwing' ? ENEMY.SPEED * 1.5
            : this.enemyType === 'warmachine' ? ENEMY.SPEED * 1.1
            : ENEMY.SPEED;

        // ALL enemies chase the player once on screen
        if (this.chaseTarget) {
            const cam = this.scene.cameras.main;
            const onScreen = this.x > cam.scrollX - TILE_SIZE * 2
                && this.x < cam.scrollX + cam.width + TILE_SIZE * 2;
            if (onScreen && !this.birdwingActivated) {
                this.birdwingActivated = true; // reuse flag for all types — "activated"
            }

            if (this.birdwingActivated) {
                const dx = this.chaseTarget.x - this.x;
                this.trySetDirection(dx > 0 ? 1 : -1);
                // Sprint faster when far away
                const dist = Math.abs(dx);
                const chaseSpeed = dist > TILE_SIZE * 6 ? baseSpeed * 1.3 : baseSpeed;
                this.setVelocityX(chaseSpeed * this.direction);

                // Jump toward player if blocked or player is above
                const blockedFwd = (this.direction > 0 && body.blocked.right) || (this.direction < 0 && body.blocked.left);
                const playerAbove = this.chaseTarget.y < this.y - TILE_SIZE;

                // Birdwing: multi-jump up to 4
                if (this.enemyType === 'birdwing') {
                    if (body.blocked.down) this.birdwingJumpCount = 0;
                    if (this.birdwingJumpCooldown > 0) this.birdwingJumpCooldown -= delta;
                    if ((playerAbove || blockedFwd) && this.birdwingJumpCount < this.BIRDWING_MAX_JUMPS && this.birdwingJumpCooldown <= 0) {
                        this.setVelocityY(-480);
                        this.birdwingJumpCount++;
                        this.birdwingJumpCooldown = 300;
                    }
                } else {
                    // Other enemies: single jump when blocked or player above
                    if (body.blocked.down && (blockedFwd || playerAbove)) {
                        this.setVelocityY(-420);
                    }
                }
            } else {
                // Not yet seen — just patrol
                this.setVelocityX(baseSpeed * this.direction);
            }
        } else {
            this.setVelocityX(baseSpeed * this.direction);
        }

        // Animation
        if (body.blocked.down) {
            if (Math.abs(body.velocity.x) > 10) {
                this.playEnemyAnimIfNot('walk');
            } else {
                this.playEnemyAnimIfNot('idle');
            }
        }

        // Breeder — periodically attack while patrolling (melee only)
        if (this.enemyType === 'breeder') {
            this.fireTimer += delta;
            if (this.fireTimer >= 2500) {
                this.fireTimer = 0;
                this.isDoingAttack = true;
                this.setVelocityX(0);
                this.playEnemyAnim('attack');
                // 17 frames at 15fps = 1133ms
                this.scene.time.delayedCall(1140, () => {
                    if (this.active) {
                        this.isDoingAttack = false;
                        this.setVelocityX(ENEMY.SPEED * this.direction);
                    }
                });
            }
        }

        // Warmachine — periodically attack and fire projectile
        if (this.enemyType === 'warmachine') {
            this.fireTimer += delta;
            if (this.fireTimer >= WARMACHINE_PROJECTILE.FIRE_INTERVAL) {
                this.fireTimer = 0;
                this.isDoingAttack = true;
                this.setVelocityX(0);
                this.playEnemyAnim('attack');
                // Fire projectile after wind-up
                this.scene.time.delayedCall(400, () => {
                    if (this.active) this.fireWarmachineProjectile();
                });
                this.scene.time.delayedCall(800, () => {
                    if (this.active) {
                        this.isDoingAttack = false;
                        this.setVelocityX(ENEMY.SPEED * 1.1 * this.direction);
                    }
                });
            }
        }

        // Birdwing boss attack — aggressive, fires triple-split projectiles
        if (this.enemyType === 'birdwing') {
            this.fireTimer += delta;
            if (this.fireTimer >= 2000) { // attack every 2s (more aggressive)
                this.fireTimer = 0;
                this.isDoingAttack = true;
                this.setVelocityX(0);
                this.playEnemyAnim('attack');
                // Fire triple-split projectile mid-attack
                this.scene.time.delayedCall(400, () => {
                    if (this.active) this.fireBirdwingProjectile();
                });
                // Resume after attack animation
                this.scene.time.delayedCall(800, () => {
                    if (this.active) {
                        this.isDoingAttack = false;
                        this.setVelocityX(ENEMY.SPEED * 1.5 * this.direction);
                    }
                });
            }
        }

        // Mun shooting — stop, play attack anim, then fire
        if (this.enemyType === 'mun') {
            this.fireTimer += delta;
            if (this.fireTimer >= MUN_PROJECTILE.FIRE_INTERVAL) {
                this.fireTimer = 0;
                this.isDoingAttack = true;
                this.setVelocityX(0);
                this.playEnemyAnim('attack');
                this.scene.time.delayedCall(200, () => {
                    if (this.active) this.fireProjectile();
                });
                this.scene.time.delayedCall(600, () => {
                    if (this.active) {
                        this.isDoingAttack = false;
                        this.setVelocityX(ENEMY.SPEED * this.direction);
                    }
                });
            }
        }

        // HP bar position
        this.updateHpBar();

        // Fall off world
        if (this.y > 2000) {
            this.destroy();
        }
    }

    /** Set chase target for birdwing (player position, called from Game.ts each frame) */
    setChaseTarget(x: number, y: number): void {
        this.chaseTarget = { x, y };
    }

    /** Set a turret for this wave enemy to target (called by DefenseSystem) */
    setTurretTarget(target: { x: number; y: number; obj: any } | null): void {
        this.turretTarget = target;
    }

    /** Set player position for wave enemies to chase when no turrets remain */
    private playerTarget: { x: number; y: number } | null = null;
    setPlayerTarget(x: number, y: number): void {
        this.playerTarget = { x, y };
    }

    // ── Wave Enemy AI — Chaotic / Drunken ─────────────────────────
    private updateWaveAI(body: Phaser.Physics.Arcade.Body, delta: number): void {
        const onGround = body.blocked.down;

        // Skip movement during attack anim
        if (this.isDoingAttack) return;

        // ── Randomly switch behavior every 2-5 seconds ──
        this.behaviorTimer -= delta;
        if (this.behaviorTimer <= 0) {
            this.pickNewBehavior();
        }

        // ── Movement based on current behavior ──
        const speed = DEFENSE.WAVE_ENEMY_SPEED;
        let targetX: number | null = null;

        switch (this.waveBehavior) {
            case 'turret':
                if (this.turretTarget && this.turretTarget.obj?.active !== false) {
                    targetX = this.turretTarget.x + this.wanderOffset;
                } else {
                    // No turrets, fall through to player
                    this.waveBehavior = 'player';
                    targetX = this.playerTarget ? this.playerTarget.x : null;
                }
                break;
            case 'player':
                targetX = this.playerTarget ? this.playerTarget.x + this.wanderOffset : null;
                break;
            case 'wander':
                // Wander in a random direction, flip sometimes
                this.trySetDirection(this.wanderDir);
                this.setVelocityX(speed * 0.7 * this.direction);
                break;
            case 'rampage':
                // Sprint toward player at full speed, break everything
                targetX = this.playerTarget ? this.playerTarget.x : null;
                break;
        }

        if (targetX !== null && this.waveBehavior !== 'wander') {
            const dx = targetX - this.x;
            this.trySetDirection(dx > 0 ? 1 : -1);
            const mult = this.waveBehavior === 'rampage' ? 1.4 : 1.0;
            this.setVelocityX(speed * mult * this.direction);
        } else if (this.waveBehavior !== 'wander') {
            this.trySetDirection(1);
            this.setVelocityX(speed);
        }

        // ── Oscillation detection — if flipping too fast, switch to wander ──
        this.waveFlipResetTimer += delta;
        if (this.waveFlipResetTimer > 1000) {
            this.waveFlipCount = 0;
            this.waveFlipResetTimer = 0;
        }
        if (this.direction !== this.lastWaveDir && this.lastWaveDir !== 0) {
            this.waveFlipCount++;
            if (this.waveFlipCount >= 3) {
                this.waveBehavior = 'wander';
                this.behaviorTimer = 2000 + Math.random() * 2000;
                this.wanderDir = Math.random() > 0.5 ? 1 : -1;
                this.waveFlipCount = 0;
                // Immediately apply wander so we don't flicker one more frame
                this.setVelocityX(speed * 0.7 * this.wanderDir);
                this.direction = this.wanderDir;
                this.setFlipX(this.direction < 0);
            }
        }
        this.lastWaveDir = this.direction;

        // ── Multi-jump — reset on ground, jump when blocked or target above ──
        if (onGround) this.waveJumpCount = 0;
        this.jumpTimer += delta;
        const blockedForward = (this.direction > 0 && body.blocked.right)
            || (this.direction < 0 && body.blocked.left);
        const targetAbove = (this.turretTarget && this.turretTarget.obj?.active !== false
            && this.turretTarget.y < this.y - TILE_SIZE * 0.5)
            || (this.playerTarget && this.playerTarget.y < this.y - TILE_SIZE * 0.5);
        const canJump = this.waveJumpCount < this.waveMaxJumps && this.jumpTimer >= DEFENSE.WAVE_JUMP_INTERVAL * 0.3;
        const wantsJump = blockedForward || targetAbove;
        // Ground jump or air jump (double/triple)
        if (canJump && wantsJump && (onGround || this.waveJumpCount > 0)) {
            this.setVelocityY(DEFENSE.WAVE_JUMP_VELOCITY);
            this.waveJumpCount++;
            this.jumpTimer = 0;
        }

        // ── MUN shooting — aim at turret or player ──
        if (this.enemyType === 'mun') {
            this.fireTimer += delta;
            if (this.fireTimer >= MUN_PROJECTILE.FIRE_INTERVAL) {
                this.fireTimer = 0;
                this.isDoingAttack = true;
                this.setVelocityX(0);
                this.playEnemyAnim('attack');
                this.scene.time.delayedCall(200, () => {
                    if (!this.active) return;
                    if (this.turretTarget && this.turretTarget.obj?.active !== false) {
                        this.setFlipX(this.turretTarget.x < this.x);
                        this.fireAtTarget(this.turretTarget.x, this.turretTarget.y);
                    } else if (this.playerTarget) {
                        this.setFlipX(this.playerTarget.x < this.x);
                        this.fireAtTarget(this.playerTarget.x, this.playerTarget.y);
                    } else {
                        this.fireProjectile();
                    }
                });
                this.scene.time.delayedCall(600, () => {
                    if (this.active) this.isDoingAttack = false;
                });
            }
        }

        // ── WARMACHINE shooting — aim at turret or player ──
        if (this.enemyType === 'warmachine') {
            this.fireTimer += delta;
            if (this.fireTimer >= WARMACHINE_PROJECTILE.FIRE_INTERVAL) {
                this.fireTimer = 0;
                this.isDoingAttack = true;
                this.setVelocityX(0);
                this.playEnemyAnim('attack');
                this.scene.time.delayedCall(300, () => {
                    if (!this.active) return;
                    if (this.turretTarget && this.turretTarget.obj?.active !== false) {
                        this.setFlipX(this.turretTarget.x < this.x);
                        this.fireWarmachineProjectile(this.turretTarget.x, this.turretTarget.y);
                    } else if (this.playerTarget) {
                        this.setFlipX(this.playerTarget.x < this.x);
                        this.fireWarmachineProjectile(this.playerTarget.x, this.playerTarget.y);
                    } else {
                        this.fireWarmachineProjectile();
                    }
                });
                this.scene.time.delayedCall(700, () => {
                    if (this.active) this.isDoingAttack = false;
                });
            }
        }

        // ── Block-breaking when stuck ──
        if (blockedForward) {
            this.blockHitTimer += delta;
            if (this.blockHitTimer >= DEFENSE.WAVE_BLOCK_HIT_INTERVAL) {
                this.blockHitTimer = 0;
                this.playEnemyAnim('attack');
            }
        } else {
            this.blockHitTimer = 0;
        }

        // ── Animation ──
        if (onGround && !this.isDoingAttack) {
            if (blockedForward) {
                this.playEnemyAnimIfNot('attack');
            } else if (Math.abs(body.velocity.x) > 10) {
                this.playEnemyAnimIfNot('run');
            } else {
                this.playEnemyAnimIfNot('idle');
            }
        }
    }

    /** Pick a new random behavior and set the timer */
    private pickNewBehavior(): void {
        const hasTurret = this.turretTarget && this.turretTarget.obj?.active !== false;
        const roll = Math.random();

        if (hasTurret) {
            // 40% turret, 25% player, 20% wander, 15% rampage
            if (roll < 0.4) this.waveBehavior = 'turret';
            else if (roll < 0.65) this.waveBehavior = 'player';
            else if (roll < 0.85) this.waveBehavior = 'wander';
            else this.waveBehavior = 'rampage';
        } else {
            // No turrets: 50% player, 25% wander, 25% rampage
            if (roll < 0.5) this.waveBehavior = 'player';
            else if (roll < 0.75) this.waveBehavior = 'wander';
            else this.waveBehavior = 'rampage';
        }

        // Random duration 2-5s
        this.behaviorTimer = 2000 + Math.random() * 3000;
        // Random offset so enemies spread out (-3 to +3 tiles)
        this.wanderOffset = (Math.random() - 0.5) * TILE_SIZE * 6;
        // Random wander direction
        this.wanderDir = Math.random() > 0.5 ? 1 : -1;
    }

    /** Whether this wave enemy is blocked by a wall on its movement side */
    get isBlockedForward(): boolean {
        const body = this.body as Phaser.Physics.Arcade.Body;
        if (!body) return false;
        return this.direction > 0 ? body.blocked.right : body.blocked.left;
    }

    /** Fire a projectile aimed at a specific world position (for turret targeting) */
    private fireAtTarget(tx: number, ty: number): void {
        if (!this.scene) return;
        const startX = this.x;
        const startY = this.y - TILE_SIZE * 0.7;
        const angle = Phaser.Math.Angle.Between(startX, startY, tx, ty);

        const bullet = this.scene.add.rectangle(
            startX, startY,
            MUN_PROJECTILE.SIZE, MUN_PROJECTILE.SIZE,
            MUN_PROJECTILE.COLOR, 1
        );
        this.scene.physics.add.existing(bullet);
        const bBody = bullet.body as Phaser.Physics.Arcade.Body;
        bBody.setVelocity(
            Math.cos(angle) * MUN_PROJECTILE.SPEED,
            Math.sin(angle) * MUN_PROJECTILE.SPEED
        );
        bBody.setAllowGravity(false);

        // Glow trail
        const glow = this.scene.add.rectangle(
            bullet.x, bullet.y,
            MUN_PROJECTILE.SIZE * 2, MUN_PROJECTILE.SIZE * 2,
            MUN_PROJECTILE.GLOW_COLOR, 0.3
        );
        glow.setDepth(bullet.depth - 1);

        const projectiles = (this.scene as any)._munProjectiles as Phaser.GameObjects.Rectangle[] | undefined;
        if (projectiles) {
            projectiles.push(bullet);
        } else {
            (this.scene as any)._munProjectiles = [bullet];
        }

        // Longer range for aimed shots
        const maxLife = (MUN_PROJECTILE.RANGE * 2 / MUN_PROJECTILE.SPEED) * 1000;
        this.scene.time.delayedCall(maxLife, () => {
            const arr = (bullet.scene as any)?._munProjectiles as Phaser.GameObjects.Rectangle[] | undefined;
            if (arr) {
                const idx = arr.indexOf(bullet);
                if (idx >= 0) arr.splice(idx, 1);
            }
            glow.destroy();
            bullet.destroy();
        });

        this.scene.events.on('update', function followGlow() {
            if (!bullet.active) {
                bullet.scene?.events.off('update', followGlow);
                if (glow.active) glow.destroy();
                return;
            }
            glow.setPosition(bullet.x, bullet.y);
        });
    }

    private fireProjectile(): void {
        if (!this.scene) return;
        const dir = this.flipX ? -1 : 1;
        const bullet = this.scene.add.rectangle(
            this.x + dir * 20,
            this.y - TILE_SIZE * 0.7,
            MUN_PROJECTILE.SIZE,
            MUN_PROJECTILE.SIZE,
            MUN_PROJECTILE.COLOR,
            1
        );
        this.scene.physics.add.existing(bullet);
        const bBody = bullet.body as Phaser.Physics.Arcade.Body;
        bBody.setVelocityX(MUN_PROJECTILE.SPEED * dir);
        bBody.setAllowGravity(false);

        // Glow trail
        const glow = this.scene.add.rectangle(
            bullet.x, bullet.y,
            MUN_PROJECTILE.SIZE * 2, MUN_PROJECTILE.SIZE * 2,
            MUN_PROJECTILE.GLOW_COLOR, 0.3
        );
        glow.setDepth(bullet.depth - 1);

        // Store on scene for collision detection
        const projectiles = (this.scene as any)._munProjectiles as Phaser.GameObjects.Rectangle[] | undefined;
        if (projectiles) {
            projectiles.push(bullet);
        } else {
            (this.scene as any)._munProjectiles = [bullet];
        }

        // Auto-destroy after range
        const maxLife = (MUN_PROJECTILE.RANGE / MUN_PROJECTILE.SPEED) * 1000;
        this.scene.time.delayedCall(maxLife, () => {
            const arr = (bullet.scene as any)?._munProjectiles as Phaser.GameObjects.Rectangle[] | undefined;
            if (arr) {
                const idx = arr.indexOf(bullet);
                if (idx >= 0) arr.splice(idx, 1);
            }
            glow.destroy();
            bullet.destroy();
        });

        // Update glow position each frame
        this.scene.events.on('update', function followGlow() {
            if (!bullet.active) {
                bullet.scene?.events.off('update', followGlow);
                if (glow.active) glow.destroy();
                return;
            }
            glow.setPosition(bullet.x, bullet.y);
        });

    }

    /** Birdwing fires a triple-split projectile — 3 shots at different angles toward the player */
    private fireBirdwingProjectile(): void {
        if (!this.scene) return;
        const startX = this.x + (this.flipX ? -30 : 30);
        const startY = this.y - TILE_SIZE * 1.2;
        const cfg = BIRDWING_PROJECTILE;

        // Aim at player if we have a chase target, else fire forward
        let baseAngle: number;
        if (this.chaseTarget) {
            baseAngle = Phaser.Math.Angle.Between(startX, startY, this.chaseTarget.x, this.chaseTarget.y);
        } else {
            baseAngle = this.flipX ? Math.PI : 0;
        }

        // Fire 3 projectiles: center, +15°, -15°
        const spreadAngles = [0, -0.26, 0.26]; // ~15 degrees spread
        for (const offset of spreadAngles) {
            const angle = baseAngle + offset;
            const bullet = this.scene.add.rectangle(startX, startY, cfg.SIZE, cfg.SIZE, cfg.COLOR, 1);
            bullet.setDepth(90);
            this.scene.physics.add.existing(bullet);
            const bBody = bullet.body as Phaser.Physics.Arcade.Body;
            bBody.setVelocity(
                Math.cos(angle) * cfg.SPEED,
                Math.sin(angle) * cfg.SPEED
            );
            bBody.setAllowGravity(false);

            const glow = this.scene.add.rectangle(bullet.x, bullet.y, cfg.SIZE * 2.5, cfg.SIZE * 2.5, cfg.GLOW_COLOR, 0.4);
            glow.setDepth(bullet.depth - 1);

            const projectiles = (this.scene as any)._munProjectiles as Phaser.GameObjects.Rectangle[] | undefined;
            if (projectiles) projectiles.push(bullet);
            else (this.scene as any)._munProjectiles = [bullet];

            (bullet as any)._damage = cfg.DAMAGE;

            const maxLife = (cfg.RANGE / cfg.SPEED) * 1000;
            this.scene.time.delayedCall(maxLife, () => {
                const arr = (bullet.scene as any)?._munProjectiles as Phaser.GameObjects.Rectangle[] | undefined;
                if (arr) { const idx = arr.indexOf(bullet); if (idx >= 0) arr.splice(idx, 1); }
                glow.destroy();
                bullet.destroy();
            });

            this.scene.events.on('update', function followGlow() {
                if (!bullet.active) { bullet.scene?.events.off('update', followGlow); if (glow.active) glow.destroy(); return; }
                glow.setPosition(bullet.x, bullet.y);
            });
        }
    }

    /** Warmachine fires a medium projectile — aimed at target if provided, else toward player/facing dir */
    private fireWarmachineProjectile(targetX?: number, targetY?: number): void {
        if (!this.scene) return;
        const startX = this.x + (this.flipX ? -25 : 25);
        const startY = this.y - TILE_SIZE * 0.7;
        const cfg = WARMACHINE_PROJECTILE;

        // Determine aim angle
        let vx: number, vy: number;
        if (targetX !== undefined && targetY !== undefined) {
            const angle = Phaser.Math.Angle.Between(startX, startY, targetX, targetY);
            vx = Math.cos(angle) * cfg.SPEED;
            vy = Math.sin(angle) * cfg.SPEED;
        } else if (this.chaseTarget) {
            // Patrol mode — aim at player
            const angle = Phaser.Math.Angle.Between(startX, startY, this.chaseTarget.x, this.chaseTarget.y);
            vx = Math.cos(angle) * cfg.SPEED;
            vy = Math.sin(angle) * cfg.SPEED;
        } else {
            const dir = this.flipX ? -1 : 1;
            vx = cfg.SPEED * dir;
            vy = 0;
        }

        const bullet = this.scene.add.rectangle(startX, startY, cfg.SIZE, cfg.SIZE, cfg.COLOR, 1);
        bullet.setDepth(90);
        this.scene.physics.add.existing(bullet);
        const bBody = bullet.body as Phaser.Physics.Arcade.Body;
        bBody.setVelocity(vx, vy);
        bBody.setAllowGravity(false);

        // Glow
        const glow = this.scene.add.rectangle(bullet.x, bullet.y, cfg.SIZE * 2, cfg.SIZE * 2, cfg.GLOW_COLOR, 0.35);
        glow.setDepth(bullet.depth - 1);

        // Store for collision
        const projectiles = (this.scene as any)._munProjectiles as Phaser.GameObjects.Rectangle[] | undefined;
        if (projectiles) projectiles.push(bullet);
        else (this.scene as any)._munProjectiles = [bullet];

        // Tag with damage
        (bullet as any)._damage = cfg.DAMAGE;

        const maxLife = (cfg.RANGE / cfg.SPEED) * 1000;
        this.scene.time.delayedCall(maxLife, () => {
            const arr = (bullet.scene as any)?._munProjectiles as Phaser.GameObjects.Rectangle[] | undefined;
            if (arr) { const idx = arr.indexOf(bullet); if (idx >= 0) arr.splice(idx, 1); }
            glow.destroy();
            bullet.destroy();
        });

        this.scene.events.on('update', function followGlow() {
            if (!bullet.active) { bullet.scene?.events.off('update', followGlow); if (glow.active) glow.destroy(); return; }
            glow.setPosition(bullet.x, bullet.y);
        });
    }

    private updateHpBar(): void {
        if (!this.hpBar || !this.active) return;
        this.hpBar.clear();
        const barW = 40 * (ENEMY_SCALE[this.enemyType] ?? 1);
        const barH = 4;
        const x = this.x - barW / 2;
        const displaySize = ENEMY.DISPLAY_SIZE * (ENEMY_SCALE[this.enemyType] ?? 1);
        const y = this.y - displaySize * 0.7;

        // Background
        this.hpBar.fillStyle(0x333333, 0.8);
        this.hpBar.fillRect(x, y, barW, barH);
        // Fill
        const ratio = Math.max(0, this.hp / this.maxHp);
        const color = ratio > 0.5 ? 0xff4444 : 0xff0000;
        this.hpBar.fillStyle(color, 1);
        this.hpBar.fillRect(x, y, barW * ratio, barH);
    }

    destroy(fromScene?: boolean): void {
        this.hpBar?.destroy();
        super.destroy(fromScene);
    }

    /** Try to change direction — debounced to prevent rapid flipping */
    private trySetDirection(newDir: number): void {
        if (newDir === this.direction) return;
        if (this.dirLockTimer > 0) return; // locked, ignore
        this.direction = newDir;
        this.setFlipX(this.direction < 0);
        this.dirLockTimer = this.DIR_LOCK_MS;
    }

    /** Public: trigger attack anim (called by DefenseSystem for turret hits) */
    playAttackAnim(): void {
        this.playEnemyAnimIfNot('attack');
    }

    private playEnemyAnim(state: 'idle' | 'walk' | 'run' | 'attack'): void {
        const key = Enemy.getAnimKey(this.enemyType, state);
        if (key && this.scene) {
            this.play(key);
        }
    }

    private playEnemyAnimIfNot(state: 'idle' | 'walk' | 'run' | 'attack'): void {
        const key = Enemy.getAnimKey(this.enemyType, state);
        if (key && this.anims.currentAnim?.key !== key && this.scene) {
            this.play(key);
        }
    }

    private static getIdleKey(type: EnemyType): string {
        switch (type) {
            case 'breeder': return BREEDER_SPRITES.IDLE;
            case 'birdwing': return BIRDWING_SPRITES.IDLE;
            case 'mun': return MUN_SPRITES.IDLE;
            case 'warmachine': return WARMACHINE_SPRITES.IDLE;
        }
    }

    private static getAnimKey(type: EnemyType, state: string): string | null {
        const prefix = type;
        return `${prefix}-${state}-anim`;
    }
}
