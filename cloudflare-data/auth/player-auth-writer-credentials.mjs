export const WRITER_PROJECT = "beyrate-prod";
export const WRITER_CREDENTIAL_CONTEXT = "beyrate-player-auth-writer-credentials-v1";
const DOMAIN = "@beyrate-worker.invalid";
const UID = /^auth-writer-[a-f0-9]{32}$/;
const PASSWORD = /^[A-Za-z0-9_-]{43}$/;

export function validateWriterCredentials(value) {
  const valid = value?.version === 1 && Object.keys(value).length === 6 && value.projectId === WRITER_PROJECT
    && typeof value.uid === "string" && UID.test(value.uid) && value.email === value.uid + DOMAIN
    && typeof value.password === "string" && PASSWORD.test(value.password)
    && typeof value.apiKey === "string" && /^[A-Za-z0-9_-]{20,128}$/.test(value.apiKey);
  if (!valid) throw new Error("専用資格情報の形式が不正です。");
}

export function writerSecretValues(value) {
  validateWriterCredentials(value);
  return { PLAYER_AUTH_WRITER_UID: value.uid, PLAYER_AUTH_WRITER_EMAIL: value.email,
    PLAYER_AUTH_WRITER_PASSWORD: value.password, PLAYER_AUTH_WRITER_API_KEY: value.apiKey };
}
