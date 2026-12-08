export const MAX_CODE = 2 * 1024 * 1024;
const encoder = new TextEncoder();

/** HMACはコード本体・固定配信先・基準データ・一意トークンを対象にします。 */
export function codeUpdateMessage(input) {
  return encoder.encode(JSON.stringify(["beyrate-data-preview-code-v1", input["expected-revision"],
    input["expected-active"].versionId, input["expected-active"].deploymentId,
    input["catalog-digest"], input["update-token"], input.code]));
}

