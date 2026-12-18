import { expectTypeOf, it } from "vitest";
import type { buildStaticTournamentAsset, buildTournamentIndexEntry } from "../tournament-asset.mjs";
import type {
  MonthlyTournamentEntry, MonthlyTournamentPrivateEntry, PublicTournamentIndexEntry, TournamentRecord,
} from "../types";

it("旧読取型とは別に、生成する公開大会型は管理用属性を受け付けない", () => {
  type Index = ReturnType<typeof buildTournamentIndexEntry>;
  type Asset = Awaited<ReturnType<typeof buildStaticTournamentAsset>>["data"];
  type Detail = Asset["public-data"];
  type AdminKey = "created-by-uid" | "owner-uid" | "manager-uids" | "grants-next-placement-rating-protection";
  expectTypeOf<Index[AdminKey]>().toEqualTypeOf<undefined>();
  expectTypeOf<Detail[AdminKey]>().toEqualTypeOf<undefined>();

  type PlaintextKey = "results" | "bey-entries" | "rating-changes-by-match" | "match-rating-basis";
  expectTypeOf<PlaintextKey | AdminKey>().toEqualTypeOf<keyof MonthlyTournamentPrivateEntry>();
  expectTypeOf<Extract<PlaintextKey, keyof Index | keyof Detail>>().toEqualTypeOf<never>();
  expectTypeOf<Extract<PlaintextKey | AdminKey, keyof Asset>>().toEqualTypeOf<never>();
  type ScoreKey = "player-1-score" | "player-2-score";
  expectTypeOf<Extract<ScoreKey, keyof Detail["matches"][number]>>().toEqualTypeOf<never>();
  expectTypeOf<Asset["private-data"]>().toEqualTypeOf<{
    "key-id": string;
    iv: string;
    ciphertext: string;
  }>();

  expectTypeOf<PublicTournamentIndexEntry["owner-uid"]>().toEqualTypeOf<string | undefined>();
  expectTypeOf<MonthlyTournamentEntry["manager-uids"]>().toEqualTypeOf<string[] | undefined>();
  expectTypeOf<TournamentRecord["owner-uid"]>().toEqualTypeOf<string | undefined>();
});
