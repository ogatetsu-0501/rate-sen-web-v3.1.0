import type { PartsData } from "@shared/types";
import type { MasterDraftSaveActions } from "@workspace/features/workspace-drafts/types";

export interface SaveWorkspacePartsDraftOptions extends MasterDraftSaveActions<"parts"> {
  nextPartsData: PartsData;
  shouldPublish: boolean;
  setPartsData: (parts: PartsData) => void;
  setPartsDirty: (dirty: boolean) => void;
}
