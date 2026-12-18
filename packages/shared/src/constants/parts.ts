export { STATISTICS_REGISTERED_BEY_COUNT as TOURNAMENT_BEY_COUNT } from "../statistics-input.mjs";

export const STATISTICS_PART_TYPE_IDS = {
  lockChip: "Lo",
  overBlade: "OvBl",
  metalBlade: "MeBl",
  mainBlade: "MaBl",
  assistBlade: "AsBl",
  blade: "Bl",
  ratchetBlade: "RaBl",
  ratchet: "Ra",
  ratchetBit: "RaBi",
  bit: "Bi",
} as const;

export const SPECIAL_LOCK_CHIP_NAMES = ["ワルキューレ", "エンペラー"] as const;
