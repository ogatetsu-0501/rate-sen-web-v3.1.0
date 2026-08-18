import { useEffect } from "react";
import { APP_NAME, PAGE_KEYS, PAGE_LABELS } from "../../constants";
import type { NavigationProps, PageKey } from "./types";

/** ハンバーガーメニューと画面切り替えを担当します。 */
export function Navigation({
  currentPage,
  isOpen,
  onClose,
  onNavigate,
}: NavigationProps) {
  useEffect(() => {
    document.body.classList.toggle("drawer-open", isOpen);
    return () => {
      document.body.classList.remove("drawer-open");
    };
  }, [isOpen]);

  function handleNavigate(page: PageKey) {
    onNavigate(page);
    onClose();
  }

  return (
    <>
      <button
        className={`drawer-backdrop${isOpen ? " drawer-backdrop--visible" : ""}`}
        type="button"
        aria-label="メニューを閉じる"
        tabIndex={isOpen ? 0 : -1}
        onClick={onClose}
      />
      <aside className={`drawer${isOpen ? " drawer--open" : ""}`} aria-hidden={!isOpen}>
        <div className="drawer__header">
          <div className="brand-mark" aria-hidden="true">
            R
          </div>
          <div>
            <span className="drawer__brand">{APP_NAME}</span>
            <span className="drawer__caption">RATING BATTLE</span>
          </div>
          <button className="icon-button drawer__close" type="button" onClick={onClose}>
            <span aria-hidden="true">×</span>
            <span className="sr-only">メニューを閉じる</span>
          </button>
        </div>

        <nav aria-label="メインメニュー">
          <ul className="drawer__nav">
            {PAGE_KEYS.map((page) => {
              const isCurrentPage = page === currentPage;
              return (
                <li key={page}>
                  <button
                    className={isCurrentPage ? "drawer__link drawer__link--active" : "drawer__link"}
                    type="button"
                    aria-current={isCurrentPage ? "page" : undefined}
                    onClick={() => handleNavigate(page)}
                  >
                    <span className="drawer__link-dot" aria-hidden="true" />
                    {PAGE_LABELS[page]}
                  </button>
                </li>
              );
            })}
          </ul>
        </nav>

        <p className="drawer__note">
          レートはGlicko-2を使い、1大会単位で更新しています。
        </p>
      </aside>
    </>
  );
}
