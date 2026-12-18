/** 公開版が切り替わる間だけ発生し得る読取競合。権限や形式のエラーとは区別する。 */
export class PersonalScopeRevisionError extends Error {}

export const PUBLICATION_UPDATING_MESSAGE = "公開情報を反映中です。少しお待ちください。";
