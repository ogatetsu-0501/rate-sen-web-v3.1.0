import { createPinnedRotationBody, type PinnedRotationBody } from "./openingPhysics";

export const OPENING_DURATION_MS = 5400;
export const BASE_DROP_END_MS = 360;
export const SPLIT_Y_START_MS = 620;
export const SPLIT_Y_RIGHT_IMPACT_MS = 1500;
export const SPLIT_Y_TURN_DURATION_MS = 24;
export const SPLIT_Y_RETURN_START_MS = SPLIT_Y_RIGHT_IMPACT_MS + SPLIT_Y_TURN_DURATION_MS;
export const SPLIT_Y_STOP_MS = 2800;
export const SPLIT_Y_SPIN_ROTATIONS = 18;
export const RIGHT_IMPACT_SHAKE_END_MS = 1710;
export const LIGHTNING_DROP_START_MS = 1560;
export const LIGHTNING_LAND_MS = 1685;
export const FINAL_BLINK_START_MS = 3150;
export const FINAL_BLINK_END_MS = 3820;
export const FINAL_BLACKOUT_FULL_MS = 3940;
export const FINAL_BLACKOUT_HOLD_END_MS = 4040;
export const FINAL_REVEAL_END_MS = 4900;

export const SOURCE_CANVAS_SIZE = 1536;

export type PinnedLetterKey = "letter-b" | "letter-e-left" | "letter-r" | "letter-a" | "letter-t" | "letter-e-right";

export interface NormalizedPoint {
  x: number;
  y: number;
}

export interface EffectParticle {
  x: number;
  y: number;
  velocityX: number;
  velocityY: number;
  lifeSeconds: number;
  maxLifeSeconds: number;
  size: number;
  kind: "spark" | "smoke";
}

export interface FlickerStep {
  untilMs: number;
  strength: number;
}

export const WHITE_TEXT_FLICKER_SEQUENCE: FlickerStep[] = [
  { untilMs: 54, strength: 0.06 }, { untilMs: 88, strength: 1 },
  { untilMs: 136, strength: 0.04 }, { untilMs: 172, strength: 0.92 },
  { untilMs: 228, strength: 0.12 }, { untilMs: 272, strength: 1 },
  { untilMs: 326, strength: 0.18 }, { untilMs: 384, strength: 0.78 },
  { untilMs: 438, strength: 0.03 }, { untilMs: 486, strength: 1 },
  { untilMs: 548, strength: 0.36 }, { untilMs: 612, strength: 1 },
  { untilMs: 670, strength: 1 },
];

export const YELLOW_ACCESSORY_FLICKER_SEQUENCE: FlickerStep[] = [
  { untilMs: 92, strength: 0 }, { untilMs: 126, strength: 0.86 },
  { untilMs: 168, strength: 0.08 }, { untilMs: 214, strength: 1 },
  { untilMs: 258, strength: 0.04 }, { untilMs: 306, strength: 0.7 },
  { untilMs: 352, strength: 0.12 }, { untilMs: 402, strength: 1 },
  { untilMs: 456, strength: 0.06 }, { untilMs: 512, strength: 0.9 },
  { untilMs: 566, strength: 0.22 }, { untilMs: 626, strength: 1 },
  { untilMs: 670, strength: 1 },
];

export const LIGHTNING_FLICKER_SEQUENCE: FlickerStep[] = [
  { untilMs: 34, strength: 1 }, { untilMs: 112, strength: 0.08 },
  { untilMs: 146, strength: 1 }, { untilMs: 208, strength: 0.16 },
  { untilMs: 246, strength: 0.78 }, { untilMs: 318, strength: 0.02 },
  { untilMs: 350, strength: 1 }, { untilMs: 428, strength: 0.1 },
  { untilMs: 466, strength: 0.88 }, { untilMs: 526, strength: 0.04 },
  { untilMs: 562, strength: 1 }, { untilMs: 624, strength: 0.28 },
  { untilMs: 670, strength: 1 },
];

export const PINNED_LETTER_PIVOTS: Record<PinnedLetterKey, NormalizedPoint> = {
  "letter-b": { x: 360 / SOURCE_CANVAS_SIZE, y: 604 / SOURCE_CANVAS_SIZE },
  "letter-e-left": { x: 565 / SOURCE_CANVAS_SIZE, y: 604 / SOURCE_CANVAS_SIZE },
  "letter-r": { x: 1031 / SOURCE_CANVAS_SIZE, y: 605 / SOURCE_CANVAS_SIZE },
  "letter-a": { x: 1032 / SOURCE_CANVAS_SIZE, y: 676 / SOURCE_CANVAS_SIZE },
  "letter-t": { x: 1193 / SOURCE_CANVAS_SIZE, y: 623 / SOURCE_CANVAS_SIZE },
  "letter-e-right": { x: 1289 / SOURCE_CANVAS_SIZE, y: 672 / SOURCE_CANVAS_SIZE },
};

export const COLLISION_X = {
  "letter-b": 0.08,
  "letter-e-left": 0.22,
  "y-placeholder": 0.34,
  "letter-r": 0.52,
  "letter-r-return": 0.72,
} as const;

export const SPLIT_Y_FINAL_CENTER_X = 680 / SOURCE_CANVAS_SIZE;
export const SPLIT_Y_START_CENTER_X = -0.14;
export const SPLIT_Y_RIGHT_CENTER_X = 1.08;
export const SPLIT_Y_FEET_Y = 1014 / SOURCE_CANVAS_SIZE;
export const LIGHTNING_IMPACT_POINT: NormalizedPoint = {
  x: 1260 / SOURCE_CANVAS_SIZE,
  y: 960 / SOURCE_CANVAS_SIZE,
};

export function createPinnedLetterBodies(): Record<PinnedLetterKey, PinnedRotationBody> {
  return {
    "letter-b": createPinnedRotationBody(),
    "letter-e-left": createPinnedRotationBody(),
    "letter-r": createPinnedRotationBody(),
    "letter-a": createPinnedRotationBody(),
    "letter-t": createPinnedRotationBody(),
    "letter-e-right": createPinnedRotationBody(),
  };
}
