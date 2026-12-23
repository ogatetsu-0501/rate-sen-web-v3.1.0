/** コード更新とは別の署名用途にし、資格情報を含む全入力を固定します。 */
export function writerSecretUpdateMessage(input) {
  const value = input.credentials;
  return new TextEncoder().encode(JSON.stringify(["beyrate-data-preview-writer-secrets-v1",
    input["expected-revision"], input["expected-active"].versionId, input["expected-active"].deploymentId,
    input["catalog-digest"], input["update-token"], value.version, value.projectId, value.uid, value.email, value.password, value.apiKey]));
}
