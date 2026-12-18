/** Secretやコードの更新とは異なる署名用途で、有効化対象の移行照合値を固定します。 */
export function authActivationMessage(input) {
  return new TextEncoder().encode(JSON.stringify(["beyrate-data-preview-auth-enable-v1",
    input["expected-revision"], input["expected-active"].versionId, input["expected-active"].deploymentId,
    input["catalog-digest"], input["update-token"], input["writer-uid"], input["source-digest"], input["target-digest"]]));
}
