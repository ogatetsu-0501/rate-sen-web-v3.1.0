/** 通常コード更新の署名をR2解除に流用させません。 */
export function r2RetirementMessage(input) {
  return new TextEncoder().encode(JSON.stringify(["beyrate-data-preview-retire-r2-v1",
    input["expected-revision"], input["expected-active"].versionId, input["expected-active"].deploymentId,
    input["catalog-digest"], input["update-token"], input.code]));
}
