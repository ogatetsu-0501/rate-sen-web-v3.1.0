import { useEffect, useRef, useState } from "react";
import {
  SETTLE_PINNED_ROTATION_OPTIONS,
  advancePinnedRotation,
  applyAngularImpulse,
  easeInOutCubic,
  easeOutCubic,
  getContinuousSpinDegrees,
  getHorizontalImpactShakeX,
  getSmashMotion,
  radiansToDegrees,
  timelineProgress,
} from "./openingPhysics";
import { OpeningLayer } from "./OpeningLayer";
import { OPENING_CROP_LAYOUT } from "./openingCropLayout";
import {
  BASE_DROP_END_MS,
  COLLISION_X,
  FINAL_BLACKOUT_FULL_MS,
  FINAL_BLACKOUT_HOLD_END_MS,
  FINAL_BLINK_END_MS,
  FINAL_BLINK_START_MS,
  FINAL_REVEAL_END_MS,
  LIGHTNING_DROP_START_MS,
  LIGHTNING_FLICKER_SEQUENCE,
  LIGHTNING_IMPACT_POINT,
  LIGHTNING_LAND_MS,
  OPENING_DURATION_MS,
  PINNED_LETTER_PIVOTS,
  RIGHT_IMPACT_SHAKE_END_MS,
  SOURCE_CANVAS_SIZE,
  SPLIT_Y_FEET_Y,
  SPLIT_Y_FINAL_CENTER_X,
  SPLIT_Y_RETURN_START_MS,
  SPLIT_Y_RIGHT_CENTER_X,
  SPLIT_Y_RIGHT_IMPACT_MS,
  SPLIT_Y_SPIN_ROTATIONS,
  SPLIT_Y_START_CENTER_X,
  SPLIT_Y_START_MS,
  SPLIT_Y_STOP_MS,
  WHITE_TEXT_FLICKER_SEQUENCE,
  YELLOW_ACCESSORY_FLICKER_SEQUENCE,
  createPinnedLetterBodies,
  type EffectParticle,
  type FlickerStep,
  type NormalizedPoint,
  type PinnedLetterKey,
} from "./openingTimeline";

function setLayerOpacity(element: HTMLElement | null, opacity: number): void {
  if (!element) {
    return;
  }
  element.style.opacity = `${opacity}`;
}

/** TOPページへ入った時だけ再生するフルスクリーンのロゴ演出です。 */
export function TopOpeningAnimation() {
  const [isVisible, setIsVisible] = useState(true);
  const [isOpeningReady, setIsOpeningReady] = useState(false);
  const [loadingProgress, setLoadingProgress] = useState(0);
  const stageRef = useRef<HTMLDivElement>(null);
  const visualRef = useRef<HTMLDivElement>(null);
  const baseDropRef = useRef<HTMLDivElement>(null);
  const effectsCanvasRef = useRef<HTMLCanvasElement>(null);
  const rightImpactFlashRef = useRef<HTMLDivElement>(null);
  const splitYMotionRef = useRef<HTMLDivElement>(null);
  const splitYFaceRef = useRef<HTMLDivElement>(null);
  const splitYThicknessRef = useRef<HTMLDivElement>(null);
  const placeholderYRef = useRef<HTMLDivElement>(null);
  const hoodRef = useRef<HTMLDivElement>(null);
  const eyesRef = useRef<HTMLDivElement>(null);
  const lightningBigRef = useRef<HTMLDivElement>(null);
  const accessoryRefs = useRef<Array<HTMLDivElement | null>>([]);
  const pinnedLetterRefs = useRef<Record<PinnedLetterKey, HTMLDivElement | null>>({
    "letter-b": null,
    "letter-e-left": null,
    "letter-r": null,
    "letter-a": null,
    "letter-t": null,
    "letter-e-right": null,
  });

  useEffect(() => {
    const prefersReducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (prefersReducedMotion) {
      setIsVisible(false);
      return undefined;
    }

const stageElement = stageRef.current;
const visualElement = visualRef.current;
const baseDropElement = baseDropRef.current;
const effectsCanvas = effectsCanvasRef.current;
const rightImpactFlashElement = rightImpactFlashRef.current;

if (
  !stageElement ||
  !visualElement ||
  !baseDropElement ||
  !effectsCanvas ||
  !rightImpactFlashElement
) {
  return undefined;
}

const activeStageElement: HTMLDivElement = stageElement;
const activeVisualElement: HTMLDivElement = visualElement;
const activeBaseDropElement: HTMLDivElement = baseDropElement;
const activeEffectsCanvas: HTMLCanvasElement = effectsCanvas;
const activeRightImpactFlashElement: HTMLDivElement = rightImpactFlashElement;

    document.body.classList.add("top-opening-active");

    const letterBodies = createPinnedLetterBodies();
    const collided = new Set<string>();
    const particles: EffectParticle[] = [];
    let animationFrameId = 0;
    let isCancelled = false;
    let startTimestamp = 0;
    let previousTimestamp = 0;
    let lastTravelSparkTimestamp = 0;
    let hasAppliedLandingImpulse = false;
    let hasSpawnedLightningSmoke = false;
    let placeholderCollisionElapsedMs = -1;

    /**
     * OPで使用する画像をすべて読み込み、ブラウザでデコードできる状態になるまで待ちます。
     * 2000px級のレイヤーが多いスマートフォンでも、後半装飾だけ未デコードのまま
     * タイムラインが進んでしまうことを防ぎます。
     */
    async function waitForOpeningImages(): Promise<void> {
      const images = Array.from(
        activeStageElement.querySelectorAll<HTMLImageElement>(".top-opening__crop-image"),
      );
      const totalImages = images.length;
      let completedImages = 0;

      if (!totalImages) {
        setLoadingProgress(100);
        return;
      }

      setLoadingProgress(0);

      await Promise.all(
        images.map(async (image) => {
          if (!image.complete) {
            await new Promise<void>((resolve) => {
              image.addEventListener("load", () => resolve(), { once: true });
              image.addEventListener("error", () => resolve(), { once: true });
            });
          }

          if (!!image.decode && image.naturalWidth > 0) {
            try {
              await image.decode();
            } catch {
              // Safari等では表示可能な画像でもdecode()が失敗することがあります。
              // 読み込み自体が完了していれば、OPを停止させず描画へ進みます。
            }
          }

          completedImages += 1;
          if (!isCancelled) {
            setLoadingProgress(Math.round((completedImages / totalImages) * 100));
          }
        }),
      );
    }

    function resizeCanvas(): CanvasRenderingContext2D | null {
      const rect = activeStageElement.getBoundingClientRect();
      const devicePixelRatio = window.devicePixelRatio || 1;
      const width = Math.max(1, Math.round(rect.width * devicePixelRatio));
      const height = Math.max(1, Math.round(rect.height * devicePixelRatio));

      if (activeEffectsCanvas.width !== width || activeEffectsCanvas.height !== height) {
        activeEffectsCanvas.width = width;
        activeEffectsCanvas.height = height;
        activeEffectsCanvas.style.width = `${rect.width}px`;
        activeEffectsCanvas.style.height = `${rect.height}px`;
      }

      const context = activeEffectsCanvas.getContext("2d");
      if (!context) {
        return null;
      }
      context.setTransform(devicePixelRatio, 0, 0, devicePixelRatio, 0, 0);
      return context;
    }

    function spawnSparkBurst(point: NormalizedPoint, direction: number, count = 18): void {
      const rect = activeStageElement.getBoundingClientRect();
      for (let index = 0; index < count; index += 1) {
        const spread = (index / Math.max(1, count - 1) - 0.5) * Math.PI * 1.3;
        const speed = rect.width * (0.16 + (index % 5) * 0.014);
        particles.push({
          x: point.x * rect.width,
          y: point.y * rect.height,
          velocityX: Math.cos(direction + spread) * speed,
          velocityY: Math.sin(direction + spread) * speed,
          lifeSeconds: 0,
          maxLifeSeconds: 0.34 + (index % 4) * 0.035,
          size: 1.4 + (index % 3) * 0.8,
          kind: "spark",
        });
      }
    }

    function spawnTravelSparks(splitYCenterX: number, direction: number, elapsedMs: number): void {
      if (elapsedMs - lastTravelSparkTimestamp < 34) {
        return;
      }
      lastTravelSparkTimestamp = elapsedMs;
      const rect = activeStageElement.getBoundingClientRect();
      const originX = splitYCenterX * rect.width;
      const originY = SPLIT_Y_FEET_Y * rect.height;

      for (let index = 0; index < 2; index += 1) {
        const speed = rect.width * (0.11 + index * 0.035);
        particles.push({
          x: originX,
          y: originY + index * 3,
          velocityX: -direction * speed,
          velocityY: rect.height * (0.025 + index * 0.012),
          lifeSeconds: 0,
          maxLifeSeconds: 0.24 + index * 0.04,
          size: 1.5 + index,
          kind: "spark",
        });
      }
    }

    function spawnSmoke(): void {
      const rect = activeStageElement.getBoundingClientRect();
      const impactX = LIGHTNING_IMPACT_POINT.x * rect.width;
      const impactY = LIGHTNING_IMPACT_POINT.y * rect.height;

      // 着弾点から左右へ広がる濃い煙と、上へ昇る薄い煙を混ぜて立体感を出します。
      for (let index = 0; index < 30; index += 1) {
        const normalizedIndex = index / 29;
        const spread = (normalizedIndex - 0.5) * Math.PI * 0.92;
        const speed = rect.width * (0.018 + (index % 6) * 0.0045);
        const upwardBias = rect.height * (0.028 + (index % 5) * 0.008);
        particles.push({
          x: impactX + Math.sin(index * 2.17) * rect.width * 0.012,
          y: impactY + Math.cos(index * 1.73) * rect.height * 0.008,
          velocityX: Math.sin(spread) * speed,
          velocityY: -upwardBias - Math.cos(spread) * rect.height * 0.01,
          lifeSeconds: 0,
          maxLifeSeconds: 1.0 + (index % 7) * 0.085,
          size: 18 + (index % 8) * 5.5,
          kind: "smoke",
        });
      }
    }

    function updateAndDrawParticles(context: CanvasRenderingContext2D, deltaSeconds: number): void {
      const rect = activeStageElement.getBoundingClientRect();
      for (let index = particles.length - 1; index >= 0; index -= 1) {
        const particle = particles[index];
        particle.lifeSeconds += deltaSeconds;
        if (particle.lifeSeconds >= particle.maxLifeSeconds) {
          particles.splice(index, 1);
          continue;
        }

        const progress = particle.lifeSeconds / particle.maxLifeSeconds;
        if (particle.kind === "spark") {
          particle.velocityY += rect.height * 0.24 * deltaSeconds;
          particle.velocityX *= Math.exp(-2.6 * deltaSeconds);
          particle.velocityY *= Math.exp(-1.5 * deltaSeconds);
          particle.x += particle.velocityX * deltaSeconds;
          particle.y += particle.velocityY * deltaSeconds;

          context.save();
          context.globalAlpha = 1 - progress;
          context.strokeStyle = index % 3 === 0 ? "#ffffff" : "#ffad22";
          context.lineWidth = particle.size;
          context.beginPath();
          context.moveTo(particle.x, particle.y);
          context.lineTo(
            particle.x - particle.velocityX * 0.025,
            particle.y - particle.velocityY * 0.025,
          );
          context.stroke();
          context.restore();
          continue;
        }

        particle.velocityX *= Math.exp(-0.72 * deltaSeconds);
        particle.velocityY *= Math.exp(-0.34 * deltaSeconds);
        particle.x += particle.velocityX * deltaSeconds;
        particle.y += particle.velocityY * deltaSeconds;
        const smokeRadius = particle.size * (0.68 + progress * 1.9);
        const smokeGradient = context.createRadialGradient(
          particle.x - smokeRadius * 0.18,
          particle.y - smokeRadius * 0.2,
          smokeRadius * 0.08,
          particle.x,
          particle.y,
          smokeRadius,
        );
        const smokeOpacity = (1 - progress) * (0.44 - progress * 0.12);
        smokeGradient.addColorStop(0, `rgba(196,196,196,${smokeOpacity * 0.78})`);
        smokeGradient.addColorStop(0.38, `rgba(112,112,112,${smokeOpacity})`);
        smokeGradient.addColorStop(0.78, `rgba(46,46,46,${smokeOpacity * 0.64})`);
        smokeGradient.addColorStop(1, "rgba(0,0,0,0)");
        context.save();
        context.fillStyle = smokeGradient;
        context.beginPath();
        context.arc(particle.x, particle.y, smokeRadius, 0, Math.PI * 2);
        context.fill();
        context.restore();
      }
    }

    function triggerPinnedCollision(key: PinnedLetterKey, impulse: number): void {
      applyAngularImpulse(letterBodies[key], impulse);
      spawnSparkBurst(PINNED_LETTER_PIVOTS[key], 0, 20);
    }

    function updatePinnedLetters(deltaSeconds: number, elapsedMs: number): void {
      const isSettling = elapsedMs >= 2700;
      const options = isSettling ? SETTLE_PINNED_ROTATION_OPTIONS : undefined;

      for (const key of Object.keys(letterBodies) as PinnedLetterKey[]) {
        advancePinnedRotation(letterBodies[key], deltaSeconds, options);
        const element = pinnedLetterRefs.current[key];
        if (element) {
          element.style.transform = `rotate(${radiansToDegrees(letterBodies[key].angleRadians)}deg)`;
        }
      }
    }

    function updateBaseDrop(elapsedMs: number): void {
      if (elapsedMs < BASE_DROP_END_MS) {
        const progress = timelineProgress(elapsedMs, 0, BASE_DROP_END_MS);
        const acceleratedProgress = progress ** 2.25;
        const translateViewportHeight = -92 * (1 - acceleratedProgress);
        activeBaseDropElement.style.transform = `translateY(${translateViewportHeight}vh)`;
        return;
      }

      const bounceProgress = timelineProgress(elapsedMs, BASE_DROP_END_MS, 610);
      const bouncePixels = Math.sin(bounceProgress * Math.PI * 3) * 11 * (1 - bounceProgress);
      activeBaseDropElement.style.transform = `translateY(${bouncePixels}px)`;

      if (!hasAppliedLandingImpulse) {
        hasAppliedLandingImpulse = true;
        applyAngularImpulse(letterBodies["letter-b"], 2.6);
        applyAngularImpulse(letterBodies["letter-e-left"], -2.2);
        applyAngularImpulse(letterBodies["letter-r"], 2.4);
        applyAngularImpulse(letterBodies["letter-a"], -1.9);
        applyAngularImpulse(letterBodies["letter-t"], 2.1);
        applyAngularImpulse(letterBodies["letter-e-right"], -2.0);
      }
    }

    function getSplitYSpinDegrees(elapsedMs: number): number {
      return getContinuousSpinDegrees(elapsedMs, {
        startMs: SPLIT_Y_START_MS,
        stopMs: SPLIT_Y_STOP_MS,
        rotations: SPLIT_Y_SPIN_ROTATIONS,
      });
    }

    function getSplitYMotion(elapsedMs: number) {
      const spinDegrees = getSplitYSpinDegrees(elapsedMs);
      if (elapsedMs < SPLIT_Y_START_MS) {
        return {
          isVisible: false,
          centerX: SPLIT_Y_START_CENTER_X,
          tiltDegrees: 8,
          spinDegrees,
          direction: 0,
        };
      }

      if (elapsedMs <= SPLIT_Y_RIGHT_IMPACT_MS) {
        const progress = easeInOutCubic(timelineProgress(elapsedMs, SPLIT_Y_START_MS, SPLIT_Y_RIGHT_IMPACT_MS));
        return {
          isVisible: true,
          centerX: SPLIT_Y_START_CENTER_X + (SPLIT_Y_RIGHT_CENTER_X - SPLIT_Y_START_CENTER_X) * progress,
          tiltDegrees: 9,
          spinDegrees,
          direction: 1,
        };
      }

      if (elapsedMs < SPLIT_Y_RETURN_START_MS) {
        // 右端衝突直後の1〜2フレームで傾きだけを反転します。
        // 回転角は別計算なので、この切り替え中も同じ方向へ回り続けます。
        const turnProgress = timelineProgress(
          elapsedMs,
          SPLIT_Y_RIGHT_IMPACT_MS,
          SPLIT_Y_RETURN_START_MS,
        );
        return {
          isVisible: true,
          centerX: SPLIT_Y_RIGHT_CENTER_X,
          tiltDegrees: 9 + (-8 - 9) * turnProgress,
          spinDegrees,
          direction: -1,
        };
      }

      if (elapsedMs <= SPLIT_Y_STOP_MS) {
        const progress = easeInOutCubic(timelineProgress(elapsedMs, SPLIT_Y_RETURN_START_MS, SPLIT_Y_STOP_MS));
        return {
          isVisible: true,
          centerX: SPLIT_Y_RIGHT_CENTER_X + (SPLIT_Y_FINAL_CENTER_X - SPLIT_Y_RIGHT_CENTER_X) * progress,
          tiltDegrees: -8 * (1 - progress),
          spinDegrees,
          direction: -1,
        };
      }

      return {
        isVisible: true,
        centerX: SPLIT_Y_FINAL_CENTER_X,
        tiltDegrees: 0,
        spinDegrees,
        direction: 0,
      };
    }

    function updateSplitY(elapsedMs: number): number {
      const motion = getSplitYMotion(elapsedMs);
      const motionElement = splitYMotionRef.current;
      const faceElement = splitYFaceRef.current;
      const thicknessElement = splitYThicknessRef.current;
      const rect = activeStageElement.getBoundingClientRect();

      if (!motionElement || !faceElement || !thicknessElement) {
        return motion.centerX;
      }

      const translateX = (motion.centerX - SPLIT_Y_FINAL_CENTER_X) * rect.width;
      motionElement.style.opacity = motion.isVisible ? "1" : "0";
      motionElement.style.transform = `translateX(${translateX}px) rotateZ(${motion.tiltDegrees}deg)`;
      faceElement.style.transform = `perspective(900px) rotateY(${motion.spinDegrees}deg)`;

      const angleRadians = motion.spinDegrees * Math.PI / 180;
      const edgeVisibility = 1 - Math.abs(Math.cos(angleRadians));
      thicknessElement.style.opacity = `${edgeVisibility * 0.96}`;
      thicknessElement.style.transform = `translateX(-50%) scaleX(${0.45 + edgeVisibility * 0.72})`;

      if (motion.direction) {
        spawnTravelSparks(motion.centerX, motion.direction, elapsedMs);
      }

      return motion.centerX;
    }

    function updateCollisions(splitYCenterX: number, elapsedMs: number): void {
      if (elapsedMs < SPLIT_Y_RIGHT_IMPACT_MS) {
        if (splitYCenterX >= COLLISION_X["letter-b"] && !collided.has("letter-b")) {
          collided.add("letter-b");
          triggerPinnedCollision("letter-b", 39);
        }
        if (splitYCenterX >= COLLISION_X["letter-e-left"] && !collided.has("letter-e-left")) {
          collided.add("letter-e-left");
          triggerPinnedCollision("letter-e-left", 43);
        }
        if (splitYCenterX >= COLLISION_X["y-placeholder"] && !collided.has("y-placeholder")) {
          collided.add("y-placeholder");
          placeholderCollisionElapsedMs = elapsedMs;
          spawnSparkBurst({ x: 681 / SOURCE_CANVAS_SIZE, y: 730 / SOURCE_CANVAS_SIZE }, 0, 26);
        }
        if (splitYCenterX >= COLLISION_X["letter-r"] && !collided.has("letter-r")) {
          collided.add("letter-r");
          triggerPinnedCollision("letter-r", 41);
        }
        return;
      }

      const isReturning = elapsedMs >= SPLIT_Y_RETURN_START_MS && elapsedMs <= SPLIT_Y_STOP_MS;
      if (isReturning && splitYCenterX <= COLLISION_X["letter-r-return"] && !collided.has("letter-r-return")) {
        collided.add("letter-r-return");
        triggerPinnedCollision("letter-r", 32);
      }
    }

    function updatePlaceholderY(elapsedMs: number): void {
      const element = placeholderYRef.current;
      if (!element) {
        return;
      }

      if (!collided.has("y-placeholder")) {
        element.style.opacity = "1";
        element.style.visibility = "visible";
        element.style.transform = "translate(0, 0) rotate(0deg) scale(1)";
        return;
      }

      const collisionStartMs = placeholderCollisionElapsedMs;
      if (collisionStartMs < 0) {
        return;
      }
      const smashProgress = timelineProgress(elapsedMs, collisionStartMs, collisionStartMs + 600);
      const motion = getSmashMotion(smashProgress);
      element.style.opacity = `${motion.opacity}`;
      element.style.transform = `translate(${motion.translateXViewportWidth}vw, ${motion.translateYViewportHeight}vh) rotate(${motion.rotationDegrees}deg) scale(${motion.scale})`;
      if (smashProgress >= 1) {
        element.style.visibility = "hidden";
      }
    }

function updateRightImpact(elapsedMs: number): void {
  const isImpactActive =
    elapsedMs >= SPLIT_Y_RIGHT_IMPACT_MS &&
    elapsedMs <= RIGHT_IMPACT_SHAKE_END_MS;

  if (!isImpactActive) {
    activeVisualElement.style.transform = "translateX(0)";
    activeRightImpactFlashElement.style.opacity = "0";
    return;
  }

  const impactProgress = timelineProgress(
    elapsedMs,
    SPLIT_Y_RIGHT_IMPACT_MS,
    RIGHT_IMPACT_SHAKE_END_MS,
  );

  const maxShakeAmplitude = Math.min(
    30,
    activeStageElement.getBoundingClientRect().width * 0.03,
  );

  const shakeX = getHorizontalImpactShakeX(
    impactProgress,
    maxShakeAmplitude,
  );

  activeVisualElement.style.transform = `translateX(${shakeX}px)`;

  // 衝突直後に一気に白くなり、短時間で消える全画面フラッシュです。
  const flashOpacity = Math.sin(impactProgress * Math.PI) * 0.68;
  activeRightImpactFlashElement.style.opacity = `${flashOpacity}`;
}

    function updateLightning(elapsedMs: number): void {
      const element = lightningBigRef.current;
      if (!element) {
        return;
      }

      if (elapsedMs < LIGHTNING_DROP_START_MS) {
        element.style.opacity = "0";
        element.style.transform = `translateY(${-132 * OPENING_CROP_LAYOUT["lightning-big"].translatePercentMultiplierY}%) scaleY(1.12)`;
        element.style.filter = "none";
        return;
      }

      if (elapsedMs <= LIGHTNING_LAND_MS) {
        const progress = easeOutCubic(timelineProgress(elapsedMs, LIGHTNING_DROP_START_MS, LIGHTNING_LAND_MS));
        const fadeProgress = Math.min(1, progress * 2.25);
        const stretch = 1.12 - progress * 0.12;
        element.style.opacity = `${fadeProgress}`;
        element.style.transform = `translateY(${-132 * OPENING_CROP_LAYOUT["lightning-big"].translatePercentMultiplierY * (1 - progress)}%) scaleY(${stretch})`;
        element.style.filter = "none";
        return;
      }

      const settleProgress = easeOutCubic(timelineProgress(elapsedMs, LIGHTNING_LAND_MS, LIGHTNING_LAND_MS + 150));
      const impactSquash = Math.sin(settleProgress * Math.PI) * 0.055;
      element.style.opacity = "1";
      element.style.transform = `translateY(0) scaleY(${1 + impactSquash}) scaleX(${1 - impactSquash * 0.35})`;
      element.style.filter = "none";

      if (!hasSpawnedLightningSmoke) {
        hasSpawnedLightningSmoke = true;
        spawnSparkBurst(LIGHTNING_IMPACT_POINT, Math.PI / 2, 42);
        spawnSparkBurst(LIGHTNING_IMPACT_POINT, Math.PI * 0.12, 20);
        spawnSparkBurst(LIGHTNING_IMPACT_POINT, Math.PI * 0.88, 20);
        spawnSmoke();
      }
    }

    function updateHoodAndEyes(elapsedMs: number): void {
      const hoodProgress = easeOutCubic(timelineProgress(elapsedMs, 2800, 3050));
      const eyesProgress = easeOutCubic(timelineProgress(elapsedMs, 2860, 3100));
      if (hoodRef.current) {
        hoodRef.current.style.opacity = `${hoodProgress}`;
        hoodRef.current.style.transform = `translateY(${6 * OPENING_CROP_LAYOUT.hood.translatePercentMultiplierY * (1 - hoodProgress)}%)`;
      }
      if (eyesRef.current) {
        eyesRef.current.style.opacity = `${eyesProgress}`;
        eyesRef.current.style.transform = `translateY(${5 * OPENING_CROP_LAYOUT.eyes.translatePercentMultiplierY * (1 - eyesProgress)}%)`;
      }
    }

    function getFlickerStrength(sequence: FlickerStep[], flickerElapsedMs: number): number {
      const currentStep = sequence.find((step) => flickerElapsedMs < step.untilMs);
      return currentStep?.strength ?? 1;
    }

    function setWhiteTextOpacity(opacity: number): void {
      for (const element of Object.values(pinnedLetterRefs.current)) {
        setLayerOpacity(element, opacity);
      }
      setLayerOpacity(splitYMotionRef.current, opacity);
    }

    /**
     * 最後の点灯は白文字・黄色装飾・稲妻を別々に明滅させます。
     * 点灯完了後はいったん全面暗転し、その黒マスクをゆっくり抜いて完成ロゴを見せます。
     */
    function updateFinalSequence(elapsedMs: number): number {
      if (elapsedMs < FINAL_BLINK_START_MS) {
        for (const element of accessoryRefs.current) {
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

        setWhiteTextOpacity(whiteTextStrength);
        for (const element of accessoryRefs.current) {
          setLayerOpacity(element, yellowAccessoryStrength);
          if (element) {
            element.style.filter = `brightness(${0.62 + yellowAccessoryStrength * 0.58})`;
          }
        }
        setLayerOpacity(lightningBigRef.current, lightningStrength);
        return 0;
      }

      setWhiteTextOpacity(1);
      for (const element of accessoryRefs.current) {
        setLayerOpacity(element, 1);
        if (element) {
          element.style.filter = "brightness(1)";
        }
      }
      setLayerOpacity(lightningBigRef.current, 1);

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

    function drawLightningImpact(context: CanvasRenderingContext2D, rect: DOMRect, elapsedMs: number): void {
      if (elapsedMs < LIGHTNING_LAND_MS || elapsedMs > LIGHTNING_LAND_MS + 430) {
        return;
      }

      const progress = timelineProgress(elapsedMs, LIGHTNING_LAND_MS, LIGHTNING_LAND_MS + 430);
      const impactX = LIGHTNING_IMPACT_POINT.x * rect.width;
      const impactY = LIGHTNING_IMPACT_POINT.y * rect.height;
      const flashOpacity = (1 - progress) ** 2;
      const radius = rect.width * (0.018 + progress * 0.15);
      const gradient = context.createRadialGradient(impactX, impactY, 0, impactX, impactY, radius);
      gradient.addColorStop(0, `rgba(255,255,255,${0.95 * flashOpacity})`);
      gradient.addColorStop(0.16, `rgba(255,221,150,${0.92 * flashOpacity})`);
      gradient.addColorStop(0.45, `rgba(255,157,0,${0.48 * flashOpacity})`);
      gradient.addColorStop(1, "rgba(255,157,0,0)");

      context.save();
      context.fillStyle = gradient;
      context.beginPath();
      context.arc(impactX, impactY, radius, 0, Math.PI * 2);
      context.fill();

      // 二重の衝撃波で地面へ電気が叩きつけられた感触を出します。
      const ringOpacity = (1 - progress) * 0.78;
      context.strokeStyle = `rgba(255,196,82,${ringOpacity})`;
      context.shadowColor = "rgba(255,157,0,0.8)";
      context.shadowBlur = 18;
      context.lineWidth = Math.max(1, 5 * (1 - progress));
      context.beginPath();
      context.ellipse(impactX, impactY, radius * 0.92, radius * 0.28, 0, 0, Math.PI * 2);
      context.stroke();
      context.globalAlpha = 0.52;
      context.beginPath();
      context.ellipse(impactX, impactY, radius * 1.28, radius * 0.38, 0, 0, Math.PI * 2);
      context.stroke();
      context.restore();
    }

    function drawFrameEffects(
      context: CanvasRenderingContext2D,
      deltaSeconds: number,
      blackMaskOpacity: number,
      elapsedMs: number,
    ): void {
      const rect = activeStageElement.getBoundingClientRect();
      context.clearRect(0, 0, rect.width, rect.height);
      updateAndDrawParticles(context, deltaSeconds);

      // 稲妻画像そのものだけを使い、追加の蛇行・分岐電撃は描画しません。

      drawLightningImpact(context, rect, elapsedMs);

      if (blackMaskOpacity > 0) {
        context.save();
        context.fillStyle = `rgba(0,0,0,${blackMaskOpacity})`;
        context.fillRect(0, 0, rect.width, rect.height);
        context.restore();
      }
    }

    function renderFrame(timestamp: number): void {
      if (!startTimestamp) {
        startTimestamp = timestamp;
        previousTimestamp = timestamp;
      }

      const elapsedMs = timestamp - startTimestamp;
      const deltaSeconds = Math.min(0.033, Math.max(0.001, (timestamp - previousTimestamp) / 1000));
      previousTimestamp = timestamp;
      const context = resizeCanvas();

      updateBaseDrop(elapsedMs);
      const splitYCenterX = updateSplitY(elapsedMs);
      updateCollisions(splitYCenterX, elapsedMs);
      updatePlaceholderY(elapsedMs);
      updatePinnedLetters(deltaSeconds, elapsedMs);
      updateRightImpact(elapsedMs);
      updateLightning(elapsedMs);
      updateHoodAndEyes(elapsedMs);
      const blackMaskOpacity = updateFinalSequence(elapsedMs);

      if (context) {
        drawFrameEffects(
          context,
          deltaSeconds,
          blackMaskOpacity,
          elapsedMs,
        );
      }

      if (elapsedMs >= OPENING_DURATION_MS) {
        document.body.classList.remove("top-opening-active");
        setIsVisible(false);
        return;
      }

      animationFrameId = window.requestAnimationFrame(renderFrame);
    }

    /**
     * 画像のデコード完了後にNOW LOADING表示を閉じ、次の描画フレームから
     * タイムラインを0msとして開始します。読み込み時間はOPの尺に含めません。
     */
    async function prepareAndStartOpening(): Promise<void> {
      await waitForOpeningImages();
      if (isCancelled) {
        return;
      }

      setIsOpeningReady(true);

      window.requestAnimationFrame(() => {
        if (isCancelled) {
          return;
        }
        startTimestamp = 0;
        previousTimestamp = 0;
        animationFrameId = window.requestAnimationFrame(renderFrame);
      });
    }

    void prepareAndStartOpening();

    return () => {
      isCancelled = true;
      window.cancelAnimationFrame(animationFrameId);
      document.body.classList.remove("top-opening-active");
    };
  }, []);

  if (!isVisible) {
    return null;
  }

  return (
    <div
      className={`top-opening${isOpeningReady ? " top-opening--ready" : ""}`}
      role="presentation"
      aria-hidden="true"
    >
      <div className="top-opening__loading">
        <div className="top-opening__loading-spinner">
          <span className="top-opening__loading-core" />
        </div>
        <p className="top-opening__loading-label">NOW LOADING...</p>
        <p className="top-opening__loading-progress">{loadingProgress}%</p>
        <div className="top-opening__loading-meter">
          <span style={{ width: `${loadingProgress}%` }} />
        </div>
      </div>

      <div className="top-opening__stage" ref={stageRef}>
        <div className="top-opening__visual" ref={visualRef}>
          <OpeningLayer layerKey="lightning-big"
            ref={lightningBigRef}
            className="top-opening__layer top-opening__lightning-big"
          />
          <div className="top-opening__base-drop" ref={baseDropRef}>
            <OpeningLayer layerKey="letter-b"
              ref={(element) => { pinnedLetterRefs.current["letter-b"] = element; }}
              className="top-opening__layer top-opening__letter"
              style={{ transformOrigin: "23.4375% 39.3229%" }}
          />
            <OpeningLayer layerKey="letter-e-left"
              ref={(element) => { pinnedLetterRefs.current["letter-e-left"] = element; }}
              className="top-opening__layer top-opening__letter"
              style={{ transformOrigin: "36.7839% 39.3229%" }}
          />
            <OpeningLayer layerKey="y-placeholder"
              ref={placeholderYRef}
              className="top-opening__layer top-opening__placeholder-y"
          />
            <OpeningLayer layerKey="letter-r"
              ref={(element) => { pinnedLetterRefs.current["letter-r"] = element; }}
              className="top-opening__layer top-opening__letter"
              style={{ transformOrigin: "67.1224% 39.388%" }}
          />
            <OpeningLayer layerKey="letter-a"
              ref={(element) => { pinnedLetterRefs.current["letter-a"] = element; }}
              className="top-opening__layer top-opening__letter"
              style={{ transformOrigin: "67.1875% 44.0104%" }}
          />
            <OpeningLayer layerKey="letter-t"
              ref={(element) => { pinnedLetterRefs.current["letter-t"] = element; }}
              className="top-opening__layer top-opening__letter"
              style={{ transformOrigin: "77.6693% 40.5599%" }}
          />
            <OpeningLayer layerKey="letter-e-right"
              ref={(element) => { pinnedLetterRefs.current["letter-e-right"] = element; }}
              className="top-opening__layer top-opening__letter"
              style={{ transformOrigin: "83.9193% 43.75%" }}
          />
          </div>

          <div className="top-opening__split-y-motion" ref={splitYMotionRef}>
            <div className="top-opening__split-y-thickness" ref={splitYThicknessRef} />
            <OpeningLayer layerKey="y-split"
              ref={splitYFaceRef}
              className="top-opening__layer top-opening__split-y-face"
          />
          </div>

          <OpeningLayer layerKey="hood" ref={hoodRef} className="top-opening__layer top-opening__hood"
          />
          <OpeningLayer layerKey="eyes" ref={eyesRef} className="top-opening__layer top-opening__eyes"
          />

          <OpeningLayer layerKey="frame"
            ref={(element) => { accessoryRefs.current[0] = element; }}
            className="top-opening__layer top-opening__accessory"
          />
          <OpeningLayer layerKey="decoration-under-y"
            ref={(element) => { accessoryRefs.current[1] = element; }}
            className="top-opening__layer top-opening__accessory"
          />
          <OpeningLayer layerKey="letter-l-accent"
            ref={(element) => { accessoryRefs.current[2] = element; }}
            className="top-opening__layer top-opening__accessory"
          />
          <OpeningLayer layerKey="right-accent"
            ref={(element) => { accessoryRefs.current[3] = element; }}
            className="top-opening__layer top-opening__accessory"
          />
          <OpeningLayer layerKey="center-accent"
            ref={(element) => { accessoryRefs.current[4] = element; }}
            className="top-opening__layer top-opening__accessory"
          />

          <canvas
            className="top-opening__effects"
            ref={effectsCanvasRef}
          />
        </div>
      </div>

      <div
        ref={rightImpactFlashRef}
        className="top-opening__right-impact-flash"
      />
    </div>
  );
}
