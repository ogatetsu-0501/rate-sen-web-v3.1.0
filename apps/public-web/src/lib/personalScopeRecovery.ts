import type { User } from "firebase/auth";
import type { PublicTournamentIndexEntry } from "@shared/types";
import { fetchRequiredPublishedJson } from "@shared/publishedDataFetch";
import { isPublishedRevisionNumber } from "@shared/publicationRevision.mjs";
import { loadPersonalScope } from "./personalScope";
import { PersonalScopeRevisionError } from "./personalScopeRevision";
import { parsePublicTournamentIndex } from "./publicDataValidation";

const DELAYS_MS = [500, 1500, 3500, 6500];

function pause(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    signal.throwIfAborted();
    const abort = () => {
      clearTimeout(timer);
      reject(signal.reason);
    };
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", abort);
      resolve();
    }, ms);
    signal.addEventListener("abort", abort, { once: true });
  });
}

/** 公開一覧と認可範囲は同じ版だけ使う。失敗した版から表示を作らない。 */
export async function loadPersonalScopeWithRecovery(
  user: User, tournaments: PublicTournamentIndexEntry[], revision: number | undefined,
  viewSignal: AbortSignal, onUpdating: () => void,
) {
  try {
    return import.meta.env.VITE_STATIC_PERSONAL_API_BASE_URL?.trim()
      ? await loadPersonalScope(user, tournaments, revision, viewSignal)
      : await loadPersonalScope(user, tournaments, revision);
  } catch (error) {
    if (!(error instanceof PersonalScopeRevisionError)) throw error;
    viewSignal.throwIfAborted();
    onUpdating();
    const signal = AbortSignal.any([viewSignal, AbortSignal.timeout(15_000)]);
    try {
      let newestRevision = revision ?? 0;
      for (const delay of DELAYS_MS) {
        await pause(delay, signal);
        const index = parsePublicTournamentIndex(await fetchRequiredPublishedJson(
          import.meta.env.VITE_DATA_SITE_BASE_URL, "/data/tournaments/index.json", "公開大会一覧", signal,
        ));
        const observed = index["publish-revision"];
        if (!isPublishedRevisionNumber(observed) || observed < newestRevision) continue;
        newestRevision = observed;
        try {
          return await loadPersonalScope(user, index.tournaments, observed, signal);
        } catch (retryError) {
          if (!(retryError instanceof PersonalScopeRevisionError)) throw retryError;
        }
      }
    } catch (retryError) {
      viewSignal.throwIfAborted();
      if (!signal.aborted) throw retryError;
    }
    throw new Error("公開情報の反映を確認できませんでした。少し時間をおいて再読み込みしてください。");
  }
}
