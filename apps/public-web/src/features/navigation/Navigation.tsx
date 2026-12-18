import { useEffect } from "react";
import type { CSSProperties } from "react";
import {
  APP_NAME,
  BRAND_LOGO_PATH,
  PAGE_ENGLISH_LABELS,
  PAGE_KEYS,
  PAGE_LABELS,
} from "../../constants";
import type { NavigationProps, PageKey } from "./types";

export const PUBLIC_NAVIGATION_ID = "public-site-navigation";

/**
 * 画面全体を使うメニューを管理します。
 * 開閉中は本文スクロールを止め、Escキーでも閉じられるようにします。
 */
export function Navigation({
  currentPage,
  isOpen,
  isSignedIn,
  onClose,
  onNavigate,
}: NavigationProps) {
  useEffect(() => {
    document.body.classList.toggle("navigation-open", isOpen);

    if (!isOpen) {
      return () => {
        document.body.classList.remove("navigation-open");
      };
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        onClose();
      }
    }

    window.addEventListener("keydown", handleKeyDown);
    return () => {
      document.body.classList.remove("navigation-open");
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [isOpen, onClose]);

  function handleNavigate(page: PageKey) {
    onNavigate(page);
    onClose();
  }

  return (
    <aside
      id={PUBLIC_NAVIGATION_ID}
      className={`navigation-overlay${isOpen ? " navigation-overlay--open" : ""}`}
      aria-hidden={!isOpen}
      aria-label="メインメニュー"
    >
      <div className="navigation-overlay__accent" aria-hidden="true" />
      <div className="navigation-overlay__inner">
        <div className="navigation-overlay__brand" aria-hidden="true">
          <img className="navigation-overlay__brand-logo" src={BRAND_LOGO_PATH} alt="" />
        </div>

        <div className="navigation-overlay__heading">
          <p>MENU</p>
          <span>RATING BATTLE</span>
        </div>

        <nav className="navigation-menu" aria-label={`${APP_NAME} メインメニュー`}>
          {PAGE_KEYS.map((page, index) => {
            const isCurrentPage = page === currentPage;
            const japaneseLabel = page === "personal-results" && !isSignedIn
              ? "ログイン"
              : PAGE_LABELS[page];

            return (
              <button
                className={isCurrentPage ? "navigation-link navigation-link--active" : "navigation-link"}
                type="button"
                key={page}
                aria-current={isCurrentPage ? "page" : undefined}
                tabIndex={isOpen ? 0 : -1}
                style={{ "--navigation-order": index } as CSSProperties}
                onClick={() => handleNavigate(page)}
              >
                <span className="navigation-link__index" aria-hidden="true">0{index + 1}</span>
                <span className="navigation-link__label">
                  <strong>{PAGE_ENGLISH_LABELS[page]}</strong>
                  <small>{japaneseLabel}</small>
                </span>
                <span className="navigation-link__arrow" aria-hidden="true">↗</span>
              </button>
            );
          })}
        </nav>

        <footer className="navigation-overlay__footer">
          <p>CORE INTERFACE</p>
          <p>BEYBLADE X</p>
        </footer>
      </div>
    </aside>
  );
}
