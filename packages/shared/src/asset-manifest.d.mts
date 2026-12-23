export interface AssetManifestEntry {
  hash: string;
  size: number;
}

/** Cloudflareの静的アセット登録用メタデータとBase64本体です。 */
export interface AssetManifestResult {
  manifest: Record<string, AssetManifestEntry>;
  contents: Map<string, string>;
}

export interface AssetManifestPrevious {
  manifest?: Record<string, AssetManifestEntry>;
  files?: Record<string, string>;
}

export interface StoredAssetManifest {
  manifest: Record<string, AssetManifestEntry>;
  has(hash: string): boolean;
  get(hash: string): Promise<string>;
}

export function encodeAsset(content: string): Promise<{ entry: AssetManifestEntry; base64: string }>;
export function isManifestEntry(value: unknown): value is AssetManifestEntry;
export function buildAssetManifest(files: Record<string, string>, previous?: AssetManifestPrevious): Promise<AssetManifestResult>;
export function readStoredAssetManifest(files: Record<string, string>, manifest: Record<string, AssetManifestEntry>): StoredAssetManifest;
