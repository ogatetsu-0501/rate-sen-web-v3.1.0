import { expectTypeOf, it } from "vitest";
import type { buildStaticTournamentAsset, buildTournamentIndexEntry } from "../tournament-asset.mjs";
import type { MonthlyTournamentEntry, PublicTournamentIndexEntry, TournamentRecord } from "../types";

it("旧読取型とは別に、生成する公開大会型は管理用属性を受け付けない", () => {
  type Index = ReturnType<typeof buildTournamentIndexEntry>;
  type StaticAsset = Awaited<ReturnType<typeof buildStaticTournamentAsset>>["data"]["public-data"];
  expectTypeOf<Index["owner-uid"]>().toEqualTypeOf<undefined>();
  expectTypeOf<Index["manager-uids"]>().toEqualTypeOf<undefined>();
  expectTypeOf<StaticAsset["created-by-uid"]>().toEqualTypeOf<undefined>();
  expectTypeOf<StaticAsset["grants-next-placement-rating-protection"]>().toEqualTypeOf<undefined>();
  expectTypeOf<PublicTournamentIndexEntry["owner-uid"]>().toEqualTypeOf<string | undefined>();
  expectTypeOf<MonthlyTournamentEntry["manager-uids"]>().toEqualTypeOf<string[] | undefined>();
  expectTypeOf<TournamentRecord["owner-uid"]>().toEqualTypeOf<string | undefined>();
});
