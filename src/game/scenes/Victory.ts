// ── Victory Scene ────────────────────────────────────────────────────
import { Scene } from 'phaser';
import { COLORS, GAME_WIDTH, GAME_HEIGHT, SCENE_FADE_MS } from '../core/Constants';

export class Victory extends Scene {
    constructor() {
        super('Victory');
    }

    create(data: { score?: number }): void {
        this.cameras.main.setBackgroundColor(COLORS.VOID);
        this.cameras.main.fadeIn(SCENE_FADE_MS + 200, 0, 0, 0);

        // "YOU WIN!" — bounces in from top
        const title = this.add.text(GAME_WIDTH / 2, -60, 'YOU WIN!', {
            fontFamily: 'Arial Black',
            fontSize: '56px',
            color: '#ffcc00',
            stroke: '#000000',
            strokeThickness: 8,
        }).setOrigin(0.5);

        this.tweens.add({
            targets: title,
            y: GAME_HEIGHT / 2 - 60,
            duration: 800,
            ease: 'Bounce.easeOut',
        });

        // Rainbow shimmer on title
        const colors = [0xffcc00, 0x00e5ff, 0xff00ff, 0x00ff88, 0xffaa00];
        let colorIdx = 0;
        this.time.addEvent({
            delay: 300,
            loop: true,
            callback: () => {
                colorIdx = (colorIdx + 1) % colors.length;
                title.setColor(`#${colors[colorIdx].toString(16).padStart(6, '0')}`);
            },
        });

        // Score — slides in from right
        if (data?.score) {
            const scoreText = this.add.text(GAME_WIDTH + 100, GAME_HEIGHT / 2, `Score: ${data.score}`, {
                fontFamily: 'Arial Black',
                fontSize: '24px',
                color: '#ffffff',
                stroke: '#000000',
                strokeThickness: 3,
            }).setOrigin(0.5);

            this.tweens.add({
                targets: scoreText,
                x: GAME_WIDTH / 2,
                duration: 500,
                delay: 400,
                ease: 'Back.easeOut',
            });
        }

        // Subtitle
        const sub = this.add.text(GAME_WIDTH / 2, GAME_HEIGHT / 2 + 40, 'MIG & NUNA made it together!', {
            fontFamily: 'Arial',
            fontSize: '18px',
            color: '#00e5ff',
        }).setOrigin(0.5).setAlpha(0);

        this.tweens.add({
            targets: sub,
            alpha: 1,
            duration: 400,
            delay: 600,
        });

        const clickText = this.add.text(GAME_WIDTH / 2, GAME_HEIGHT / 2 + 80, 'Click to return to editor', {
            fontFamily: 'Arial',
            fontSize: '14px',
            color: '#aaaacc',
        }).setOrigin(0.5).setAlpha(0);

        // Blink click text
        this.tweens.add({
            targets: clickText,
            alpha: 1,
            duration: 600,
            delay: 900,
            onComplete: () => {
                this.tweens.add({
                    targets: clickText,
                    alpha: 0.4,
                    duration: 800,
                    yoyo: true,
                    repeat: -1,
                });
            },
        });

        // Confetti celebration — more particles, varied shapes
        for (let i = 0; i < 50; i++) {
            const x = Math.random() * GAME_WIDTH;
            const y = -20 - Math.random() * 200;
            const color = colors[Math.floor(Math.random() * colors.length)];
            const w = 3 + Math.random() * 5;
            const h = Math.random() > 0.5 ? w : w * 2; // mix squares and rectangles
            const p = this.add.rectangle(x, y, w, h, color, 1);
            p.setAngle(Math.random() * 360);
            this.tweens.add({
                targets: p,
                y: GAME_HEIGHT + 20,
                x: x + (Math.random() - 0.5) * 250,
                angle: p.angle + (Math.random() - 0.5) * 720,
                alpha: 0.3,
                duration: 2500 + Math.random() * 2500,
                ease: 'Quad.easeIn',
                delay: Math.random() * 1500,
                repeat: -1,
            });
        }

        // Click to go back — with fade
        this.time.delayedCall(600, () => {
            this.input.once('pointerdown', () => {
                this.cameras.main.fadeOut(SCENE_FADE_MS, 0, 0, 0);
                this.cameras.main.once('camerafadeoutcomplete', () => {
                    this.scene.start('Game');
                });
            });
        });
    }
}
