/** 遅れて返った再読込やアンマウント後の処理は画面へ反映しません。 */
export function createWorkspaceRefreshGate() {
  let generation = 0;
  function capture() {
    const ownGeneration = generation;
    return () => ownGeneration === generation;
  }
  return {
    capture,
    begin() {
      generation += 1;
      return capture();
    },
    invalidate() {
      generation += 1;
    },
  };
}
