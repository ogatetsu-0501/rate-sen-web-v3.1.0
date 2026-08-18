import { useEffect, useMemo, useState } from "react";
import { TOURNAMENT_BEY_COUNT } from "@shared/constants";
import type { BeyDefinition, PartsData, PlayerRecord, TournamentRecord } from "@shared/types";
import { sortPartIds, validateBeyDefinitions } from "@core/parts";
import type { TournamentBundle } from "@workspace/types/workspaceType";

interface BeyRegistrationViewProps {
  players: PlayerRecord[];
  tournaments: TournamentBundle[];
  selectedTournamentId: string;
  partsData: PartsData;
  isBusy: boolean;
  onSelectTournament: (tournamentId: string) => void;
  onSaveTournament: (tournament: TournamentRecord) => Promise<void>;
  onOpenResults: (tournamentId: string) => void;
}

function blankBeys(): BeyDefinition[] {
  return Array.from({ length: TOURNAMENT_BEY_COUNT }, () => ({ parts: [] }));
}

/** 総当たり表生成後、結果入力前に参加者ごとの3ベイを登録します。 */
export function BeyRegistrationView({
  players,
  tournaments,
  selectedTournamentId,
  partsData,
  isBusy,
  onSelectTournament,
  onSaveTournament,
  onOpenResults,
}: BeyRegistrationViewProps) {
  const bundle = tournaments.find((item) => item.tournament["tournament-id"] === selectedTournamentId) ?? null;
  const playersById = useMemo(() => new Map(players.map((player) => [player["management-id"], player])), [players]);
  const categories = useMemo(() => [...partsData.categories]
    .filter((category) => category.enabled)
    .sort((left, right) => left["sort-order"] - right["sort-order"]), [partsData]);
  const [selectedPlayerId, setSelectedPlayerId] = useState("");
  const [beys, setBeys] = useState<BeyDefinition[]>(blankBeys());
  const [categoryByBey, setCategoryByBey] = useState<Record<number, string>>({});
  const [partSearchByBey, setPartSearchByBey] = useState<Record<number, string>>({});
  const [error, setError] = useState("");

  useEffect(() => {
    if (!bundle) {
      setSelectedPlayerId("");
      return;
    }
    const nextPlayerId = bundle.tournament["participant-ids"].includes(selectedPlayerId)
      ? selectedPlayerId
      : bundle.tournament["participant-ids"].at(0) ?? "";
    setSelectedPlayerId(nextPlayerId);
  }, [bundle, selectedPlayerId]);

  useEffect(() => {
    if (!bundle || !selectedPlayerId) {
      setBeys(blankBeys());
      return;
    }
    const registered = bundle.tournament["bey-entries"][selectedPlayerId];
    setBeys(registered ? registered.map((bey) => ({ parts: [...bey.parts] })) : blankBeys());
  }, [bundle, selectedPlayerId]);

  if (!tournaments.length) {
    return <section className="workspace-section"><div className="editor-card"><p className="empty-message">先に大会を作成してください。</p></div></section>;
  }
  if (!bundle) {
    return (
      <section className="workspace-section">
        <label className="wide-select"><span>大会</span><select value="" onChange={(event) => onSelectTournament(event.target.value)}><option value="">選択してください</option>{tournaments.map((item) => <option key={item.tournament["tournament-id"]} value={item.tournament["tournament-id"]}>{item.tournament["held-on"]}｜{item.tournament["tournament-name"]}</option>)}</select></label>
      </section>
    );
  }

  const completedPlayerIds = bundle.tournament["participant-ids"].filter((playerId) => {
    const registered = bundle.tournament["bey-entries"][playerId];
    return registered?.length === TOURNAMENT_BEY_COUNT && registered.every((bey) => !!bey.parts.length);
  });
  const allComplete = completedPlayerIds.length === bundle.tournament["participant-ids"].length;

  function addPart(beyIndex: number) {
    setError("");
    const typeId = categoryByBey[beyIndex] ?? categories.at(0)?.["type-id"] ?? "";
    const search = (partSearchByBey[beyIndex] ?? "").trim();
    const candidates = partsData.parts.filter((part) => part.enabled && part["type-id"] === typeId);
    const selectedPart = candidates.find((part) => part["part-id"] === search || part.name === search);
    if (!selectedPart) {
      setError("種類を選び、候補からパーツを選択してください。");
      return;
    }
    const isUsedInAnyBey = beys.some((bey) => bey.parts.includes(selectedPart["part-id"]));
    if (isUsedInAnyBey) {
      setError(`「${selectedPart.name}」は3ベイ内で重複登録できません。`);
      return;
    }
    const targetBey = beys[beyIndex];
    const partsById = new Map(partsData.parts.map((part) => [part["part-id"], part]));
    const hasSameType = targetBey.parts.some((partId) => partsById.get(partId)?.["type-id"] === selectedPart["type-id"]);
    if (hasSameType) {
      setError(`ベイ${beyIndex + 1}には「${categories.find((category) => category["type-id"] === typeId)?.name ?? typeId}」を複数登録できません。`);
      return;
    }
    setBeys((current) => current.map((bey, index) => index === beyIndex
      ? { parts: sortPartIds(partsData, [...bey.parts, selectedPart["part-id"]]) }
      : bey));
    setPartSearchByBey((current) => ({ ...current, [beyIndex]: "" }));
  }

  function removePart(beyIndex: number, partId: string) {
    setBeys((current) => current.map((bey, index) => index === beyIndex
      ? { parts: bey.parts.filter((candidate) => candidate !== partId) }
      : bey));
  }

  async function saveCurrentPlayer() {
    if (!bundle || !selectedPlayerId) {
      return;
    }
    setError("");
    try {
      validateBeyDefinitions(beys, partsData.parts, TOURNAMENT_BEY_COUNT);
      await onSaveTournament({
        ...bundle.tournament,
        "bey-entries": {
          ...bundle.tournament["bey-entries"],
          [selectedPlayerId]: beys.map((bey) => ({ parts: sortPartIds(partsData, bey.parts) })),
        },
      });
      const currentIndex = bundle.tournament["participant-ids"].indexOf(selectedPlayerId);
      const nextPlayerId = bundle.tournament["participant-ids"].slice(currentIndex + 1).find((playerId) => !bundle.tournament["bey-entries"][playerId]);
      if (nextPlayerId) {
        setSelectedPlayerId(nextPlayerId);
      }
    } catch (caughtError) {
      setError(caughtError instanceof Error ? caughtError.message : "ベイを保存できませんでした。");
    }
  }

  const partsById = new Map(partsData.parts.map((part) => [part["part-id"], part]));
  return (
    <section className="workspace-section" aria-labelledby="beys-title">
      <header className="section-heading">
        <div><p className="section-kicker">BEY ENTRY</p><h2 id="beys-title">採用ベイ登録</h2></div>
        <span className="status-chip">{completedPlayerIds.length}/{bundle.tournament["participant-ids"].length}名完了</span>
      </header>
      <label className="wide-select"><span>大会</span><select value={selectedTournamentId} onChange={(event) => onSelectTournament(event.target.value)}>{tournaments.map((item) => <option key={item.tournament["tournament-id"]} value={item.tournament["tournament-id"]}>{item.tournament["held-on"]}｜{item.tournament["tournament-name"]}</option>)}</select></label>

      <div className="bey-layout">
        <div className="list-panel">
          {bundle.tournament["participant-ids"].map((playerId) => (
            <button className={playerId === selectedPlayerId ? "record-button record-button--selected" : "record-button"} type="button" key={playerId} onClick={() => setSelectedPlayerId(playerId)}>
              <span>{bundle.tournament["bey-entries"][playerId] ? "✓" : "—"}</span>
              <strong>{playersById.get(playerId)?.["player-name"] ?? playerId}</strong>
              <small>{bundle.tournament["bey-entries"][playerId] ? "登録済み" : "未登録"}</small>
            </button>
          ))}
        </div>

        <div className="editor-card">
          <h3>{playersById.get(selectedPlayerId)?.["player-name"] ?? selectedPlayerId}</h3>
          <div className="bey-card-grid">
            {beys.map((bey, beyIndex) => {
              const selectedTypeId = categoryByBey[beyIndex] ?? categories.at(0)?.["type-id"] ?? "";
              const candidates = partsData.parts.filter((part) => part.enabled && part["type-id"] === selectedTypeId);
              const dataListId = `parts-${beyIndex}`;
              return (
                <article className="bey-card" key={beyIndex}>
                  <h4>ベイ{beyIndex + 1}</h4>
                  <div className="bey-parts">
                    {bey.parts.map((partId) => (
                      <button className="part-chip" type="button" key={partId} onClick={() => removePart(beyIndex, partId)} title="クリックで外す">
                        {partsById.get(partId)?.name ?? partId}<small>{partId}</small><span>×</span>
                      </button>
                    ))}
                    {!bey.parts.length && <span className="empty-message">パーツ未登録</span>}
                  </div>
                  <div className="part-picker">
                    <select value={selectedTypeId} onChange={(event) => setCategoryByBey((current) => ({ ...current, [beyIndex]: event.target.value }))}>
                      {categories.map((category) => <option key={category["type-id"]} value={category["type-id"]}>{category.name}</option>)}
                    </select>
                    <input list={dataListId} placeholder="パーツ名を検索" value={partSearchByBey[beyIndex] ?? ""} onChange={(event) => setPartSearchByBey((current) => ({ ...current, [beyIndex]: event.target.value }))} />
                    <datalist id={dataListId}>{candidates.map((part) => <option key={part["part-id"]} value={part.name}>{part["part-id"]}</option>)}</datalist>
                    <button className="secondary-action" type="button" onClick={() => addPart(beyIndex)}>追加</button>
                  </div>
                </article>
              );
            })}
          </div>
          {!!error && <p className="form-error" role="alert">{error}</p>}
          <button className="primary-action" type="button" disabled={isBusy} onClick={() => void saveCurrentPlayer()}>この人の3ベイを保存</button>
        </div>
      </div>

      <div className="workflow-panel">
        <div><strong>結果入力へ進む</strong><span>参加者全員の3ベイ登録が必要です。</span></div>
        <button className="primary-action" type="button" disabled={!allComplete || isBusy} onClick={() => onOpenResults(bundle.tournament["tournament-id"])}>結果入力を開始</button>
      </div>
    </section>
  );
}
