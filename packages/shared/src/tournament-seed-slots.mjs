/** レート優先方式の初戦枠は参加者全員をちょうど一度含む。
 * 空欄だけの4枠を禁止し、2回免除より多く進出する選手を作らない。
 */
export function isRatingPriorityBracketSlots(slots, participantIds) {
  if (!Array.isArray(participantIds) || participantIds.length < 2 || participantIds.length > 32
    || participantIds.some(id => typeof id !== "string" || !id)
    || new Set(participantIds).size !== participantIds.length
    || !Array.isArray(slots) || slots.length !== 2 ** Math.ceil(Math.log2(participantIds.length))) return false;
  const occupied = Array.from(slots).filter(value => value !== null);
  if (occupied.some(value => typeof value !== "string" || !value)
    || occupied.length !== participantIds.length || new Set(occupied).size !== participantIds.length
    || !participantIds.every(id => occupied.includes(id))) return false;
  for (let index = 0; index + 4 <= slots.length; index += 4) {
    if (slots.slice(index, index + 4).every(value => value === null)) return false;
  }
  return true;
}
