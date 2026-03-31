// ── MEGAWORLD — Phaser Game Config ──────────────────────────────────
import { Boot } from './scenes/Boot';
import { Preloader } from './scenes/Preloader';
import { Game as MainGame } from './scenes/Game';
import { GameOver } from './scenes/GameOver';
import { Victory } from './scenes/Victory';
import { AUTO, Game, Scale } from 'phaser';
import { GAME_WIDTH, GAME_HEIGHT, GRAVITY } from './core/Constants';

const config: Phaser.Types.Core.GameConfig = {
    type: AUTO,
    width: GAME_WIDTH,
    height: GAME_HEIGHT,
    parent: 'game-container',
    backgroundColor: '#08080f',
    scale: {
        mode: Scale.FIT,
        autoCenter: Scale.CENTER_BOTH,
    },
    physics: {
        default: 'arcade',
        arcade: {
            gravity: { x: 0, y: GRAVITY },
            debug: false,
        },
    },
    scene: [Boot, Preloader, MainGame, GameOver, Victory],
};

const StartGame = (parent: string) => {
    return new Game({ ...config, parent });
};

export default StartGame;
