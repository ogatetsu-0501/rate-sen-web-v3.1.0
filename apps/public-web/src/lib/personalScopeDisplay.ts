import type { PersonalScope } from "./personalScopeTypes";

export function noVisiblePlayersMessage(role: PersonalScope["role"]): string {
  if (role === "admin") return "本人に紐づく選手、または担当大会の参加選手がまだ登録されていません。";
  if (role === "super-admin") return "管理対象のプレイヤーが登録されていません。";
  return "このアカウントに表示できるブレーダーが登録されていません。";
}
