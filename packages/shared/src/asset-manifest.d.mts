/** Cloudflareの静的アセット登録用メタデータとBase64本体です。 */
export interface AssetManifestResult {
  manifest: Record<string, { hash: string; size: number }>;
  contents: Map<string, string>;
}
export function buildAssetManifest(files: Record<string, string>): Promise<AssetManifestResult>;
