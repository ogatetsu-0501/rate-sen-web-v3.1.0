import { workspacePlayer } from "@workspace/test/fixtures/workspacePlayer";

/** 大会ではログイン可否だけを合成選手から変えられる。 */
export function tournamentPlayer(id: string, name: string, loginEnabled = false) {
  return workspacePlayer(id, name, { "is-login-enabled": loginEnabled });
}
