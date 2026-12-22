import { memo } from "react";
import { PRELIMINARY_GROUPS } from "@shared/constants";
import type { PlayerRecord, PreliminaryGroupName, TournamentRecord } from "@shared/types";
import { tournamentFormatOf } from "@core/bracket";
import { hasCustomFinalsAdvanceCounts } from "@core/finalsSettings";
import { buildTournamentBracketTemplate } from "@workspace/features/export/tournamentBracket";
import { participantSlotLabel, preliminaryLeagueDisplayName } from "@shared/preliminary";

interface TournamentTransferGuideProps {
  tournament: TournamentRecord;
  players: PlayerRecord[];
}

interface FinalsTransferSlot {
  position: string;
  qualifier: string;
}

function playerLabel(playersById: Map<string, PlayerRecord>, playerId: string): string {
  const player = playersById.get(playerId);
  return player ? `${player["management-id"]}｜${player["player-name"]}` : playerId;
}

function qualifierPlayerId(tournament: TournamentRecord, qualifier: string): string | null {
  if (qualifier === "BYE") {
    return null;
  }
  const matched = /^([ABC])(\d+)$/.exec(qualifier);
  if (!matched) {
    return null;
  }
  const groupName = matched[1] as PreliminaryGroupName;
  const rankIndex = Number(matched[2]) - 1;
  return tournament["confirmed-preliminary-rankings"][groupName]?.[rankIndex] ?? null;
}

function eightPlayerTransferSlots(leagueCount: number): FinalsTransferSlot[] {
  if (leagueCount === 1) {
    return [
      { position: "左上外", qualifier: "A1" },
      { position: "左上内", qualifier: "BYE" },
      { position: "左下外", qualifier: "A4" },
      { position: "左下内", qualifier: "BYE" },
      { position: "右上外", qualifier: "A3" },
      { position: "右上内", qualifier: "BYE" },
      { position: "右下外", qualifier: "A2" },
      { position: "右下内", qualifier: "BYE" },
    ];
  }
  return [
    { position: "左上外", qualifier: "A1" },
    { position: "左上内", qualifier: "B3" },
    { position: "左下外", qualifier: "A4" },
    { position: "左下内", qualifier: "A5" },
    { position: "右上外", qualifier: "A3" },
    { position: "右上内", qualifier: "B1" },
    { position: "右下外", qualifier: "A2" },
    { position: "右下内", qualifier: "B2" },
  ];
}

function threeLeagueTransferSlots(): FinalsTransferSlot[] {
  return [
    { position: "左上1", qualifier: "B3" },
    { position: "左上2", qualifier: "C3" },
    { position: "左中央", qualifier: "A1" },
    { position: "左下中央", qualifier: "A4" },
    { position: "左下2", qualifier: "B1" },
    { position: "左下1", qualifier: "A6" },
    { position: "右上1", qualifier: "A5" },
    { position: "右上2", qualifier: "C1" },
    { position: "右中央", qualifier: "A3" },
    { position: "右下中央", qualifier: "A2" },
    { position: "右下2", qualifier: "C2" },
    { position: "右下1", qualifier: "B2" },
  ];
}

function finalsTransferSlots(tournament: TournamentRecord): FinalsTransferSlot[] {
  // 独自の進出数では印刷用トーナメント表と同じシード順を転記します。
  if (hasCustomFinalsAdvanceCounts(tournament)) {
    const template = buildTournamentBracketTemplate(tournament);
    const firstRound = template?.rounds.at(0);
    return (firstRound?.matches ?? []).flatMap((match, index) => {
      return match.slots.map((qualifier, slotIndex) => ({
        position: `第1ラウンド ${index + 1}試合 ${slotIndex + 1}枠`,
        qualifier,
      }));
    });
  }
  if (tournament["finals-advance-mode"] !== "standard") {
    return [];
  }
  const leagueCount = tournament["preliminary-league-count"];
  return leagueCount <= 2
    ? eightPlayerTransferSlots(leagueCount)
    : threeLeagueTransferSlots();
}

/** 紙へ転記するためのリーグ枠と決勝枠を管理者画面に表示します。 */
export const TournamentTransferGuide = memo(function TournamentTransferGuide({
  tournament, players,
}: TournamentTransferGuideProps) {
  const format = tournamentFormatOf(tournament);
  if (format === "tournament-only") {
    const seedSlots = tournament["tournament-seed-slots"];
    if (!seedSlots) return null;
    const playersById = new Map(players.map((player) => [player["management-id"], player]));
    const groups = [seedSlots.slice(0, seedSlots.length / 2), seedSlots.slice(seedSlots.length / 2)];
    return (
      <fieldset className="group-assignment-fieldset">
        <legend>紙への転記ガイド</legend>
        <p className="field-note">
          {seedSlots.length === 32
            ? "帳票出力の32人用紙へ、番号順に配置を転記してください。"
            : "トーナメント表の左・右それぞれ上から順に配置を転記してください。"}
          BYEは不戦勝の空き枠です。
        </p>
        <div className="group-assignment-grid">
          {groups.map((group, groupIndex) => (
            <article key={groupIndex} className="group-assignment-card">
              <h4>{groupIndex === 0 ? "左" : "右"}の山（上から）</h4>
              <ol>
                {group.map((id, index) => {
                  const position = groupIndex * seedSlots.length / 2 + index + 1;
                  return <li key={position}><strong>{position}枠</strong><span> → {id === null ? "BYE" : playerLabel(playersById, id)}</span></li>;
                })}
              </ol>
            </article>
          ))}
        </div>
      </fieldset>
    );
  }
  const playersById = new Map(players.map((player) => [player["management-id"], player]));
  const hasFinals = format === "league-and-tournament";
  const isPreliminaryFinalized = !!tournament["preliminary-finalized-at"];
  const finalsSlots = hasFinals ? finalsTransferSlots(tournament) : [];

  return (
    <fieldset className="group-assignment-fieldset">
      <legend>紙への転記ガイド</legend>
      <p className="field-note">
        印刷済みの総当たり表・トーナメント表へ、この画面の配置を転記してください。
      </p>

      <div className="group-assignment-grid">
        {PRELIMINARY_GROUPS.map((groupName) => {
          const playerIds = tournament["preliminary-groups"][groupName] ?? [];
          if (!playerIds.length) {
            return null;
          }
          return (
            <article className="group-assignment-card" key={`transfer-${groupName}`}>
              <h4>{preliminaryLeagueDisplayName(tournament["preliminary-league-count"], groupName)}</h4>
              <ol>
                {playerIds.map((playerId, index) => (
                  <li key={playerId}>
                    <strong>{participantSlotLabel(index)}</strong>
                    <span> → {playerLabel(playersById, playerId)}</span>
                  </li>
                ))}
              </ol>
            </article>
          );
        })}
      </div>

      {hasFinals && (
        <div className="group-assignment-card">
          <h4>決勝トーナメントへの転記</h4>
          {!isPreliminaryFinalized && (
            <p className="field-note">予選順位確定後、各進出枠に入る選手名をここへ表示します。</p>
          )}
          {!!finalsSlots.length && (
            <ol>
              {finalsSlots.map((slot) => {
                const playerId = qualifierPlayerId(tournament, slot.qualifier);
                let resolvedName = "予選順位確定後";
                if (slot.qualifier === "BYE") resolvedName = "BYE";
                else if (playerId) resolvedName = playerLabel(playersById, playerId);
                else if (isPreliminaryFinalized) resolvedName = "BYE";
                return (
                  <li key={`${slot.position}-${slot.qualifier}`}>
                    <strong>{slot.position}</strong>
                    <span>｜{slot.qualifier} → {resolvedName}</span>
                  </li>
                );
              })}
            </ol>
          )}
        </div>
      )}
    </fieldset>
  );
});
