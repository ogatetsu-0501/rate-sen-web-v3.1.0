import type { KeyboardEvent } from "react";

/** 同じ横並びタブ内でフォーカスと表示を一緒に切り替えます。上下キーはページ操作のまま。 */
export function moveHorizontalTab(event: KeyboardEvent<HTMLDivElement>) {
  if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
  const { currentTarget, key, target } = event;
  if (!(target instanceof HTMLButtonElement) || target.parentElement !== currentTarget || target.getAttribute("role") !== "tab") return;
  if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(key)) return;
  const tabs = [...currentTarget.querySelectorAll<HTMLButtonElement>(":scope > button[role='tab']:not(:disabled)")];
  const current = tabs.indexOf(target);
  if (current < 0) return;
  let next = 0;
  if (key === "End") next = tabs.length - 1;
  if (key === "ArrowLeft") next = (current + tabs.length - 1) % tabs.length;
  if (key === "ArrowRight") next = (current + 1) % tabs.length;
  event.preventDefault();
  const tab = tabs[next];
  if (!tab) return;
  tab.focus();
  tab.click();
}
