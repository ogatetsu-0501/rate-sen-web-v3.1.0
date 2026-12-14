import { validatePlayer } from "@core/validation";
import type { PendingLoginCredential, PlayerRecord } from "@shared/types";

const MIN_PASSWORD_LENGTH = 6;

interface PlayerDraftInput {
  draft: PlayerRecord;
  createLoginAccount: boolean;
  password: string;
  passwordConfirmation: string;
  timestamp: PlayerRecord["updated-at"];
}

interface PlayerDraftResult {
  player: PlayerRecord;
  credential: PendingLoginCredential | null;
}

/** 保存前の入力を正規化・検証する。書き込みや画面更新は行わない。 */
export function preparePlayerDraft({
  draft, createLoginAccount, password, passwordConfirmation, timestamp,
}: PlayerDraftInput): PlayerDraftResult {
  const hasIssuedAccount = !!draft["firebase-uid"];
  const player: PlayerRecord = {
    ...draft,
    "player-name": draft["player-name"].trim(),
    "login-id": createLoginAccount || hasIssuedAccount ? draft["login-id"].trim() : "",
    "updated-at": timestamp,
  };
  validatePlayer(player);

  const needsNewLogin = createLoginAccount && !hasIssuedAccount;
  const hasInitialPassword = !!password || !!passwordConfirmation;
  if (!needsNewLogin || !hasInitialPassword) {
    return { player, credential: null };
  }
  if (password.length < MIN_PASSWORD_LENGTH) {
    throw new Error(`パスワードは${MIN_PASSWORD_LENGTH}文字以上で入力してください。`);
  }
  if (password !== passwordConfirmation) {
    throw new Error("パスワード確認が一致していません。");
  }
  return {
    player,
    credential: { "player-id": player["management-id"], "login-id": player["login-id"], password },
  };
}
