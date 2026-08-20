/** 固定点を持つ文字の回転状態です。角度と角速度だけを保持し、平行移動はさせません。 */
export interface PinnedRotationBody {
  angleRadians: number;
  angularVelocity: number;
}

interface PinnedRotationOptions {
  damping: number;
  returnStrength: number;
}

const FULL_ROTATION_RADIANS = Math.PI * 2;

export const DEFAULT_PINNED_ROTATION_OPTIONS: PinnedRotationOptions = {
  damping: 1.65,
  returnStrength: 7.5,
};

export const SETTLE_PINNED_ROTATION_OPTIONS: PinnedRotationOptions = {
  damping: 8.5,
  returnStrength: 34,
};

/** 新しい固定回転ボディを作ります。 */
export function createPinnedRotationBody(): PinnedRotationBody {
  return {
    angleRadians: 0,
    angularVelocity: 0,
  };
}

/** 衝突による角速度を加えます。正値はCSS上の右回転（時計回り）として扱います。 */
export function applyAngularImpulse(body: PinnedRotationBody, impulse: number): void {
  body.angularVelocity += impulse;
}

/**
 * 固定点を中心とする簡易回転物理です。
 * ばね力はsin(angle)を使うため、360度の倍数を自然な安定点として扱えます。
 */
export function advancePinnedRotation(
  body: PinnedRotationBody,
  deltaSeconds: number,
  options: PinnedRotationOptions = DEFAULT_PINNED_ROTATION_OPTIONS,
): void {
  const angularAcceleration = (
    -options.returnStrength * Math.sin(body.angleRadians)
    - options.damping * body.angularVelocity
  );

  body.angularVelocity += angularAcceleration * deltaSeconds;
  body.angleRadians += body.angularVelocity * deltaSeconds;

  const normalizedAngle = normalizeToNearestRotation(body.angleRadians);
  const hasAlmostStopped = Math.abs(body.angularVelocity) < 0.015 && Math.abs(normalizedAngle) < 0.002;
  if (hasAlmostStopped) {
    body.angleRadians -= normalizedAngle;
    body.angularVelocity = 0;
  }
}

/** 角度を最も近い360度の倍数からの差に正規化します。 */
export function normalizeToNearestRotation(angleRadians: number): number {
  const nearestRotation = Math.round(angleRadians / FULL_ROTATION_RADIANS) * FULL_ROTATION_RADIANS;
  return angleRadians - nearestRotation;
}

/** 物理角度をCSSのdegへ変換します。 */
export function radiansToDegrees(angleRadians: number): number {
  return angleRadians * 180 / Math.PI;
}

/** 0〜1へ制限します。 */
export function clampProgress(value: number): number {
  return Math.max(0, Math.min(1, value));
}

/** 指定時間区間を0〜1の進捗へ変換します。 */
export function timelineProgress(elapsedMs: number, startMs: number, endMs: number): number {
  if (endMs <= startMs) {
    return 1;
  }
  return clampProgress((elapsedMs - startMs) / (endMs - startMs));
}

export function easeOutCubic(progress: number): number {
  const normalizedProgress = clampProgress(progress);
  return 1 - (1 - normalizedProgress) ** 3;
}

export function easeInOutCubic(progress: number): number {
  const normalizedProgress = clampProgress(progress);
  return normalizedProgress < 0.5
    ? 4 * normalizedProgress ** 3
    : 1 - (-2 * normalizedProgress + 2) ** 3 / 2;
}

/** スマッシュされた白Yの移動・縮小・フェードを計算します。 */
export function getSmashMotion(progress: number) {
  const normalizedProgress = easeOutCubic(progress);
  const fadeProgress = clampProgress((normalizedProgress - 0.56) / 0.44);

  return {
    translateXViewportWidth: normalizedProgress * 72,
    translateYViewportHeight: -normalizedProgress * 24,
    scale: Math.max(0.06, 1 - normalizedProgress * 0.94),
    opacity: normalizedProgress >= 1 ? 0 : clampProgress(1 - fadeProgress),
    rotationDegrees: normalizedProgress * 420,
  };
}

interface ContinuousSpinOptions {
  startMs: number;
  stopMs: number;
  rotations: number;
}

/**
 * 分割Yを開始から停止まで常に同じ方向・同じ角速度で回転させます。
 * 総回転数を整数で指定するため、停止時は必ず正面向きの360度倍数へ一致します。
 * 右端衝突や進行方向の切り替えは回転角へ一切影響させません。
 */
export function getContinuousSpinDegrees(elapsedMs: number, options: ContinuousSpinOptions): number {
  if (elapsedMs <= options.startMs) {
    return 0;
  }

  const totalDegrees = options.rotations * 360;
  if (elapsedMs >= options.stopMs) {
    return totalDegrees;
  }

  const progress = timelineProgress(elapsedMs, options.startMs, options.stopMs);
  return totalDegrees * progress;
}

/**
 * 右端衝突時のロゴ全体シェイク量です。
 * 初撃を最も強くし、左右へ細かく反動しながら短時間で0へ収束させます。
 */
export function getHorizontalImpactShakeX(progress: number, maxAmplitude: number): number {
  const normalizedProgress = clampProgress(progress);
  const decay = (1 - normalizedProgress) ** 2.2;
  return Math.cos(normalizedProgress * Math.PI * 9) * maxAmplitude * decay;
}
