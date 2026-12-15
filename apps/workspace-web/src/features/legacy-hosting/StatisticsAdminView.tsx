import { MIN_STATISTICS_TOP_LIMIT, MAX_STATISTICS_TOP_LIMIT } from "@shared/statistics-input.mjs";
import { useEffect, useState } from "react";
import { WorkspaceFormError } from "@workspace/components/WorkspaceFormError";
import { formErrorMessage } from "@shared/formErrorMessage";
import type { StatisticsTopNSettings } from "@shared/types";
import type { StatisticsDraftState } from "@workspace/features/statistics/types";
import { DEFAULT_STATISTICS_SETTINGS } from "@workspace/features/statistics/statisticsStore";

interface StatisticsAdminViewProps {
  draft: StatisticsDraftState | null;
  currentSourceKey: string;
  isBusy: boolean;
  onGenerate: (settings: StatisticsTopNSettings) => void | Promise<void>;
}

function normalizeLimit(value: string): number {
  const numeric = Number.parseInt(value, 10);
  return Number.isFinite(numeric) ? Math.min(MAX_STATISTICS_TOP_LIMIT, Math.max(MIN_STATISTICS_TOP_LIMIT, numeric)) : 10;
}

/** 公開用の集計済み統計JSONだけを生成し、生の採用ベイや試合結果は公開しません。 */
export function StatisticsAdminView({
  draft,
  currentSourceKey,
  isBusy,
  onGenerate,
}: StatisticsAdminViewProps) {
  const [settings, setSettings] = useState<StatisticsTopNSettings>(draft?.data.settings ?? DEFAULT_STATISTICS_SETTINGS);
  const [error, setError] = useState("");
  const [isGenerating, setIsGenerating] = useState(false);
  const isCurrent = !!draft && draft["source-key"] === currentSourceKey;
  let draftStatus = "未生成";
  if (isCurrent) draftStatus = "現在の大会・パーツに一致";
  else if (draft) draftStatus = "大会・ベイ・結果・パーツ更新あり";

  useEffect(() => {
    if (draft) {
      setSettings(draft.data.settings);
    }
  }, [draft]);

  function updateSetting(key: keyof StatisticsTopNSettings, value: string) {
    setSettings((current) => ({ ...current, [key]: normalizeLimit(value) }));
  }

  async function generate() {
    if (isBusy || isGenerating) return;
    setError("");
    setIsGenerating(true);
    try {
      await onGenerate(settings);
    } catch (caught) {
      // 開始前の拒否はこの欄に表示する。計算後の案内は既存の管理画面側で扱う。
      setError(formErrorMessage(caught, "統計データの生成を開始できませんでした。"));
    } finally {
      setIsGenerating(false);
    }
  }

  return (
    <section className="workspace-section" aria-labelledby="statistics-admin-title">
      <header className="section-heading">
        <div>
          <p className="section-kicker">PUBLIC STATISTICS</p>
          <h2 id="statistics-admin-title">統計</h2>
        </div>
        <span className="status-chip">{isCurrent ? "生成済み" : "再生成が必要"}</span>
      </header>

      <div className="editor-card statistics-generation-card">
        <div>
          <h3>公開用統計データを生成</h3>
          <p className="field-note">
            端末内の確定大会・採用ベイ・試合結果をこの画面内で集計し、個人IDや生データを含まない集計済みJSONを作ります。
            元の月別大会データはこれまで通り暗号化したままです。
          </p>
        </div>

        <div className="statistics-limit-grid">
          <label>
            <span>大会別 カスタム表示件数</span>
            <input
              type="number"
              min={MIN_STATISTICS_TOP_LIMIT}
              max={MAX_STATISTICS_TOP_LIMIT}
              value={settings.tournament}
              onChange={(event) => updateSetting("tournament", event.target.value)}
            />
          </label>
          <label>
            <span>月別 カスタム表示件数</span>
            <input
              type="number"
              min={MIN_STATISTICS_TOP_LIMIT}
              max={MAX_STATISTICS_TOP_LIMIT}
              value={settings.month}
              onChange={(event) => updateSetting("month", event.target.value)}
            />
          </label>
          <label>
            <span>累計 カスタム表示件数</span>
            <input
              type="number"
              min={MIN_STATISTICS_TOP_LIMIT}
              max={MAX_STATISTICS_TOP_LIMIT}
              value={settings.cumulative}
              onChange={(event) => updateSetting("cumulative", event.target.value)}
            />
          </label>
        </div>

        <dl className="publish-summary">
          <div><dt>状態</dt><dd>{draftStatus}</dd></div>
          <div><dt>生成日時</dt><dd>{draft?.data["generated-at"] || "—"}</dd></div>
          <div><dt>大会別</dt><dd>{draft?.data.tournaments.length ?? 0}件</dd></div>
          <div><dt>月別</dt><dd>{draft?.data.months.length ?? 0}件</dd></div>
        </dl>

        <button
          className="primary-action"
          type="button"
          disabled={isBusy || isGenerating}
          onClick={() => void generate()}
        >
          統計データを生成
        </button>
        <WorkspaceFormError message={error} />
        <p className="field-note">生成後、「公開」からHostingへ反映すると一般ユーザーの統計ページで閲覧できます。</p>
      </div>
    </section>
  );
}
