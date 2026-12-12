/** 遅れて返った再読込やアンマウント後の処理は画面へ反映しません。 */
export function createWorkspaceRefreshGate() {
  let generation = 0;
  return {
    begin() {
      const ownGeneration = ++generation;
      return () => ownGeneration === generation;
    },
    invalidate() {
      generation += 1;
    },
  };
}
