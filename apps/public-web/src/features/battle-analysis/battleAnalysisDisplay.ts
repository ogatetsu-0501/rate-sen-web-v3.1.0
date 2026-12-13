import type { BattleSide } from "./types";

export const SIDE_LABELS: Record<BattleSide, string> = { left: "左ベイ", right: "右ベイ" };

export { formatPercentValue as percentage, formatSignedPoints as signedDifference } from "@shared/numberDisplay";
