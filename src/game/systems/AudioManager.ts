// ── Audio Manager — BGM + procedural SFX ────────────────────────────
import { EventBus, EVENTS } from '../core/EventBus';
import { GameMode } from '../core/Constants';

// BGM tracks (loaded as Phaser audio)
const BGM_KEYS = ['bgm-epimgtaso3', 'bgm-sakara152', 'bgm-graingrain'] as const;

// Web Audio context for procedural SFX
let audioCtx: AudioContext | null = null;
function getCtx(): AudioContext {
    if (!audioCtx) audioCtx = new AudioContext();
    return audioCtx;
}

export class AudioManager {
    private scene: Phaser.Scene;
    private currentBgm: Phaser.Sound.BaseSound | null = null;
    private muted = false;
    private bgmVolume = 0.35;
    private sfxVolume = 0.5;

    constructor(scene: Phaser.Scene) {
        this.scene = scene;
    }

    /** Load BGM files in preload() */
    static preload(scene: Phaser.Scene): void {
        scene.load.audio('bgm-epimgtaso3', 'audio/epimgtaso3.ogg');
        scene.load.audio('bgm-sakara152', 'audio/sakara152.ogg');
        scene.load.audio('bgm-graingrain', 'audio/graingrain.ogg');
    }

    /** Start listening for game events */
    init(): void {
        EventBus.on(EVENTS.GAME_MODE_CHANGED, this.onModeChange, this);
        EventBus.on(EVENTS.PLAYER_ATTACK, this.onAttack, this);
        EventBus.on(EVENTS.SPECTACLE_HIT, this.onHit, this);
        EventBus.on(EVENTS.PLAYER_JUMP, this.onJump, this);
        EventBus.on(EVENTS.PLAYER_DAMAGED, this.onPlayerHit, this);
        EventBus.on(EVENTS.ENEMY_KILLED, this.onEnemyKilled, this);
        EventBus.on(EVENTS.HEART_COLLECTED, this.onHeart, this);
        EventBus.on(EVENTS.PLAYER_DIED, this.onDeath, this);
        EventBus.on(EVENTS.DEFENSE_WAVE_START, this.onWaveStart, this);
        EventBus.on(EVENTS.DEFENSE_VICTORY, this.onVictory, this);
        EventBus.on(EVENTS.BOSS_KILLED, this.onBossKilled, this);
        EventBus.on(EVENTS.EXPLOSION, this.onExplosion, this);
        EventBus.on(EVENTS.DRONE_LAUNCHED, this.onDroneLaunch, this);
    }

    toggleMute(): boolean {
        this.muted = !this.muted;
        if (this.currentBgm) {
            if (this.muted) {
                (this.currentBgm as any).pause?.();
            } else {
                (this.currentBgm as any).resume?.();
            }
        }
        return this.muted;
    }

    // ── BGM ─────────────────────────────────────────────────────────
    private onModeChange = (mode: GameMode): void => {
        if (mode === GameMode.PLAY) {
            this.startBgm();
        } else {
            this.stopBgm();
        }
    };

    private startBgm(): void {
        this.stopBgm();
        // Stop ALL sounds first to prevent layering
        this.scene.sound.stopAll();
        // Pick a random BGM track
        const key = BGM_KEYS[Math.floor(Math.random() * BGM_KEYS.length)];
        this.currentBgm = this.scene.sound.add(key, { loop: true, volume: this.bgmVolume });
        if (!this.muted) this.currentBgm.play();
    }

    private stopBgm(): void {
        if (this.currentBgm) {
            try { this.currentBgm.stop(); } catch { /* ignore */ }
            try { this.currentBgm.destroy(); } catch { /* ignore */ }
            this.currentBgm = null;
        }
        // Also remove any lingering BGM sounds from the manager
        for (const key of BGM_KEYS) {
            this.scene.sound.removeByKey(key);
        }
    }

    // ── Procedural SFX via Web Audio API ────────────────────────────
    private playSfx(fn: (ctx: AudioContext, vol: number) => void): void {
        if (this.muted) return;
        try {
            const ctx = getCtx();
            if (ctx.state === 'suspended') ctx.resume();
            fn(ctx, this.sfxVolume);
        } catch { /* ignore audio errors */ }
    }

    private onAttack = (): void => {
        this.playSfx((ctx, vol) => {
            // Sword slash — short noise burst with bandpass
            const dur = 0.08;
            const now = ctx.currentTime;
            const buf = ctx.createBuffer(1, ctx.sampleRate * dur, ctx.sampleRate);
            const data = buf.getChannelData(0);
            for (let i = 0; i < data.length; i++) {
                data[i] = (Math.random() * 2 - 1) * (1 - i / data.length);
            }
            const src = ctx.createBufferSource();
            src.buffer = buf;
            const bp = ctx.createBiquadFilter();
            bp.type = 'bandpass';
            bp.frequency.value = 3000;
            bp.Q.value = 2;
            const gain = ctx.createGain();
            gain.gain.setValueAtTime(vol * 0.4, now);
            gain.gain.exponentialRampToValueAtTime(0.001, now + dur);
            src.connect(bp).connect(gain).connect(ctx.destination);
            src.start(now);
            src.stop(now + dur);
        });
    };

    private onHit = (): void => {
        this.playSfx((ctx, vol) => {
            // Impact thud
            const now = ctx.currentTime;
            const osc = ctx.createOscillator();
            osc.type = 'sine';
            osc.frequency.setValueAtTime(200, now);
            osc.frequency.exponentialRampToValueAtTime(60, now + 0.1);
            const gain = ctx.createGain();
            gain.gain.setValueAtTime(vol * 0.5, now);
            gain.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
            osc.connect(gain).connect(ctx.destination);
            osc.start(now);
            osc.stop(now + 0.12);
        });
    };

    private onJump = (): void => {
        this.playSfx((ctx, vol) => {
            // Quick pitch-up boop
            const now = ctx.currentTime;
            const osc = ctx.createOscillator();
            osc.type = 'square';
            osc.frequency.setValueAtTime(180, now);
            osc.frequency.exponentialRampToValueAtTime(600, now + 0.1);
            const gain = ctx.createGain();
            gain.gain.setValueAtTime(vol * 0.15, now);
            gain.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
            osc.connect(gain).connect(ctx.destination);
            osc.start(now);
            osc.stop(now + 0.12);
        });
    };

    private onPlayerHit = (): void => {
        this.playSfx((ctx, vol) => {
            // Pain crunch — low noise + sine
            const now = ctx.currentTime;
            const dur = 0.2;
            const buf = ctx.createBuffer(1, ctx.sampleRate * dur, ctx.sampleRate);
            const data = buf.getChannelData(0);
            for (let i = 0; i < data.length; i++) {
                data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / data.length, 2);
            }
            const src = ctx.createBufferSource();
            src.buffer = buf;
            const lp = ctx.createBiquadFilter();
            lp.type = 'lowpass';
            lp.frequency.value = 800;
            const gain = ctx.createGain();
            gain.gain.setValueAtTime(vol * 0.6, now);
            gain.gain.exponentialRampToValueAtTime(0.001, now + dur);
            src.connect(lp).connect(gain).connect(ctx.destination);
            src.start(now);
            src.stop(now + dur);
        });
    };

    private onEnemyKilled = (): void => {
        this.playSfx((ctx, vol) => {
            // Death pop — descending tone + noise
            const now = ctx.currentTime;
            const osc = ctx.createOscillator();
            osc.type = 'sawtooth';
            osc.frequency.setValueAtTime(400, now);
            osc.frequency.exponentialRampToValueAtTime(80, now + 0.2);
            const gain = ctx.createGain();
            gain.gain.setValueAtTime(vol * 0.3, now);
            gain.gain.exponentialRampToValueAtTime(0.001, now + 0.25);
            osc.connect(gain).connect(ctx.destination);
            osc.start(now);
            osc.stop(now + 0.25);
        });
    };

    private onHeart = (): void => {
        this.playSfx((ctx, vol) => {
            // Cheerful arpeggio
            const now = ctx.currentTime;
            const notes = [523, 659, 784]; // C5, E5, G5
            notes.forEach((freq, i) => {
                const osc = ctx.createOscillator();
                osc.type = 'sine';
                osc.frequency.value = freq;
                const gain = ctx.createGain();
                const t = now + i * 0.06;
                gain.gain.setValueAtTime(0, t);
                gain.gain.linearRampToValueAtTime(vol * 0.2, t + 0.02);
                gain.gain.exponentialRampToValueAtTime(0.001, t + 0.15);
                osc.connect(gain).connect(ctx.destination);
                osc.start(t);
                osc.stop(t + 0.15);
            });
        });
    };

    private onDeath = (): void => {
        this.playSfx((ctx, vol) => {
            // Low rumble descend
            const now = ctx.currentTime;
            const osc = ctx.createOscillator();
            osc.type = 'sawtooth';
            osc.frequency.setValueAtTime(300, now);
            osc.frequency.exponentialRampToValueAtTime(30, now + 0.6);
            const gain = ctx.createGain();
            gain.gain.setValueAtTime(vol * 0.5, now);
            gain.gain.exponentialRampToValueAtTime(0.001, now + 0.7);
            osc.connect(gain).connect(ctx.destination);
            osc.start(now);
            osc.stop(now + 0.7);
        });
    };

    private onWaveStart = (): void => {
        this.playSfx((ctx, vol) => {
            // Alarm siren
            const now = ctx.currentTime;
            const osc = ctx.createOscillator();
            osc.type = 'square';
            osc.frequency.setValueAtTime(600, now);
            osc.frequency.setValueAtTime(800, now + 0.15);
            osc.frequency.setValueAtTime(600, now + 0.3);
            osc.frequency.setValueAtTime(800, now + 0.45);
            const gain = ctx.createGain();
            gain.gain.setValueAtTime(vol * 0.2, now);
            gain.gain.setValueAtTime(vol * 0.2, now + 0.5);
            gain.gain.exponentialRampToValueAtTime(0.001, now + 0.6);
            osc.connect(gain).connect(ctx.destination);
            osc.start(now);
            osc.stop(now + 0.6);
        });
    };

    private onVictory = (): void => {
        this.playSfx((ctx, vol) => {
            // Victory fanfare — ascending notes
            const now = ctx.currentTime;
            const notes = [523, 659, 784, 1047]; // C5 E5 G5 C6
            notes.forEach((freq, i) => {
                const osc = ctx.createOscillator();
                osc.type = 'triangle';
                osc.frequency.value = freq;
                const gain = ctx.createGain();
                const t = now + i * 0.12;
                gain.gain.setValueAtTime(0, t);
                gain.gain.linearRampToValueAtTime(vol * 0.3, t + 0.03);
                gain.gain.exponentialRampToValueAtTime(0.001, t + 0.4);
                osc.connect(gain).connect(ctx.destination);
                osc.start(t);
                osc.stop(t + 0.4);
            });
        });
    };

    private onBossKilled = (): void => {
        this.playSfx((ctx, vol) => {
            // Epic explosion — layered noise + low sine
            const now = ctx.currentTime;
            // Low boom
            const osc = ctx.createOscillator();
            osc.type = 'sine';
            osc.frequency.setValueAtTime(80, now);
            osc.frequency.exponentialRampToValueAtTime(20, now + 0.5);
            const g1 = ctx.createGain();
            g1.gain.setValueAtTime(vol * 0.7, now);
            g1.gain.exponentialRampToValueAtTime(0.001, now + 0.6);
            osc.connect(g1).connect(ctx.destination);
            osc.start(now);
            osc.stop(now + 0.6);
            // Noise burst
            const dur = 0.4;
            const buf = ctx.createBuffer(1, ctx.sampleRate * dur, ctx.sampleRate);
            const data = buf.getChannelData(0);
            for (let i = 0; i < data.length; i++) {
                data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / data.length, 1.5);
            }
            const src = ctx.createBufferSource();
            src.buffer = buf;
            const g2 = ctx.createGain();
            g2.gain.setValueAtTime(vol * 0.4, now);
            g2.gain.exponentialRampToValueAtTime(0.001, now + dur);
            src.connect(g2).connect(ctx.destination);
            src.start(now);
            src.stop(now + dur);
        });
    };

    private onExplosion = (): void => {
        this.playSfx((ctx, vol) => {
            const now = ctx.currentTime;
            // Low boom
            const osc = ctx.createOscillator();
            osc.type = 'sine';
            osc.frequency.setValueAtTime(120, now);
            osc.frequency.exponentialRampToValueAtTime(25, now + 0.4);
            const g1 = ctx.createGain();
            g1.gain.setValueAtTime(vol * 0.8, now);
            g1.gain.exponentialRampToValueAtTime(0.001, now + 0.5);
            osc.connect(g1).connect(ctx.destination);
            osc.start(now);
            osc.stop(now + 0.5);
            // Crackle noise
            const dur = 0.3;
            const buf = ctx.createBuffer(1, ctx.sampleRate * dur, ctx.sampleRate);
            const data = buf.getChannelData(0);
            for (let i = 0; i < data.length; i++) {
                data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / data.length, 1.2);
            }
            const src = ctx.createBufferSource();
            src.buffer = buf;
            const g2 = ctx.createGain();
            g2.gain.setValueAtTime(vol * 0.5, now);
            g2.gain.exponentialRampToValueAtTime(0.001, now + dur);
            src.connect(g2).connect(ctx.destination);
            src.start(now);
            src.stop(now + dur);
        });
    };

    private onDroneLaunch = (): void => {
        this.playSfx((ctx, vol) => {
            // High-pitched whine (motor spin-up)
            const now = ctx.currentTime;
            const osc = ctx.createOscillator();
            osc.type = 'sawtooth';
            osc.frequency.setValueAtTime(200, now);
            osc.frequency.exponentialRampToValueAtTime(800, now + 0.15);
            osc.frequency.setValueAtTime(600, now + 0.15);
            const gain = ctx.createGain();
            gain.gain.setValueAtTime(vol * 0.15, now);
            gain.gain.setValueAtTime(vol * 0.1, now + 0.15);
            gain.gain.exponentialRampToValueAtTime(0.001, now + 0.3);
            osc.connect(gain).connect(ctx.destination);
            osc.start(now);
            osc.stop(now + 0.3);
        });
    };

    shutdown(): void {
        this.stopBgm();
        EventBus.off(EVENTS.GAME_MODE_CHANGED, this.onModeChange, this);
        EventBus.off(EVENTS.PLAYER_ATTACK, this.onAttack, this);
        EventBus.off(EVENTS.SPECTACLE_HIT, this.onHit, this);
        EventBus.off(EVENTS.PLAYER_JUMP, this.onJump, this);
        EventBus.off(EVENTS.PLAYER_DAMAGED, this.onPlayerHit, this);
        EventBus.off(EVENTS.ENEMY_KILLED, this.onEnemyKilled, this);
        EventBus.off(EVENTS.HEART_COLLECTED, this.onHeart, this);
        EventBus.off(EVENTS.PLAYER_DIED, this.onDeath, this);
        EventBus.off(EVENTS.DEFENSE_WAVE_START, this.onWaveStart, this);
        EventBus.off(EVENTS.DEFENSE_VICTORY, this.onVictory, this);
        EventBus.off(EVENTS.BOSS_KILLED, this.onBossKilled, this);
        EventBus.off(EVENTS.EXPLOSION, this.onExplosion, this);
        EventBus.off(EVENTS.DRONE_LAUNCHED, this.onDroneLaunch, this);
    }
}
