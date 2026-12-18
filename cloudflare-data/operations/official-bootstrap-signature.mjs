const encoder = new TextEncoder();

export const OFFICIAL_BOOTSTRAP_CONFIRMATION = "REGISTER_VERIFIED_OFFICIAL_ASSETS";

/** 初回配備で固定した配信版・カタログと用途だけを署名します。 */
export function officialBootstrapMessage(input) {
  return encoder.encode(JSON.stringify(["beyrate-data-preview-official-bootstrap-v1",
    input["expected-active"].versionId, input["expected-active"].deploymentId,
    input["catalog-digest"], input.confirmation]));
}
