import { formErrorMessage } from "@workspace/lib/formErrorMessage";
import { WorkspaceFormError } from "@workspace/components/WorkspaceFormError";
import { useEffect, useMemo, useRef, useState } from "react";
import { TOURNAMENT_BEY_COUNT } from "@shared/constants";
import { beyEntryGroups } from "./beyEntryOrder";
import type { BeyDefinition, PartsData, PlayerRecord, TournamentRecord } from "@shared/types";
import { canDuplicatePartAcrossBeys, sortPartIds, validateBeyDefinitions } from "@core/parts";
import { canAddPartToBey, isCompleteBeyAssembly } from "@core/beyAssembly";
import type { TournamentBundle } from "@workspace/types/workspaceType";

interface BeyRegistrationViewProps {
  players: PlayerRecord[];
  tournaments: TournamentBundle[];
  selectedTournamentId: string;
  partsData: PartsData;
  isBusy: boolean;
  integrated?: boolean;
  canEditTournament?: (tournament: TournamentRecord) => boolean;
  onSelectTournament: (tournamentId: string) => void;
  onSaveTournament: (tournament: TournamentRecord) => Promise<void>;
  onOpenResults: (tournamentId: string) => void;
}

const ALL_PART_TYPES = "all-parts";

function blankBeys(): BeyDefinition[] {
  return Array.from({ length: TOURNAMENT_BEY_COUNT }, () => ({ parts: [] }));
}

/** 大会参加者ごとの3ベイを登録します。大会結果の入力・確定後でも登録できます。 */
export function BeyRegistrationView({
  players,
  tournaments,
  selectedTournamentId,
  partsData,
  isBusy,
  canEditTournament,
  onSelectTournament,
  onSaveTournament,
  onOpenResults,
  integrated = false,
}: BeyRegistrationViewProps) {
  const bundle = tournaments.find((item) => item.tournament["tournament-id"] === selectedTournamentId) ?? null;
  const isEditable = !bundle || !canEditTournament || canEditTournament(bundle.tournament);
  const playersById = useMemo(() => new Map(players.map((player) => [player["management-id"], player])), [players]);
  const categories = useMemo(() => partsData.categories
    .filter((category) => category.enabled)
    .sort((left, right) => left["sort-order"] - right["sort-order"]), [partsData]);
  // Cloudflare版は結果入力の帳票順（上位リーグ・参加者枠順）を使用します。
  const entryGroups = useMemo(() => {
    if (!bundle) return [];
    return beyEntryGroups(bundle.tournament, integrated);
  }, [bundle, integrated]);
  const orderedPlayerIds = useMemo(() => entryGroups.flatMap(group => group.playerIds), [entryGroups]);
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
    const nextPlayerId = orderedPlayerIds.includes(selectedPlayerId)
      ? selectedPlayerId
      : orderedPlayerIds.at(0) ?? "";
    setSelectedPlayerId(nextPlayerId);
  }, [bundle, orderedPlayerIds, selectedPlayerId]);

  const sourceTournamentId = bundle?.tournament["tournament-id"] ?? "";
  const registeredBeys = selectedPlayerId ? bundle?.tournament["bey-entries"][selectedPlayerId] : undefined;
  const loadedBeySource = useRef<{ tournamentId: string; playerId: string; contents: string } | null>(null);

  useEffect(() => {
    // 大会全体が更新されても、同じ選手のベイ構成が変わらなければ入力途中の内容は維持します。
    const contents = JSON.stringify(registeredBeys?.map((bey) => bey.parts) ?? null);
    const previous = loadedBeySource.current;
    if (previous?.tournamentId === sourceTournamentId && previous.playerId === selectedPlayerId
      && previous.contents === contents) {
      return;
    }
    loadedBeySource.current = { tournamentId: sourceTournamentId, playerId: selectedPlayerId, contents };
    setBeys(registeredBeys ? registeredBeys.map((bey) => ({ parts: [...bey.parts] })) : blankBeys());
    setCategoryByBey({});
    setPartSearchByBey({});
  }, [sourceTournamentId, selectedPlayerId, registeredBeys]);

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

  // ベイ情報を取得しない大会では、登録UIを出さず結果入力だけを利用できます。
  if (bundle.tournament["collect-bey-data"] === false) {
    return (
      <section className="workspace-section" aria-label="採用ベイ登録">
        <div className="editor-card">
          <h2>この大会はベイデータを収集しません</h2>
          <p>大会作成時にベイのデータ収集がOFFに設定されています。対戦結果とレートの記録は通常どおり行えます。</p>
          {!integrated && <button type="button" className="primary-action" onClick={() => onOpenResults(selectedTournamentId)}>
            結果入力へ進む
          </button>}
        </div>
      </section>
    );
  }

  const completedPlayerIds = bundle.tournament["participant-ids"].filter((playerId) => {
    const registered = bundle.tournament["bey-entries"][playerId];
    return registered?.length === TOURNAMENT_BEY_COUNT
      && registered.every((bey) => isCompleteBeyAssembly(bey, partsData.parts));
  });
  function addPart(beyIndex: number) {
    setError("");
    const selectedTypeId = categoryByBey[beyIndex] ?? ALL_PART_TYPES;
    const search = (partSearchByBey[beyIndex] ?? "").trim();
    const hasTypeFilter = selectedTypeId !== ALL_PART_TYPES;
    const candidates = partsData.parts.filter((part) => {
      return part.enabled && (!hasTypeFilter || part["type-id"] === selectedTypeId);
    });
    const selectedPart = candidates.find((part) => part["part-id"] === search || part.name === search);
    if (!selectedPart) {
      setError("候補からパーツを選択してください。");
      return;
    }
    const isUsedInAnyBey = beys.some((bey) => bey.parts.includes(selectedPart["part-id"]));
    if (isUsedInAnyBey && !canDuplicatePartAcrossBeys(selectedPart)) {
      setError(`「${selectedPart.name}」は3ベイ内で重複登録できません。`);
      return;
    }
    const targetBey = beys[beyIndex];
    // 同じ役割の二重登録や異なるブレードセットの混在を未然に防ぎます。
    const canAddPart = canAddPartToBey(targetBey, selectedPart, partsData.parts);
    if (!canAddPart) {
      setError(`ベイ${beyIndex + 1}に「${selectedPart.name}」は組み合わせられません。`);
      return;
    }
    setBeys((current) => current.map((bey, index) => index === beyIndex
      ? { parts: sortPartIds(partsData, [...bey.parts, selectedPart["part-id"]]) }
      : bey));
    // 追加後は次のパーツを全種類から探せるよう、「すべて」へ戻します。
    setCategoryByBey((current) => ({ ...current, [beyIndex]: ALL_PART_TYPES }));
    setPartSearchByBey((current) => ({ ...current, [beyIndex]: "" }));
  }

  function updatePartSearch(beyIndex: number, nextSearch: string) {
    // datalistの候補を選んだ時は、パーツ名から種類を特定して絞り込み欄にも反映します。
    setPartSearchByBey((current) => ({ ...current, [beyIndex]: nextSearch }));
    const normalizedSearch = nextSearch.trim();
    const selectedPart = partsData.parts.find((part) => {
      const isSearchMatch = part.name === normalizedSearch || part["part-id"] === normalizedSearch;
      return part.enabled && isSearchMatch;
    });
    if (!selectedPart) {
      return;
    }
    setCategoryByBey((current) => ({
      ...current,
      [beyIndex]: selectedPart["type-id"],
    }));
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
      // 旧大会データは読み取り可能のまま、新規保存時にのみ完全な構成を要求します。
      for (const [index, bey] of beys.entries()) {
        if (!isCompleteBeyAssembly(bey, partsData.parts)) {
          throw new Error(`ベイ${index + 1}はブレード・ラチェット・ビットの構成を完成させてください。`);
        }
      }
      await onSaveTournament({
        ...bundle.tournament,
        "bey-entries": {
          ...bundle.tournament["bey-entries"],
          [selectedPlayerId]: beys.map((bey) => ({ parts: sortPartIds(partsData, bey.parts) })),
        },
      });
      // 保存後は表示中の帳票順に従い、次リーグにも連続して進みます。
      const currentIndex = orderedPlayerIds.indexOf(selectedPlayerId);
      const nextPlayerId = orderedPlayerIds.at(currentIndex + 1);
      if (nextPlayerId) {
        setSelectedPlayerId(nextPlayerId);
      }
    } catch (caughtError) {
      setError(formErrorMessage(caughtError, "ベイを保存できませんでした。"));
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

      {!isEditable && <p className="field-note">この大会の採用ベイは閲覧専用です。</p>}
      <div className="bey-layout">
        <div className="list-panel">
          {entryGroups.map(group => (
            <div key={group.key}>
              {!!group.label && <h4>{group.label}</h4>}
              {group.playerIds.map((playerId, index) => (
                <button className={playerId === selectedPlayerId ? "record-button record-button--selected" : "record-button"}
                  type="button" key={playerId} disabled={isBusy} onClick={() => setSelectedPlayerId(playerId)}>
                  <span>{integrated && group.label ? `${index + 1}｜` : ""}{bundle.tournament["bey-entries"][playerId] ? "✓" : "—"}</span>
                  <strong>{playersById.get(playerId)?.["player-name"] ?? playerId}</strong>
                  <small>{bundle.tournament["bey-entries"][playerId] ? "登録済み" : "未登録"}</small>
                </button>
              ))}
            </div>
          ))}
        </div>

        <div className="editor-card">
          <h3>{playersById.get(selectedPlayerId)?.["player-name"] ?? selectedPlayerId}</h3>
          <div className="bey-card-grid">
            {beys.map((bey, beyIndex) => {
              const selectedTypeId = categoryByBey[beyIndex] ?? ALL_PART_TYPES;
              const hasTypeFilter = selectedTypeId !== ALL_PART_TYPES;
              const candidates = partsData.parts.filter((part) => {
                return part.enabled
                  && (!hasTypeFilter || part["type-id"] === selectedTypeId)
                  && canAddPartToBey(bey, part, partsData.parts);
              });
              const dataListId = `parts-${beyIndex}`;
              return (
                <article className="bey-card" key={beyIndex}>
                  <h4>ベイ{beyIndex + 1}</h4>
                  <div className="bey-parts">
                    {bey.parts.map((partId) => (
                      <button className="part-chip" type="button" key={partId} disabled={!isEditable} onClick={() => removePart(beyIndex, partId)} title="クリックで外す">
                        {partsById.get(partId)?.name ?? partId}<small>{partId}</small><span>×</span>
                      </button>
                    ))}
                    {!bey.parts.length && <span className="empty-message">パーツ未登録</span>}
                  </div>
                  <div className="part-picker">
                    <select
                      aria-label={`ベイ${beyIndex + 1}のパーツ種類`}
                      value={selectedTypeId}
                      onChange={(event) => setCategoryByBey((current) => ({ ...current, [beyIndex]: event.target.value }))}
                    >
                      <option value={ALL_PART_TYPES}>すべて</option>
                      {categories.map((category) => <option key={category["type-id"]} value={category["type-id"]}>{category.name}</option>)}
                    </select>
                    <input
                      aria-label={`ベイ${beyIndex + 1}のパーツ名`}
                      list={dataListId}
                      placeholder="パーツ名を検索"
                      value={partSearchByBey[beyIndex] ?? ""}
                      onChange={(event) => updatePartSearch(beyIndex, event.target.value)}
                    />
                    <datalist id={dataListId}>
                      {candidates.map((part) => (
                        <option key={part["part-id"]} value={part.name}>
                          {part["part-id"]}
                        </option>
                      ))}
                    </datalist>
                    <button className="secondary-action" type="button" disabled={!isEditable} onClick={() => addPart(beyIndex)}>追加</button>
                  </div>
                </article>
              );
            })}
          </div>
          {<WorkspaceFormError message={error} />}
          <button className="primary-action" type="button" disabled={isBusy || !isEditable} onClick={() => void saveCurrentPlayer()}>この人の3ベイを保存</button>
        </div>
      </div>

      {!integrated && <div className="workflow-panel">
        <div><strong>結果入力へ進む</strong><span>ベイ未登録でも結果入力できます。採用ベイは後から登録できます。</span></div>
        <button className="primary-action" type="button" disabled={isBusy} onClick={() => onOpenResults(bundle.tournament["tournament-id"])}>結果入力を開始</button>
      </div>}
    </section>
  );
}
