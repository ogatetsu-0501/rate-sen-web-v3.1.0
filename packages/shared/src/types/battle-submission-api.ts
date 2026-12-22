import type { BeyDefinition } from "./masters";

export type FinishType = "spin" | "over" | "burst" | "extreme";
export type BattleSide = "left" | "right";

export interface BattleEvent {
  side: BattleSide;
  finish: FinishType;
}

/** 詳細対戦POSTの確定済み記録。暗号化アーカイブや投稿前の下書きとは別契約。 */
export interface BattleSubmissionReceipt {
  version: 1;
  "batch-id": string;
  "owner-id": string;
  "left-bey": BeyDefinition;
  "right-bey": BeyDefinition;
  events: BattleEvent[];
  "created-at": string;
}

/** 同じ応答本文を、新規は201・同一投稿の再利用は200で返す。 */
export type BattleSubmissionHttpOutcome =
  | { status: 201; body: BattleSubmissionReceipt }
  | { status: 200; body: BattleSubmissionReceipt };
