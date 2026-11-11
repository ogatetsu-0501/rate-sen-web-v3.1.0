import { describe, expect, it } from "vitest";
import type { PlayerRecord, TournamentRecord, WorkspaceAccess } from "../types";
import {
  canEditPlayer,
  canEditTournament,
  canManageTournamentByUid,
  canManageGlobalData,
  resolveWorkspaceRole,
} from "../access";

const organizer: WorkspaceAccess = { uid: "organizer-1", role: "admin" };
const anotherOrganizer: WorkspaceAccess = { uid: "organizer-2", role: "admin" };
const superAdmin: WorkspaceAccess = { uid: "super", role: "super-admin" };

const ownedTournament = { "created-by-uid": "organizer-1" } as TournamentRecord;
const oldTournament = {} as TournamentRecord;
const ownedPlayer = { "created-by-uid": "organizer-1" } as PlayerRecord;
const oldPlayer = {} as PlayerRecord;

/** 所有者が一致する場合だけ通常管理者に編集を許可します。 */
describe("管理者ごとの編集権限", () => {
  it("大会の作成者だけが編集でき、スーパー管理者はすべて編集できる", () => {
    expect(canEditTournament(organizer, ownedTournament)).toBe(true);
    expect(canEditTournament(anotherOrganizer, ownedTournament)).toBe(false);
    expect(canEditTournament(superAdmin, ownedTournament)).toBe(true);
  });

  it("主担当を移管すると旧作成者の編集権は外れ、共同管理者を複数登録できる", () => {
    const tournament = {
      "created-by-uid": "organizer-1",
      "owner-uid": "organizer-2",
      "manager-uids": ["co-manager-1", "co-manager-2"],
    } as TournamentRecord;
    const coManager1: WorkspaceAccess = { uid: "co-manager-1", role: "admin" };
    const coManager2: WorkspaceAccess = { uid: "co-manager-2", role: "admin" };
    expect(canEditTournament(organizer, tournament)).toBe(false);
    expect(canEditTournament(anotherOrganizer, tournament)).toBe(true);
    expect(canEditTournament(coManager1, tournament)).toBe(true);
    expect(canEditTournament(coManager2, tournament)).toBe(true);
    expect(canEditTournament(superAdmin, tournament)).toBe(true);
    expect(canManageTournamentByUid("co-manager-1", tournament)).toBe(true);
    expect(canManageTournamentByUid("organizer-1", tournament)).toBe(false);
  });

  it("旧大会は所有者を推測せずスーパー管理者だけ編集できる", () => {
    expect(canEditTournament(organizer, oldTournament)).toBe(false);
    expect(canEditTournament(superAdmin, oldTournament)).toBe(true);
  });

  it("登録選手の編集と大会への参加を別権限として扱う", () => {
    expect(canEditPlayer(organizer, ownedPlayer)).toBe(true);
    expect(canEditPlayer(anotherOrganizer, ownedPlayer)).toBe(false);
    expect(canEditPlayer(superAdmin, ownedPlayer)).toBe(true);
    expect(canEditPlayer(organizer, oldPlayer)).toBe(false);
  });

  it("全体公開と全体設定はスーパー管理者だけ許可する", () => {
    expect(canManageGlobalData(organizer)).toBe(false);
    expect(canManageGlobalData(superAdmin)).toBe(true);
  });

  it("旧role未設定は従来の管理者権限を維持し、不正roleは拒否する", () => {
    expect(resolveWorkspaceRole(undefined)).toBe("super-admin");
    expect(resolveWorkspaceRole("admin")).toBe("admin");
    expect(resolveWorkspaceRole("super-admin")).toBe("super-admin");
    expect(resolveWorkspaceRole("unknown")).toBeNull();
    expect(resolveWorkspaceRole(null)).toBeNull();
  });
});
