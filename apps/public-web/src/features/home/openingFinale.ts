import { easeInOutCubic, timelineProgress } from "./openingPhysics";
import {
  FINAL_BLACKOUT_FULL_MS,
  FINAL_BLACKOUT_HOLD_END_MS,
  FINAL_BLINK_END_MS,
  FINAL_BLINK_START_MS,
  FINAL_REVEAL_END_MS,
  LIGHTNING_FLICKER_SEQUENCE,
  WHITE_TEXT_FLICKER_SEQUENCE,
  YELLOW_ACCESSORY_FLICKER_SEQUENCE,
  type FlickerStep,
  type PinnedLetterKey,
} from "./openingTimeline";

type PinnedLetters = Record<PinnedLetterKey, HTMLDivElement | null>;

function setLayerOpacity(element: HTMLElement | null, opacity: number): void {
  if (!element) {
    return;
  }
  element.style.opacity = `${opacity}`;
}

function setWhiteTextOpacity(
  pinnedLetters: PinnedLetters, splitY: HTMLDivElement | null, opacity: number,
): void {
  for (const element of Object.values(pinnedLetters)) {
    setLayerOpacity(element, opacity);
  }
  setLayerOpacity(splitY, opacity);
}

function getFlickerStrength(sequence: FlickerStep[], flickerElapsedMs: number): number {
  const currentStep = sequence.find((step) => flickerElapsedMs < step.untilMs);
  return currentStep?.strength ?? 1;
}

/**
 * 最後の点灯は白文字・黄色装飾・稲妻を別々に明滅させます。
 * 点灯完了後はいったん全面暗転し、その黒マスクをゆっくり抜いて完成ロゴを見せます。
 */
export function updateOpeningFinale(
  elapsedMs: number,
  pinnedLetters: PinnedLetters,
  splitY: HTMLDivElement | null,
  accessories: ReadonlyArray<HTMLDivElement | null>,
  lightning: HTMLDivElement | null,
): number {
  if (elapsedMs < FINAL_BLINK_START_MS) {
    for (const element of accessories) {
      setLayerOpacity(element, 0);
    }
    return 0;
  }

  const isGroupFlickering = elapsedMs < FINAL_BLINK_END_MS;
  if (isGroupFlickering) {
    const flickerElapsedMs = elapsedMs - FINAL_BLINK_START_MS;
    const whiteTextStrength = getFlickerStrength(WHITE_TEXT_FLICKER_SEQUENCE, flickerElapsedMs);
    const yellowAccessoryStrength = getFlickerStrength(YELLOW_ACCESSORY_FLICKER_SEQUENCE, flickerElapsedMs);
    const lightningStrength = getFlickerStrength(LIGHTNING_FLICKER_SEQUENCE, flickerElapsedMs);

    setWhiteTextOpacity(pinnedLetters, splitY, whiteTextStrength);
    for (const element of accessories) {
      setLayerOpacity(element, yellowAccessoryStrength);
      if (element) {
        element.style.filter = `brightness(${0.62 + yellowAccessoryStrength * 0.58})`;
      }
    }
    setLayerOpacity(lightning, lightningStrength);
    return 0;
  }

  setWhiteTextOpacity(pinnedLetters, splitY, 1);
  for (const element of accessories) {
    setLayerOpacity(element, 1);
    if (element) {
      element.style.filter = "brightness(1)";
    }
  }
  setLayerOpacity(lightning, 1);

  if (elapsedMs < FINAL_BLACKOUT_FULL_MS) {
    return easeInOutCubic(timelineProgress(elapsedMs, FINAL_BLINK_END_MS, FINAL_BLACKOUT_FULL_MS));
  }

  if (elapsedMs < FINAL_BLACKOUT_HOLD_END_MS) {
    return 1;
  }

  if (elapsedMs < FINAL_REVEAL_END_MS) {
    const revealProgress = easeInOutCubic(
      timelineProgress(elapsedMs, FINAL_BLACKOUT_HOLD_END_MS, FINAL_REVEAL_END_MS),
    );
    return 1 - revealProgress;
  }

  return 0;
}
