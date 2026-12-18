import { PUBLICATION_UPDATING_MESSAGE } from "@public/lib/personalScopeRevision";
import type { FormEvent } from "react";
import type { User } from "firebase/auth";
import { formErrorMessage } from "@shared/formErrorMessage";
import { PAGE_LABELS } from "@public/constants";
import { PublicFormError } from "@public/components/PublicFormError";
import { PublicLoadingPanel } from "@public/components/PublicLoadingPanel";
import { useMemo, useState } from "react";
import {
  signInWithLoginId,
  signOutCurrentUser,
  userIdFromEmail,
} from "../../lib/firebase";
import { setInitialPasswordForLoginId } from "./initialPassword";
import { isParallelStaticPreview } from "@shared/staticPreview";
import type {
  PersonalResultsViewProps,
} from "./types";
import { PersonalResultsSections } from "./PersonalResultsSections";
import { usePersonalResultsData } from "./usePersonalResultsData";
import "./personal-results.css";

function displayLoginId(user: User): string {
  return user.email ? userIdFromEmail(user.email) : "user";
}

/**
 * 参加大会の非公開データは大会ごとに復号し、旧形式では同じ月の復号結果を共有します。
 * スコアも採用ベイも大会単位のデータから画面上で本人分へ絞り込みます。
 */
export function PersonalResultsView({ firebaseError, publicData, user }: PersonalResultsViewProps) {
  const canSetInitialPassword = !isParallelStaticPreview(import.meta.env.VITE_STATIC_PERSONAL_API_BASE_URL, import.meta.env.VITE_STATIC_PLAYER_AUTH_ENABLED);
  const [loginId, setLoginId] = useState("");
  const [password, setPassword] = useState("");
  const [isSigningIn, setIsSigningIn] = useState(false);
  const [loginError, setLoginError] = useState("");
  const [isInitialPasswordMode, setIsInitialPasswordMode] = useState(false);
  const [initialPassword, setInitialPassword] = useState("");
  const [initialPasswordConfirmation, setInitialPasswordConfirmation] = useState("");
  const [isSettingInitialPassword, setIsSettingInitialPassword] = useState(false);
  const [initialPasswordError, setInitialPasswordError] = useState("");

  const playerNames = useMemo(() => new Map(
    publicData.players.players.map((player) => [player["player-id"], player["public-name"]]),
  ), [publicData.players.players]);
  const partNames = useMemo(() => new Map(
    publicData.parts.parts.map((part) => [part["part-id"], part.name]),
  ), [publicData.parts.parts]);

  const {
    linkedPlayers,
    selectedPlayerId,
    setSelectedPlayerId,
    personalData,
    role,
    isLoading, isPublicationUpdating,
    loadError,
  } = usePersonalResultsData(isSettingInitialPassword ? null : user, publicData.tournaments.tournaments, publicData.tournaments["publish-revision"]);

  const isAdmin = !!role;

  async function handleSignIn(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setLoginError("");
    setIsSigningIn(true);

    try {
      await signInWithLoginId(loginId.trim(), password);
      setPassword("");
    } catch {
      setLoginError(
        canSetInitialPassword
          ? "認証できませんでした。IDまたはパスワードを確認してください。パスワード未設定の場合は初回パスワード設定を利用してください。"
          : "認証できませんでした。IDまたはパスワードを確認してください。初回設定は正式サイトで行ってください。",
      );
    } finally {
      setIsSigningIn(false);
    }
  }

  async function handleInitialPassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setInitialPasswordError("");
    if (!canSetInitialPassword) return;

    if (initialPassword !== initialPasswordConfirmation) {
      setInitialPasswordError("パスワード確認が一致していません。");
      return;
    }

    setIsSettingInitialPassword(true);
    try {
      await setInitialPasswordForLoginId(loginId.trim(), initialPassword);
      setIsInitialPasswordMode(false);
      setPassword("");
      setInitialPassword("");
      setInitialPasswordConfirmation("");
    } catch (caughtError) {
      setInitialPasswordError(formErrorMessage(caughtError, "初回パスワードを設定できませんでした。"));
    } finally {
      setIsSettingInitialPassword(false);
    }
  }

  // Auth作成直後はまだ認証紐付けが確定していないため、初回設定画面を維持します。
  if (!user || isSettingInitialPassword) {
    return (
      <section className="page-section" aria-labelledby="personal-title">
        <header className="page-heading">
          <div>
            <p className="eyebrow">MEMBER LOGIN</p>
            <h1 id="personal-title">{isInitialPasswordMode ? "初回パスワード設定" : "ログイン"}</h1>
          </div>
          <p className="page-lead">
            {isInitialPasswordMode
              ? "運営から受け取ったログインIDに、自分で最初のパスワードを設定します。設定途中で中断した場合も再試行できます。"
              : "登録済みのログインIDで、自分の対戦結果と採用ベイの記録を確認できます。"}
          </p>
        </header>
        <div className="data-panel login-panel">
          {isInitialPasswordMode ? (
            <form className="login-form" onSubmit={handleInitialPassword}>
              {/* 初回設定と通常ログインで同じユーザーID項目を識別します。 */}
              <label>
                <span>ログインID</span>
                <input
                  id="initial-login-id"
                  name="username"
                  type="text"
                  value={loginId}
                  autoComplete="username"
                  onChange={(event) => setLoginId(event.target.value)}
                />
              </label>
              <label>
                <span>新しいパスワード</span>
                <input
                  id="new-password"
                  name="new-password"
                  type="password"
                  value={initialPassword}
                  autoComplete="new-password"
                  onChange={(event) => setInitialPassword(event.target.value)}
                />
              </label>
              <label>
                <span>新しいパスワード確認</span>
                <input
                  id="confirm-new-password"
                  name="confirm-new-password"
                  type="password"
                  value={initialPasswordConfirmation}
                  autoComplete="new-password"
                  onChange={(event) => setInitialPasswordConfirmation(event.target.value)}
                />
              </label>
              <p className="login-mode-note">
                ログインIDだけ発行済みの方、または初回設定が中断した方が対象です。再試行時は前回と同じパスワードを入力してください。
              </p>
              {!!firebaseError && <p className="form-error">{firebaseError}</p>}
              <PublicFormError message={initialPasswordError} />
              <button
                className="primary-button"
                type="submit"
                disabled={
                  isSettingInitialPassword
                  || !loginId
                  || !initialPassword
                  || !initialPasswordConfirmation
                }
              >
                {isSettingInitialPassword ? "設定中…" : "パスワードを設定してログイン"}
              </button>
              <button
                className="secondary-button"
                type="button"
                disabled={isSettingInitialPassword}
                onClick={() => {
                  setIsInitialPasswordMode(false);
                  setInitialPassword("");
                  setInitialPasswordConfirmation("");
                  setInitialPasswordError("");
                }}
              >
                通常ログインへ戻る
              </button>
            </form>
          ) : (
            <form className="login-form" onSubmit={handleSignIn}>
              {/* ログイン情報の自動入力を安定させるため、識別子とautocompleteを明示します。 */}
              <label>
                <span>ログインID</span>
                <input
                  id="login-id"
                  name="username"
                  type="text"
                  value={loginId}
                  autoComplete="username"
                  onChange={(event) => setLoginId(event.target.value)}
                />
              </label>
              <label>
                <span>パスワード</span>
                <input
                  id="current-password"
                  name="password"
                  type="password"
                  value={password}
                  autoComplete="current-password"
                  onChange={(event) => setPassword(event.target.value)}
                />
              </label>
              {!!firebaseError && <p className="form-error">{firebaseError}</p>}
              <PublicFormError message={loginError} />
              <button className="primary-button" type="submit" disabled={isSigningIn || !loginId || !password}>{isSigningIn ? "ログイン中…" : "ログイン"}</button>
              {canSetInitialPassword ? (
                <button
                  className="secondary-button"
                  type="button"
                  onClick={() => {
                    setIsInitialPasswordMode(true);
                    setLoginError("");
                    setPassword("");
                  }}
                >
                  パスワード未設定の方はこちら
                </button>
              ) : <p className="login-mode-note">初回パスワード設定は正式サイトで行ってください。</p>}
            </form>
          )}
        </div>
      </section>
    );
  }

  return (
    <section className="page-section" aria-labelledby="personal-title">
      <header className="page-heading personal-heading">
        <div>
          <p className="eyebrow">{isAdmin ? "ADMIN PLAYER VIEW" : "MY PAGE"}</p>
          <h1 id="personal-title">{isAdmin ? "個人戦績" : PAGE_LABELS["personal-results"]}</h1>
          <p className="signed-in-user">{displayLoginId(user)} としてログイン中</p>
          {isAdmin && (
            <p className="personal-admin-view-note">
              <strong>管理者閲覧モード</strong>
              <span>{role === "admin"
                ? "担当する公開大会の参加選手について、担当大会の戦績を閲覧できます。"
                : "全プレイヤーの個人戦績を閲覧できます。"}本人としてログインする機能ではありません。</span>
            </p>
          )}
          {!!linkedPlayers.length && (
            <label className="personal-player-switcher">
              <span>{isAdmin ? "閲覧するプレイヤー" : "ブレーダーネーム"}</span>
              <select
                value={selectedPlayerId}
                disabled={linkedPlayers.length === 1 || isLoading}
                onChange={(event) => setSelectedPlayerId(event.target.value)}
              >
                {linkedPlayers.map((player) => (
                  <option key={player["management-id"]} value={player["management-id"]}>
                    {isAdmin ? `${player["player-name"]}（${player["management-id"]}）` : player["player-name"]}
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>
        <button className="secondary-button" type="button" onClick={() => void signOutCurrentUser()}>ログアウト</button>
      </header>

      {isLoading && <PublicLoadingPanel message={isPublicationUpdating ? PUBLICATION_UPDATING_MESSAGE : "月別戦績データを読み込んでいます…"} />}
      <PublicFormError message={loadError} />

      {personalData && !isLoading && (
        <PersonalResultsSections data={personalData} playerNames={playerNames} partNames={partNames} />
      )}
    </section>
  );
}
