import type { PrivateDataKeyDocument } from "./types";
import { buildTournamentAsset, buildStaticTournamentAsset } from "./tournament-asset.mjs";
import type { TournamentAssetInput } from "./tournament-asset.mjs";
import { buildAssetManifest } from "./asset-manifest.mjs";
import type { AssetManifestResult } from "./asset-manifest.mjs";

/** 再計算対象の大会と既に生成済みの差分JSONをまとめる入力です。 */
export interface PublicationAssetsInput {
  tournaments: TournamentAssetInput[];
  files: Record<string, string>;
  keyDocument: PrivateDataKeyDocument;
  "asset-format"?: "static-v1";
}

export interface PublicationAssetsResult extends AssetManifestResult {
  files: Record<string, string>;
}

/** 端末内で暗号化とハッシュ計算を完了します。通信や認証操作は行いません。 */
export async function buildPublicationAssets(input: PublicationAssetsInput): Promise<PublicationAssetsResult> {
  // 呼び出し元の差分ファイルを書き換えないようにコピーします。
  const files = { ...input.files };
  const buildAsset = input["asset-format"] === "static-v1" ? buildStaticTournamentAsset : buildTournamentAsset;
  for (const tournament of input.tournaments) {
    const asset = await buildAsset(tournament, input.keyDocument);
    if (Object.hasOwn(files, asset.path)) throw new Error("大会JSONの保存パスが重複しています。");
    files[asset.path] = JSON.stringify(asset.data);
  }

  // 既存の配信処理と同じハッシュ形式を使用します。
  const { manifest, contents } = await buildAssetManifest(files);
  return { files, manifest, contents };
}
