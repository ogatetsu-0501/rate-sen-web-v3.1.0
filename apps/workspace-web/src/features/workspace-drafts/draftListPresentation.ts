import type { StoredTournamentDraft, TournamentDraftSummary } from "@workspace/features/tournament-drafts/types";
import type { StoredMasterDraft } from "./types";

/** 一覧へは選択と復元照合に必要な5項目だけを渡します。 */
export function summarizeMasterDraft({ document, value }: StoredMasterDraft): TournamentDraftSummary {
  const id = document["record-id"];
  let name: string;
  let heldOn = "";
  switch (value.kind) {
    case "player":
      name = value.player?.["player-name"] ?? `削除予定：${id}`;
      break;
    case "notice":
      name = value.notice?.title ?? `削除予定：${id}`;
      heldOn = value.notice?.["published-on"] ?? "";
      break;
    case "parts":
      name = "パーツマスター";
      break;
  }
  return { id, name, heldOn, savedAt: document["saved-at"], token: document["draft-token"] };
}

export function summarizeTournamentDraft({ document, bundle }: StoredTournamentDraft): TournamentDraftSummary {
  return {
    id: document["tournament-id"],
    name: bundle.tournament["tournament-name"],
    heldOn: bundle.tournament["held-on"],
    savedAt: document["saved-at"],
    token: document["draft-token"],
  };
}
