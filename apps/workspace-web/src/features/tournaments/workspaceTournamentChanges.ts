import type { TournamentRecord } from "@shared/types";
import { ensureNextFinalMatch } from "@workspace/features/matches/finalsProgression";
import type { TournamentBundle } from "@workspace/types/workspaceType";
import type { TournamentManagersUpdateInput } from "./types";

export function buildOwnedTournamentDraft(bundle: TournamentBundle, uid: string): TournamentBundle {
  const ownedBundle: TournamentBundle = {
    tournament: {
      ...bundle.tournament,
      "created-by-uid": uid,
      "owner-uid": uid,
      "manager-uids": [],
    },
    matches: bundle.matches,
  };
  const tournamentFormat = ownedBundle.tournament["tournament-format"] ?? "league-and-tournament";
  return tournamentFormat === "tournament-only" ? ensureNextFinalMatch(ownedBundle) : ownedBundle;
}

export function assertTournamentManagerSelection(input: TournamentManagersUpdateInput): void {
  const isValidOwner = !!input["owner-uid"];
  const hasDuplicateManagers = new Set(input["manager-uids"]).size !== input["manager-uids"].length;
  const includesOwner = input["manager-uids"].includes(input["owner-uid"]);
  if (!isValidOwner || hasDuplicateManagers || includesOwner) {
    throw new Error("主担当と共同管理者の指定に重複または不正な値があります。");
  }
}

/** 担当と版だけを更新し、作成者、対戦と計算結果は変更しません。 */
export function buildTournamentManagersEdit(
  existing: TournamentBundle, input: TournamentManagersUpdateInput, enabledUids: ReadonlySet<string>, timestamp: () => string,
): TournamentBundle {
  const isValidSelection = enabledUids.has(input["owner-uid"])
    && input["manager-uids"].every((uid) => enabledUids.has(uid));
  if (!isValidSelection) {
    throw new Error("有効な管理者アカウントだけを指定してください。");
  }
  const updatedTournament: TournamentRecord = {
    ...existing.tournament,
    "owner-uid": input["owner-uid"],
    "manager-uids": [...input["manager-uids"]],
    "updated-at": timestamp(),
    revision: existing.tournament.revision + 1,
  };
  return { tournament: updatedTournament, matches: existing.matches };
}

export function buildTournamentBeyEdit(existing: TournamentBundle, tournament: TournamentRecord, timestamp: string): TournamentBundle {
  return {
    tournament: {
      ...tournament,
      "created-by-uid": existing.tournament["created-by-uid"],
      "updated-at": timestamp,
      revision: tournament.revision + 1,
    },
    matches: existing.matches,
  };
}
