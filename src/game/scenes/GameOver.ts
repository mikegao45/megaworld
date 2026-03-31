// ── Game Over Scene ─────────────────────────────────────────────────
import { Scene } from 'phaser';
import { COLORS, GAME_WIDTH, GAME_HEIGHT, SCENE_FADE_MS } from '../core/Constants';
import { EventBus, EVENTS } from '../core/EventBus';

export class GameOver extends Scene {
    constructor() {
        super('GameOver');
    }

    create(): void {
        this.cameras.main.setBackgroundColor(COLORS.VOID);
        this.cameras.main.fadeIn(SCENE_FADE_MS, 0, 0, 0);

        // Animated "GAME OVER" — slides down with scale
        const title = this.add.text(GAME_WIDTH / 2, GAME_HEIGHT / 2 - 60, 'GAME OVER', {
            fontFamily: 'Arial Black',
            fontSize: '48px',
            color: '#ff2244',
            stroke: '#000000',
            strokeThickness: 6,
        }).setOrigin(0.5).setAlpha(0).setScale(2);

        this.tweens.add({
            targets: title,
            y: GAME_HEIGHT / 2 - 40,
            alpha: 1,
            scaleX: 1,
            scaleY: 1,
            duration: 600,
            ease: 'Back.easeOut',
        });

        // Pulsing glow on title
        this.tweens.add({
            targets: title,
            scaleX: 1.05,
            scaleY: 1.05,
            duration: 1200,
            yoyo: true,
            repeat: -1,
            ease: 'Sine.easeInOut',
            delay: 700,
        });

        // Subtitle fades in after title
        const sub = this.add.text(GAME_WIDTH / 2, GAME_HEIGHT / 2 + 20, 'Click to return to editor', {
            fontFamily: 'Arial',
            fontSize: '18px',
            color: '#aaaacc',
        }).setOrigin(0.5).setAlpha(0);

        this.tweens.add({
            targets: sub,
            alpha: 1,
            duration: 400,
            delay: 500,
        });

        // Falling ember particles
        for (let i = 0; i < 20; i++) {
            const x = Math.random() * GAME_WIDTH;
            const y = GAME_HEIGHT + 10 + Math.random() * 40;
            const colors = [0xff2244, 0xff6644, 0xff0066, 0xffaa00];
            const color = colors[Math.floor(Math.random() * colors.length)];
            const size = 2 + Math.random() * 3;
            const p = this.add.circle(x, y, size, color, 0.8);
            this.tweens.add({
                targets: p,
                y: -20,
                x: x + (Math.random() - 0.5) * 100,
                alpha: 0,
                duration: 3000 + Math.random() * 2000,
                ease: 'Sine.easeIn',
                delay: Math.random() * 2000,
                repeat: -1,
            });
        }

        // Click to restart — with fade out
        this.time.delayedCall(400, () => {
            this.input.once('pointerdown', () => {
                this.cameras.main.fadeOut(SCENE_FADE_MS, 0, 0, 0);
                this.cameras.main.once('camerafadeoutcomplete', () => {
                    this.scene.start('Game');
                });
            });
        });

        EventBus.emit(EVENTS.GAME_OVER);
    }
}
