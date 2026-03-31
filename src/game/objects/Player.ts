// ── Player Entity — MIG character ────────────────────────────────────
import Phaser from 'phaser';
import {
    PLAYER_SPEED, PLAYER_JUMP, TILE_SIZE, MIG_SPRITES, PLAYER_DISPLAY_SIZE,
    ATTACK_RANGE, SPRITE_TOTAL_FRAMES, KNOCKBACK_VX, KNOCKBACK_VY, INVULN_MS,
} from '../core/Constants';
import { EventBus, EVENTS } from '../core/EventBus';

const MAX_JUMPS = 2;

// Dash config
const DASH_SPEED_MULT = 2.2;      // speed multiplier during dash
const DASH_DURATION = 200;         // ms
const DASH_COOLDOWN = 600;         // ms before next dash
// Afterimage trail
const TRAIL_INTERVAL_BASE = 30;    // ms between ghost spawns (normal)
const TRAIL_INTERVAL_INTENSE = 10; // ms between spawns (3x = every 10ms)
const TRAIL_INTERVAL_SUPER = 5;    // ms between spawns (6x = every 5ms)
const TRAIL_FADE_MS = 300;         // how long each ghost lasts
const TRAIL_FADE_MS_SUPER = 450;   // longer fade for super trail
const TRAIL_TINT = 0x00e5ff;       // cyan tint
const TRAIL_TINT_SUPER = 0xff00ff; // magenta for double-jump trail

export class Player extends Phaser.Physics.Arcade.Sprite {
    private cursors!: Phaser.Types.Input.Keyboard.CursorKeys;
    private wasd!: { W: Phaser.Input.Keyboard.Key; A: Phaser.Input.Keyboard.Key; S: Phaser.Input.Keyboard.Key; D: Phaser.Input.Keyboard.Key };
    private attackKey!: Phaser.Input.Keyboard.Key;
    private dashKey!: Phaser.Input.Keyboard.Key;
    public isAttacking = false;
    public isInvulnerable = false;
    private jumpCount = 0;
    private jumpJustPressed = false;
    private wasOnGround = false;
    private attackHitEmitted = false;
    private invulnTimer?: Phaser.Time.TimerEvent;
    private flashTween?: Phaser.Tweens.Tween;
    // Dash state
    private isDashing = false;
    private dashTimer = 0;
    private dashCooldownTimer = 0;
    // Trail state
    private trailTimer = 0;

    constructor(scene: Phaser.Scene, col: number, row: number) {
        const x = col * TILE_SIZE + TILE_SIZE / 2;
        const y = (row + 1) * TILE_SIZE;
        super(scene, x, y, MIG_SPRITES.IDLE, 0);

        scene.add.existing(this);
        scene.physics.add.existing(this);

        this.setDisplaySize(PLAYER_DISPLAY_SIZE, PLAYER_DISPLAY_SIZE);
        this.setOrigin(0.5, 0.84);

        const scale = PLAYER_DISPLAY_SIZE / this.width;
        const bodyW = TILE_SIZE * 0.4;  // narrower to avoid corner-clipping on tile edges
        const bodyH = TILE_SIZE * 0.65;
        this.body!.setSize(bodyW / scale, bodyH / scale);
        this.body!.setOffset(
            (this.width - bodyW / scale) / 2,
            this.width * 0.84 - bodyH / scale
        );

        const body = this.body as Phaser.Physics.Arcade.Body;
        body.setGravityY(0);

        if (scene.input.keyboard) {
            this.cursors = scene.input.keyboard.createCursorKeys();
            this.wasd = {
                W: scene.input.keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.W),
                A: scene.input.keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.A),
                S: scene.input.keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.S),
                D: scene.input.keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.D),
            };
            this.attackKey = scene.input.keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.X);
            this.dashKey = scene.input.keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.SHIFT);
        }

        this.play('mig-idle-anim');

        this.on('animationcomplete-mig-attack-anim', () => {
            this.isAttacking = false;
            this.attackHitEmitted = false;
        });
    }

    /** Called by Game scene when player takes damage */
    takeHit(enemyX: number): void {
        if (this.isInvulnerable || this.isAttacking) return;

        this.isInvulnerable = true;

        // Knockback — launch away from enemy
        const dir = this.x < enemyX ? -1 : 1;
        this.setVelocityX(KNOCKBACK_VX * dir);
        this.setVelocityY(KNOCKBACK_VY);

        // Red flash tint
        this.setTint(0xff0000);

        // Flashing invulnerability effect
        this.flashTween = this.scene.tweens.add({
            targets: this,
            alpha: { from: 0.3, to: 1 },
            duration: 100,
            repeat: Math.floor(INVULN_MS / 200),
            yoyo: true,
            onComplete: () => {
                this.setAlpha(1);
                this.clearTint();
            },
        });

        // Clear red tint after 200ms (keep flashing alpha though)
        this.scene.time.delayedCall(200, () => {
            if (this.active) this.clearTint();
        });

        // End invulnerability
        this.invulnTimer = this.scene.time.delayedCall(INVULN_MS, () => {
            this.isInvulnerable = false;
            this.setAlpha(1);
            this.clearTint();
            if (this.flashTween) {
                this.flashTween.stop();
                this.flashTween = undefined;
            }
        });

        EventBus.emit(EVENTS.PLAYER_DAMAGED);
    }

    update(_time: number, delta: number): void {
        const body = this.body as Phaser.Physics.Arcade.Body;
        if (!body) return;

        const onGround = body.blocked.down;

        if (onGround && !this.wasOnGround) {
            this.jumpCount = 0;
        }
        this.wasOnGround = onGround;

        // Dash cooldown tick
        if (this.dashCooldownTimer > 0) {
            this.dashCooldownTimer -= delta;
        }

        // Dash duration tick
        if (this.isDashing) {
            this.dashTimer -= delta;
            if (this.dashTimer <= 0) {
                this.isDashing = false;
            }
        }

        const left = this.cursors?.left.isDown || this.wasd?.A.isDown;
        const right = this.cursors?.right.isDown || this.wasd?.D.isDown;
        const jumpDown = this.cursors?.up.isDown || this.cursors?.space?.isDown || this.wasd?.W.isDown;
        const attack = this.attackKey?.isDown;
        const dashPressed = Phaser.Input.Keyboard.JustDown(this.dashKey);

        const jumpPressed = jumpDown && !this.jumpJustPressed;
        this.jumpJustPressed = !!jumpDown;

        // Attack
        if (attack && !this.isAttacking) {
            this.isAttacking = true;
            this.attackHitEmitted = false;
            this.setVelocityX(0);
            this.play('mig-attack-anim');
            EventBus.emit(EVENTS.SPECTACLE_ACTION);
            return;
        }

        // During attack — emit hit when sword connects
        if (this.isAttacking) {
            if (!this.attackHitEmitted && this.anims.currentFrame) {
                const frameIndex = this.anims.currentFrame.index;
                const hitFrame = Math.floor(SPRITE_TOTAL_FRAMES * 0.3);
                if (frameIndex >= hitFrame) {
                    this.attackHitEmitted = true;
                    const dir = this.flipX ? -1 : 1;
                    EventBus.emit(EVENTS.PLAYER_ATTACK, {
                        x: this.x + dir * ATTACK_RANGE * 0.5,
                        y: this.y - PLAYER_DISPLAY_SIZE * 0.4,
                        range: ATTACK_RANGE,
                    });
                }
            }
            return;
        }

        // ── Dash trigger ──
        if (dashPressed && this.dashCooldownTimer <= 0 && (left || right)) {
            this.isDashing = true;
            this.dashTimer = DASH_DURATION;
            this.dashCooldownTimer = DASH_COOLDOWN;
        }

        // Movement
        const speed = this.isDashing ? PLAYER_SPEED * DASH_SPEED_MULT : PLAYER_SPEED;
        if (left) {
            this.setVelocityX(-speed);
            this.setFlipX(true);
        } else if (right) {
            this.setVelocityX(speed);
            this.setFlipX(false);
        } else {
            this.setVelocityX(0);
            if (this.isDashing) this.isDashing = false; // cancel dash if not moving
        }

        // Jump / double jump
        if (jumpPressed && this.jumpCount < MAX_JUMPS) {
            this.setVelocityY(PLAYER_JUMP);
            this.jumpCount++;
            EventBus.emit(EVENTS.PLAYER_JUMP);
        }

        // ── Afterimage trail ──
        // Double-jump (airborne after 2nd jump) = 6x intensity (super trail)
        // Dash or fast run = 3x intensity
        // Normal movement = base trail
        const isDoubleJumping = !onGround && this.jumpCount >= 2;
        const isMovingFast = this.isDashing || Math.abs(body.velocity.x) > PLAYER_SPEED * 0.7;
        const isMoving = Math.abs(body.velocity.x) > 10 || Math.abs(body.velocity.y) > 10;

        let trailInterval = 0;
        let trailSuper = false;
        if (isDoubleJumping) {
            trailInterval = TRAIL_INTERVAL_SUPER;  // 6x
            trailSuper = true;
        } else if (isMovingFast) {
            trailInterval = TRAIL_INTERVAL_INTENSE; // 3x
        } else if (isMoving) {
            trailInterval = TRAIL_INTERVAL_BASE;
        }

        if (trailInterval > 0) {
            this.trailTimer += delta;
            if (this.trailTimer >= trailInterval) {
                this.trailTimer = 0;
                this.spawnAfterimage(trailSuper);
            }
        } else {
            this.trailTimer = 0;
        }

        // Animation state
        if (!onGround) {
            this.playIfNotPlaying('mig-jump-anim');
        } else if (Math.abs(body.velocity.x) > 10) {
            if (Math.abs(body.velocity.x) > PLAYER_SPEED * 0.7) {
                this.playIfNotPlaying('mig-run-anim');
            } else {
                this.playIfNotPlaying('mig-walk-anim');
            }
        } else {
            this.playIfNotPlaying('mig-idle-anim');
        }

        // Fall off the world → die
        if (this.y > (this.scene.physics.world.bounds.height + TILE_SIZE * 2)) {
            EventBus.emit(EVENTS.PLAYER_DIED);
        }
    }

    /** Spawn a fading ghost sprite at current position */
    private spawnAfterimage(superTrail = false): void {
        if (!this.scene || !this.anims.currentFrame) return;

        const ghost = this.scene.add.sprite(this.x, this.y, this.texture.key, this.anims.currentFrame.frame.name);
        ghost.setDisplaySize(PLAYER_DISPLAY_SIZE, PLAYER_DISPLAY_SIZE);
        ghost.setOrigin(0.5, 0.84);
        ghost.setFlipX(this.flipX);
        ghost.setDepth(this.depth - 1);

        if (superTrail) {
            // 6x: brighter, larger, alternating cyan/magenta, longer fade
            const tint = Math.random() > 0.5 ? TRAIL_TINT : TRAIL_TINT_SUPER;
            ghost.setTint(tint);
            ghost.setAlpha(0.7);
            ghost.setScale(ghost.scaleX * (1 + Math.random() * 0.15), ghost.scaleY * (1 + Math.random() * 0.15));

            this.scene.tweens.add({
                targets: ghost,
                alpha: 0,
                scaleX: ghost.scaleX * 0.6,
                scaleY: ghost.scaleY * 0.6,
                duration: TRAIL_FADE_MS_SUPER,
                ease: 'Power2',
                onComplete: () => ghost.destroy(),
            });
        } else {
            // 3x: standard cyan trail
            ghost.setTint(TRAIL_TINT);
            ghost.setAlpha(0.5);

            this.scene.tweens.add({
                targets: ghost,
                alpha: 0,
                scaleX: ghost.scaleX * 0.8,
                scaleY: ghost.scaleY * 0.8,
                duration: TRAIL_FADE_MS,
                ease: 'Power2',
                onComplete: () => ghost.destroy(),
            });
        }
    }

    private playIfNotPlaying(key: string): void {
        if (this.anims.currentAnim?.key !== key) {
            this.play(key);
        }
    }

    shutdown(): void {
        this.off('animationcomplete-mig-attack-anim');
        if (this.invulnTimer) this.invulnTimer.destroy();
        if (this.flashTween) this.flashTween.stop();
    }
}
