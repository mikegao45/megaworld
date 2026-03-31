// ── NUNA — Companion Dog ─────────────────────────────────────────────
// Follows MIG by replaying the player's breadcrumb trail.
// Auto-attacks nearby enemies. Gets enraged when player is hurt.
import Phaser from 'phaser';
import {
    TILE_SIZE,
    NUNA_SPRITES,
    NUNA,
    SPRITE_TOTAL_FRAMES,
} from '../core/Constants';
import { EventBus, EVENTS } from '../core/EventBus';
import type { Enemy } from './Enemy';

/** Config for spawning a companion dog (Nuna or Drako) */
export interface CompanionConfig {
    name: string;           // 'nuna' or 'drako'
    animPrefix: string;     // animation key prefix: 'nuna' or 'drako'
    idleTexture: string;    // spritesheet key for idle
    attackEvent: string;    // EventBus event name for attack hits
    stats: {
        FOLLOW_DIST: number;
        ATTACK_RANGE: number;
        ATTACK_COOLDOWN: number;
        RAGE_COOLDOWN: number;
        SPEED: number;
        DISPLAY_SIZE: number;
        MAX_HP: number;
        RAGE_DURATION: number;
    };
    tint?: number;          // optional permanent tint (e.g. DRAKO blue)
}

const NUNA_MAX_JUMPS = 2;

// Breadcrumb: a recorded player position + whether player was on ground
interface Crumb {
    x: number;
    y: number;
    grounded: boolean;
}

const CRUMB_INTERVAL = 150;   // ms between recording breadcrumbs
const CRUMB_MAX = 80;         // max breadcrumbs to store (~12s of trail)
const CRUMB_REACH = TILE_SIZE * 1.5; // how close Nuna must get to consume a crumb

export class Nuna extends Phaser.Physics.Arcade.Sprite {
    private target: Phaser.Physics.Arcade.Sprite; // the player
    private attackCooldown = 0;
    private isAttacking = false;
    private attackHitEmitted = false;
    private jumpCount = 0;
    private wasOnGround = false;
    private jumpCooldown = 0;
    // Rage mode
    private isEnraged = false;
    private rageTimer = 0;
    // HP system
    public hp: number;
    public maxHp: number;
    private hpBar: Phaser.GameObjects.Graphics;
    // Attack disengagement
    private attackTarget: Enemy | null = null;
    private attacksOnTarget = 0;
    private disengageTimer = 0;
    // Oscillation detection — if Nuna flips direction too often, give up on target
    private flipHistory: number[] = [];
    private lastChaseDir = 0;
    private unreachableEnemies = new Map<Enemy, number>();
    // Decision lock — once Nuna picks chase or return, commit for this duration
    private decision: 'chase' | 'return' | 'idle' = 'idle';
    private decisionTimer = 0;
    private decisionTarget: Enemy | null = null;
    // Breadcrumb trail — records player's path for Nuna to follow
    private breadcrumbs: Crumb[] = [];
    private crumbTimer = 0;
    // Direction lock — prevents rapid back-and-forth flipping
    private dirLockTimer = 0;
    private lockedDir = 0;
    // Config — allows reuse for DRAKO
    private cfg: CompanionConfig;

    constructor(scene: Phaser.Scene, x: number, y: number, player: Phaser.Physics.Arcade.Sprite, config?: CompanionConfig) {
        const cfg: CompanionConfig = config ?? {
            name: 'nuna',
            animPrefix: 'nuna',
            idleTexture: NUNA_SPRITES.IDLE,
            attackEvent: 'nuna:attack',
            stats: NUNA,
        };
        super(scene, x, y, cfg.idleTexture, 0);
        this.cfg = cfg;
        this.target = player;
        this.hp = cfg.stats.MAX_HP;
        this.maxHp = cfg.stats.MAX_HP;

        scene.add.existing(this);
        scene.physics.add.existing(this);

        this.setDisplaySize(cfg.stats.DISPLAY_SIZE, cfg.stats.DISPLAY_SIZE);
        this.setOrigin(0.5, 0.84);

        const scale = cfg.stats.DISPLAY_SIZE / this.width;
        const bodyW = TILE_SIZE * 0.3;
        const bodyH = TILE_SIZE * 0.4;
        this.body!.setSize(bodyW / scale, bodyH / scale);
        this.body!.setOffset(
            (this.width - bodyW / scale) / 2,
            this.width * 0.84 - bodyH / scale
        );

        const body = this.body as Phaser.Physics.Arcade.Body;
        body.setGravityY(0);
        body.setCollideWorldBounds(false);

        this.play(`${cfg.animPrefix}-idle-anim`);

        // Apply permanent tint (e.g. DRAKO's blue recolor)
        if (cfg.tint) this.setTint(cfg.tint);

        // HP bar
        this.hpBar = scene.add.graphics();
        this.hpBar.setDepth(91);

        this.on(`animationcomplete-${cfg.animPrefix}-attack-anim`, () => {
            this.isAttacking = false;
            this.attackHitEmitted = false;
        });

        EventBus.on(EVENTS.PLAYER_DAMAGED, this.onPlayerDamaged, this);
    }

    private onPlayerDamaged = (): void => {
        this.isEnraged = true;
        this.rageTimer = this.cfg.stats.RAGE_DURATION;
        this.setTint(0xff4444);
        if (this.scene) {
            this.scene.time.delayedCall(300, () => {
                if (this.active) {
                    if (this.cfg.tint) this.setTint(this.cfg.tint);
                    else this.clearTint();
                }
            });
        }
    };

    takeDamage(amount: number): boolean {
        this.hp -= amount;
        this.setTint(0xff0000);
        if (this.scene) {
            this.scene.time.delayedCall(120, () => {
                if (this.active) {
                    if (this.cfg.tint) this.setTint(this.cfg.tint);
                    else this.clearTint();
                }
            });
        }
        this.updateHpBar();
        return this.hp <= 0;
    }

    update(_time: number, delta: number, enemies: Enemy[]): void {
        const body = this.body as Phaser.Physics.Arcade.Body;
        if (!body || !this.target?.active) return;

        const onGround = body.blocked.down;
        if (onGround && !this.wasOnGround) {
            this.jumpCount = 0;
        }
        this.wasOnGround = onGround;

        this.attackCooldown -= delta;
        if (this.jumpCooldown > 0) this.jumpCooldown -= delta;
        if (this.dirLockTimer > 0) this.dirLockTimer -= delta;

        // Rage timer
        if (this.isEnraged) {
            this.rageTimer -= delta;
            if (this.rageTimer <= 0) this.isEnraged = false;
        }

        // ── Record player breadcrumbs ──
        this.crumbTimer += delta;
        if (this.crumbTimer >= CRUMB_INTERVAL) {
            this.crumbTimer = 0;
            const pBody = this.target.body as Phaser.Physics.Arcade.Body;
            const grounded = pBody?.blocked.down ?? false;
            this.breadcrumbs.push({ x: this.target.x, y: this.target.y, grounded });
            if (this.breadcrumbs.length > CRUMB_MAX) {
                this.breadcrumbs.shift();
            }
        }

        // Disengage timer
        if (this.disengageTimer > 0) this.disengageTimer -= delta;

        // Clean up dead attack target
        if (this.attackTarget && !this.attackTarget.active) {
            this.attackTarget = null;
            this.attacksOnTarget = 0;
        }

        // Clean up dead or expired unreachable enemies (retry after 5s)
        const now = Date.now();
        for (const [e, t] of [...this.unreachableEnemies]) {
            if (!e.active || now - t > 5000) this.unreachableEnemies.delete(e);
        }

        // Find nearest enemy — skip unreachable ones
        const CHASE_RANGE = TILE_SIZE * 6;
        let nearestEnemy: Enemy | null = null;
        let nearestEnemyDist = CHASE_RANGE;
        if (this.disengageTimer <= 0) {
            const detectRange = this.isEnraged ? CHASE_RANGE * 1.3 : CHASE_RANGE;
            for (const enemy of enemies) {
                if (!enemy.active) continue;
                if (this.unreachableEnemies.has(enemy)) continue; // gave up on this one
                // Skip enemies that are directly above with no horizontal path
                const dy = enemy.y - this.y;
                const dx = Math.abs(enemy.x - this.x);
                if (dy < -TILE_SIZE * 2 && dx < TILE_SIZE * 1.5) continue; // directly above, skip
                const d = Phaser.Math.Distance.Between(this.x, this.y, enemy.x, enemy.y);
                if (d < detectRange && d < nearestEnemyDist) {
                    nearestEnemyDist = d;
                    nearestEnemy = enemy;
                }
            }
        }

        // Attack if in melee range — must be close horizontally AND on same level
        const cooldown = this.isEnraged ? this.cfg.stats.RAGE_COOLDOWN : this.cfg.stats.ATTACK_COOLDOWN;
        if (nearestEnemy && this.attackCooldown <= 0 && !this.isAttacking) {
            const adx = Math.abs(nearestEnemy.x - this.x);
            const ady = Math.abs(nearestEnemy.y - this.y);
            const meleeRange = TILE_SIZE * 1.5; // ~1.5 tiles, close melee
            if (adx <= meleeRange && ady <= TILE_SIZE * 1.2) {
                if (nearestEnemy === this.attackTarget) {
                    this.attacksOnTarget++;
                } else {
                    this.attackTarget = nearestEnemy;
                    this.attacksOnTarget = 1;
                }
                if (this.attacksOnTarget > 3) {
                    this.disengageTimer = 3000;
                    this.attackTarget = null;
                    this.attacksOnTarget = 0;
                } else {
                    this.isAttacking = true;
                    this.attackHitEmitted = false;
                    this.attackCooldown = cooldown;
                    this.setFlipX(nearestEnemy.x < this.x);
                    this.setVelocityX(0);
                    this.play(`${this.cfg.animPrefix}-attack-anim`);
                    if (this.isEnraged) {
                        this.setTint(0xff6666);
                        this.scene?.time.delayedCall(150, () => {
                            if (this.active) {
                                if (this.cfg.tint) this.setTint(this.cfg.tint);
                                else this.clearTint();
                            }
                        });
                    }
                    this.updateHpBar();
                    return;
                }
            }
        }

        // During attack animation
        if (this.isAttacking) {
            if (!this.attackHitEmitted && this.anims.currentFrame) {
                const frameIndex = this.anims.currentFrame.index;
                const hitFrame = Math.floor(SPRITE_TOTAL_FRAMES * 0.3);
                if (frameIndex >= hitFrame) {
                    this.attackHitEmitted = true;
                    const dir = this.flipX ? -1 : 1;
                    EventBus.emit(EVENTS.SPECTACLE_ACTION);
                    EventBus.emit(this.cfg.attackEvent, {
                        x: this.x + dir * TILE_SIZE * 0.5,
                        y: this.y - this.cfg.stats.DISPLAY_SIZE * 0.3,
                        range: TILE_SIZE * 1.2,
                    });
                }
            }
            this.updateHpBar();
            return;
        }

        // ── MOVEMENT — decision lock prevents flickering ─────────────
        const speed = this.isEnraged ? this.cfg.stats.SPEED * 1.4 : this.cfg.stats.SPEED;
        const distToPlayer = Phaser.Math.Distance.Between(this.x, this.y, this.target.x, this.target.y);

        // Tick down decision timer
        this.decisionTimer -= delta;

        // Clean up dead decision target
        if (this.decisionTarget && !this.decisionTarget.active) {
            this.decisionTarget = null;
            this.decisionTimer = 0;
        }

        // Make a new decision when timer expires
        if (this.decisionTimer <= 0) {
            const maxChaseFromPlayer = TILE_SIZE * 8;
            if (nearestEnemy && !this.unreachableEnemies.has(nearestEnemy)
                && distToPlayer < maxChaseFromPlayer
                && nearestEnemyDist <= CHASE_RANGE) {
                // Check reachability
                const dx = nearestEnemy.x - this.x;
                if (Math.abs(dx) < TILE_SIZE * 0.5 && Math.abs(nearestEnemy.y - this.y) > TILE_SIZE) {
                    // Directly above/below — unreachable
                    this.unreachableEnemies.set(nearestEnemy, Date.now());
                    this.decision = 'return';
                    this.decisionTarget = null;
                    this.decisionTimer = 2000;
                } else {
                    this.decision = 'chase';
                    this.decisionTarget = nearestEnemy;
                    this.decisionTimer = 2500 + Math.random() * 1000; // commit 2.5-3.5s
                }
            } else {
                this.decision = 'return';
                this.decisionTarget = null;
                this.decisionTimer = 1500 + Math.random() * 1000;
            }
        }

        // ── Execute decision ──
        if (this.decision === 'chase' && this.decisionTarget?.active) {
            const dx = this.decisionTarget.x - this.x;
            this.setDir(dx > 0 ? 1 : -1);
            this.setVelocityX(this.lockedDir > 0 ? speed * 1.2 : -speed * 1.2);

            // Jump if blocked
            const hitWall = (body.blocked.right && dx > 0) || (body.blocked.left && dx < 0);
            if (onGround && hitWall && !body.blocked.up && this.jumpCooldown <= 0) {
                this.setVelocityY(-480);
                this.jumpCount++;
                this.jumpCooldown = 350;
            }

            this.playIfNot(Math.abs(body.velocity.x) > 100 ? `${this.cfg.animPrefix}-run-anim` : `${this.cfg.animPrefix}-walk-anim`);
            this.updateHpBar();
            return;
        }

        if (distToPlayer <= this.cfg.stats.FOLLOW_DIST) {
            // Close to player — idle, clear trail since we caught up
            this.setVelocityX(0);
            this.playIfNot(`${this.cfg.animPrefix}-idle-anim`);
            this.setDir(this.target.flipX ? -1 : 1);
            this.breadcrumbs = [];
        } else if (this.breadcrumbs.length > 0) {
            // Follow the oldest breadcrumb (FIFO — walk the player's actual path)
            const crumb = this.breadcrumbs[0];
            const cdx = crumb.x - this.x;
            const cdy = crumb.y - this.y;
            const cdist = Math.sqrt(cdx * cdx + cdy * cdy);

            // Reached this crumb? Consume it and move to next
            if (cdist < CRUMB_REACH) {
                this.breadcrumbs.shift();
            }

            // Run toward current crumb
            if (this.breadcrumbs.length > 0) {
                const target = this.breadcrumbs[0];
                const tdx = target.x - this.x;
                const tdy = target.y - this.y;

                // Horizontal movement — use proportional speed when very close to prevent oscillation
                const horizDist = Math.abs(tdx);
                const moveSpeed = horizDist < TILE_SIZE * 0.5 ? speed * (horizDist / (TILE_SIZE * 0.5)) : speed;
                this.setDir(tdx > 0 ? 1 : -1);
                this.setVelocityX(this.lockedDir > 0 ? moveSpeed : -moveSpeed);

                // Jump decision: only when crumb is above us and we're on the ground
                const crumbAbove = tdy < -TILE_SIZE * 0.4;
                const hitWall = (body.blocked.right && tdx > 0) || (body.blocked.left && tdx < 0);
                const ceilingAbove = body.blocked.up;
                const canJump = !ceilingAbove && this.jumpCount < NUNA_MAX_JUMPS && this.jumpCooldown <= 0;

                if (canJump) {
                    if (onGround && (crumbAbove || hitWall)) {
                        // Jump — the player jumped here, so we should too
                        const power = crumbAbove && Math.abs(tdy) > TILE_SIZE * 2 ? -540 : -480;
                        this.setVelocityY(power);
                        this.jumpCount++;
                        this.jumpCooldown = 350;
                    } else if (!onGround && crumbAbove && this.jumpCount === 1
                        && body.velocity.y > -50) {
                        // Double jump near apex to reach higher crumbs
                        this.setVelocityY(-480);
                        this.jumpCount++;
                        this.jumpCooldown = 350;
                    }
                }
            }

            // Animation
            if (Math.abs(body.velocity.x) > 200) {
                this.playIfNot(`${this.cfg.animPrefix}-run-anim`);
            } else {
                this.playIfNot(`${this.cfg.animPrefix}-walk-anim`);
            }
        } else {
            // No breadcrumbs but too far — run directly toward player
            const dx = this.target.x - this.x;
            this.setDir(dx > 0 ? 1 : -1);
            this.setVelocityX(this.lockedDir > 0 ? speed : -speed);

            const hitWall = (body.blocked.right && dx > 0) || (body.blocked.left && dx < 0);
            if (onGround && hitWall && !body.blocked.up && this.jumpCooldown <= 0) {
                this.setVelocityY(-480);
                this.jumpCount++;
                this.jumpCooldown = 400;
            }

            if (Math.abs(body.velocity.x) > 200) {
                this.playIfNot(`${this.cfg.animPrefix}-run-anim`);
            } else {
                this.playIfNot(`${this.cfg.animPrefix}-walk-anim`);
            }
        }

        // Safety: if fallen off the world, reset to top at player's X
        if (this.y > 2000) {
            this.setPosition(this.target.x, 0);
            this.setVelocity(0, 0);
            this.jumpCount = 0;
        }

        this.updateHpBar();
    }

    private updateHpBar(): void {
        if (!this.hpBar || !this.active) return;
        this.hpBar.clear();
        const barW = 30;
        const barH = 3;
        const x = this.x - barW / 2;
        const y = this.y - this.cfg.stats.DISPLAY_SIZE * 0.7;

        this.hpBar.fillStyle(0x333333, 0.8);
        this.hpBar.fillRect(x, y, barW, barH);
        const ratio = Math.max(0, this.hp / this.maxHp);
        const color = this.isEnraged ? 0xff4444 : (ratio > 0.5 ? 0x00ff66 : (ratio > 0.25 ? 0xffaa00 : 0xff0000));
        this.hpBar.fillStyle(color, 1);
        this.hpBar.fillRect(x, y, barW * ratio, barH);

        if (this.isEnraged) {
            this.hpBar.lineStyle(1, 0xff0000, 0.8);
            this.hpBar.strokeRect(x - 1, y - 1, barW + 2, barH + 2);
        }
    }

    /** Set movement direction with debounce to prevent oscillation */
    private setDir(dir: number): void {
        if (this.dirLockTimer > 0 && ((dir > 0) !== (this.lockedDir > 0))) return;
        this.lockedDir = dir;
        this.dirLockTimer = 400; // commit to direction for 400ms
        this.setFlipX(dir < 0);
    }

    private playIfNot(key: string): void {
        if (this.anims.currentAnim?.key !== key) {
            this.play(key);
        }
    }

    destroy(fromScene?: boolean): void {
        this.hpBar?.destroy();
        EventBus.off(EVENTS.PLAYER_DAMAGED, this.onPlayerDamaged, this);
        this.off(`animationcomplete-${this.cfg.animPrefix}-attack-anim`);
        super.destroy(fromScene);
    }

    shutdown(): void {
        this.hpBar?.destroy();
        EventBus.off(EVENTS.PLAYER_DAMAGED, this.onPlayerDamaged, this);
        this.off(`animationcomplete-${this.cfg.animPrefix}-attack-anim`);
    }
}
