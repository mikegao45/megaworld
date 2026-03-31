// ── Turret — player-placed defensive structure ──────────────────────
// Uses turret spritesheet with 7 directional frames
import Phaser from 'phaser';
import { DEFENSE, TILE_SIZE } from '../core/Constants';
import type { Enemy } from './Enemy';

// Frame indices in the spritesheet and their angles (radians)
// 8 frames: 0=up, 1=upper-right, 2=right, 3=lower-right, 4=down, 5=left, 6=upper-left, 7=upper-right2
const FRAME_ANGLES = [
    -Math.PI / 2,          // 0: up (-90°)
    -Math.PI / 4,          // 1: upper-right (-45°)
    0,                     // 2: right (0°)
    Math.PI / 4,           // 3: lower-right (45°)
    Math.PI / 2,           // 4: down (90°)
    Math.PI,               // 5: left (180°)
    -3 * Math.PI / 4,      // 6: upper-left (-135°)
    3 * Math.PI / 4,       // 7: lower-left (135°)
];

/** Pick the best frame index for a given angle (radians) */
function angleToFrame(angle: number): number {
    // Normalize angle to [-PI, PI]
    while (angle > Math.PI) angle -= Math.PI * 2;
    while (angle < -Math.PI) angle += Math.PI * 2;

    let bestFrame = 0;
    let bestDiff = Infinity;
    for (let i = 0; i < FRAME_ANGLES.length; i++) {
        let diff = Math.abs(angle - FRAME_ANGLES[i]);
        // Handle wrap-around
        if (diff > Math.PI) diff = Math.PI * 2 - diff;
        if (diff < bestDiff) {
            bestDiff = diff;
            bestFrame = i;
        }
    }
    return bestFrame;
}

export class Turret extends Phaser.GameObjects.Container {
    private fireTimer = 0;
    private turretSprite: Phaser.GameObjects.Sprite;
    private rangeCircle: Phaser.GameObjects.Arc;
    private hpText: Phaser.GameObjects.Text;
    public hp: number = DEFENSE.TURRET_HP;
    private currentFrame = 2; // default: facing right

    constructor(scene: Phaser.Scene, x: number, y: number) {
        super(scene, x, y);

        // Turret sprite from spritesheet
        // Frame is 192x1024 but actual turret content is ~143px tall at rows 409-551
        // Scale so the turret content fills TURRET_SIZE, origin at content center
        this.turretSprite = scene.add.sprite(0, 0, 'turret-sheet', 2);
        const contentHeight = 143; // actual turret pixel height in frame
        const spriteScale = DEFENSE.TURRET_SIZE / contentHeight;
        this.turretSprite.setScale(spriteScale);
        // Content center is at row ~480 of 1024 → originY = 480/1024 ≈ 0.47
        this.turretSprite.setOrigin(0.5, 0.47);
        this.add(this.turretSprite);

        // Range indicator (faint)
        this.rangeCircle = scene.add.circle(0, 0, DEFENSE.TURRET_RANGE, DEFENSE.TURRET_COLOR, 0.04);
        this.rangeCircle.setStrokeStyle(1, DEFENSE.TURRET_COLOR, 0.15);
        this.add(this.rangeCircle);

        // HP text above turret
        this.hpText = scene.add.text(0, -DEFENSE.TURRET_SIZE * 0.7, `${this.hp}`, {
            fontFamily: 'Arial Black',
            fontSize: '12px',
            color: '#00ccff',
            stroke: '#000000',
            strokeThickness: 3,
        }).setOrigin(0.5);
        this.add(this.hpText);

        this.setDepth(80);
        scene.add.existing(this);
    }

    /** Point turret at nearest enemy continuously (call every frame from DefenseSystem) */
    aimAt(targetX: number, targetY: number): void {
        const angle = Phaser.Math.Angle.Between(this.x, this.y, targetX, targetY);
        const frame = angleToFrame(angle);
        if (frame !== this.currentFrame) {
            this.currentFrame = frame;
            this.turretSprite.setFrame(frame);
        }
    }

    /** Returns an enemy to shoot at, or null */
    update(_time: number, delta: number, enemies: Enemy[]): { target: Enemy; x: number; y: number } | null {
        this.fireTimer += delta;

        // Find nearest enemy in range (for aiming even when not firing)
        let nearest: Enemy | null = null;
        let nearestDist = DEFENSE.TURRET_RANGE;
        for (const e of enemies) {
            if (!e.active) continue;
            const d = Phaser.Math.Distance.Between(this.x, this.y, e.x, e.y);
            if (d < nearestDist) {
                nearestDist = d;
                nearest = e;
            }
        }

        // Always aim at nearest enemy
        if (nearest) {
            this.aimAt(nearest.x, nearest.y);
        }

        if (this.fireTimer < DEFENSE.TURRET_FIRE_INTERVAL) return null;
        if (!nearest) return null;

        this.fireTimer = 0;

        // Muzzle flash
        const angle = Phaser.Math.Angle.Between(this.x, this.y, nearest.x, nearest.y);
        const flash = this.scene.add.circle(
            this.x + Math.cos(angle) * DEFENSE.TURRET_SIZE * 0.5,
            this.y + Math.sin(angle) * DEFENSE.TURRET_SIZE * 0.5,
            8, 0xffffff, 0.9
        );
        flash.setDepth(85);
        this.scene.tweens.add({
            targets: flash,
            alpha: 0,
            scaleX: 2,
            scaleY: 2,
            duration: 120,
            onComplete: () => flash.destroy(),
        });

        return { target: nearest, x: this.x, y: this.y };
    }

    /** Take damage. Returns true if destroyed. */
    takeDamage(amount: number): boolean {
        this.hp -= amount;

        // Update HP display
        this.hpText.setText(`${Math.max(0, Math.ceil(this.hp))}`);
        // Color changes as HP drops
        const pct = this.hp / DEFENSE.TURRET_HP;
        if (pct <= 0.3) this.hpText.setColor('#ff2244');
        else if (pct <= 0.6) this.hpText.setColor('#ffaa00');
        else this.hpText.setColor('#00ccff');

        // Big visible flash — white then red
        this.turretSprite.setTint(0xffffff);
        this.scene?.time.delayedCall(80, () => {
            if (this.active) this.turretSprite.setTint(0xff0000);
        });
        this.scene?.tweens.add({
            targets: this.turretSprite,
            alpha: 0.5,
            duration: 100,
            yoyo: true,
            onComplete: () => {
                if (this.active) {
                    this.turretSprite.clearTint();
                    this.turretSprite.setAlpha(1);
                }
            },
        });

        // Shake the turret sprite slightly
        const origX = this.turretSprite.x;
        this.scene?.tweens.add({
            targets: this.turretSprite,
            x: origX + 3,
            duration: 40,
            yoyo: true,
            repeat: 2,
            onComplete: () => {
                if (this.active) this.turretSprite.x = origX;
            },
        });

        return this.hp <= 0;
    }

    showPlacementFlash(): void {
        this.turretSprite.setTint(0xffffff);
        this.scene.tweens.add({
            targets: this.turretSprite,
            alpha: 0.8,
            duration: 200,
            onComplete: () => {
                if (this.active) {
                    this.turretSprite.clearTint();
                    this.turretSprite.setAlpha(1);
                }
            },
        });
    }

    destroy(fromScene?: boolean): void {
        super.destroy(fromScene);
    }
}
