const PSEUDO_EMAIL_DOMAIN = "rate-sen.invalid";
const MAX_CREDENTIAL_BYTES = 16384;

/** 資格情報をコマンド引数・ファイル・ログに出さず、ローカルの標準入力から受け取ります。 */
export async function readMigrationCredentials(stream) {
  if (stream.isTTY) throw new Error("保存時は資格情報を安全な標準入力から渡してください。");
  const chunks = [];
  let size = 0;
  for await (const chunk of stream) {
    const bytes = Buffer.from(chunk);
    size += bytes.length;
    if (size > MAX_CREDENTIAL_BYTES) throw new Error("認証入力が大きすぎます。");
    chunks.push(bytes);
  }
  let credentials;
  try {
    credentials = JSON.parse(Buffer.concat(chunks).toString("utf8").replace(/^\uFEFF/, ""));
  } catch {
    throw new Error("認証入力の形式が不正です。");
  }
  const hasCredentials = typeof credentials?.["login-id"] === "string" && !!credentials["login-id"].trim()
    && typeof credentials.password === "string" && !!credentials.password;
  if (!hasCredentials) throw new Error("管理者ログインIDとパスワードが必要です。");
  return credentials;
}

/** 正式管理画面と同じログインID変換でFirebase Authへログインします。 */
export async function signInMigrationAdmin(apiKey, credentials, fetcher = fetch) {
  const loginId = credentials?.["login-id"]?.trim();
  const password = credentials?.password;
  const hasLogin = typeof loginId === "string" && !!loginId && !loginId.includes("@")
    && typeof password === "string" && !!password;
  if (!hasLogin || typeof apiKey !== "string" || !apiKey.trim()) {
    throw new Error("Firebase認証設定が不正です。");
  }
  // 公開Web APIキーだけをURLに使用し、資格情報はGoogleの認証APIにのみ送信します。
  const url = "https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=" + encodeURIComponent(apiKey);
  const response = await fetcher(url, {
    method: "POST", redirect: "error", cache: "no-store",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email: loginId + "@" + PSEUDO_EMAIL_DOMAIN, password, returnSecureToken: true }),
  });
  if (!response.ok) throw new Error("管理者ログインに失敗しました (HTTP " + response.status + ")。");
  const result = await response.json();
  if (typeof result.idToken !== "string" || !result.idToken) throw new Error("Firebase認証の応答が不正です。");
  // ロールの確定はWorkerの署名検証・Firestore権限確認に委ねます。
  return result.idToken;
}
