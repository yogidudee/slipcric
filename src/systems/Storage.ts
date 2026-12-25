import type { Quality } from './PerformanceManager';
import type { ControlScheme } from '../input/InputManager';
import type { Difficulty } from '../core/Config';

export interface Settings {
  control: ControlScheme | 'auto';
  sensitivity: number;
  deadZone: number;
  invertY: boolean;
  leftHanded: boolean;
  swingToHit: boolean;
  flipSwing: boolean;
  assist: boolean;
  quickPlay: boolean;
  sound: boolean;
  volume: number;
  haptics: boolean;
  quality: Quality;
  gameSpeed: number;
  batDiagram: boolean;
  challengeLevel: Difficulty;
  practiceSpeed: number;
  practiceType: string;
  showSweet: boolean;
  showTrajectory: boolean;
}

export const DEFAULT_SETTINGS: Settings = {
  control: 'auto',
  sensitivity: 1,
  deadZone: 1,
  invertY: false,
  leftHanded: false,
  swingToHit: true,
  flipSwing: false,
  assist: true,
  quickPlay: false,
  sound: true,
  volume: 0.8,
  haptics: true,
  quality: 'medium',
  gameSpeed: 1,
  batDiagram: true,
  challengeLevel: 'easy',
  practiceSpeed: 75,
  practiceType: 'random',
  showSweet: true,
  showTrajectory: true,
};

export interface Bests {
  challenge: number;
  survivalRuns: number;
  survivalBalls: number;
}

const KEY = 'sweetspot.v1';

function read(): any {
  try {
    return JSON.parse(localStorage.getItem(KEY) || '{}');
  } catch {
    return {};
  }
}

export function loadSettings(): Settings {
  return { ...DEFAULT_SETTINGS, ...(read().settings || {}) };
}
export function loadBests(): Bests {
  return { challenge: 0, survivalRuns: 0, survivalBalls: 0, ...(read().bests || {}) };
}
export function save(settings: Settings, bests: Bests) {
  try {
    localStorage.setItem(KEY, JSON.stringify({ settings, bests }));
  } catch {
    /* private mode etc. */
  }
}
