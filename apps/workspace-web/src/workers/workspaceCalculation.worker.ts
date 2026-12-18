import { calculateWorkspaceRequest } from "./workspaceCalculations";
import type { WorkspaceCalculationRequest, WorkspaceCalculationResponse } from "./workspaceCalculationTypes";

/** ReactやFirebaseを操作せず、受け取ったデータの計算結果を返す。 */
self.onmessage = async (event: MessageEvent<WorkspaceCalculationRequest>): Promise<void> => {
  let response: WorkspaceCalculationResponse;
  try {
    response = await calculateWorkspaceRequest(event.data);
  } catch (error) {
    response = {
      type: "calculation-error",
      message: error instanceof Error
        ? error.message
        : "管理画面の計算を完了できませんでした。",
    };
  }
  self.postMessage(response);
};
