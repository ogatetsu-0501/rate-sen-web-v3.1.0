import { memo } from "react";
import { formatDateWithSlashes } from "@shared/date";
import { BRAND_LOGO_PATH } from "@public/constants";
import { sortNotices } from "@shared/notices";
import { TopOpeningAnimation } from "./TopOpeningAnimation";
import { HomeFeaturePreview } from "./HomeFeaturePreview";
import type { HomeViewProps } from "./types";

const LINK_ITEMS = [
  {
    index: "01",
    label: "管理者X",
    detail: "@GatcheesT",
    url: "https://x.com/GatcheesT/",
  },
  {
    index: "02",
    label: "大会エントリー",
    detail: "TwiPla",
    url: "https://twipla.jp/users/GatcheesT",
  },
] as const;

/** TOPページは最新5件のお知らせと、公式導線として使う外部リンクを表示します。 */
export const HomeView = memo(function HomeView({
  animationKey,
  notices,
  ranking,
  tournaments,
  statistics,
  playerNames,
  onOpenNews,
  onNavigate,
}: HomeViewProps) {
  const sortedNotices = sortNotices(notices);
  const latestNotices = sortedNotices.slice(0, 5);
  const hasMoreNotices = sortedNotices.length > 5;

  return (
    <section className="home-page" aria-labelledby="home-title">
      <TopOpeningAnimation key={animationKey} />

      <button className="home-league-guide-cta" type="button" onClick={() => onNavigate("league-guide")}>
        <span className="home-league-guide-cta__tag">LEAGUE GUIDE</span>
        <span className="home-league-guide-cta__copy">
          <strong>リーグ分け早見表はこちら</strong>
          <small>参加人数から予選リーグ・決勝進出・トーナメント配置を確認</small>
        </span>
        <span className="home-league-guide-cta__arrow" aria-hidden="true">↗</span>
      </button>

      <section className="home-hero" aria-labelledby="home-title">
        <div className="home-hero__brand">
          <img src={BRAND_LOGO_PATH} alt="BEYRate" />
          <div>
            <p className="eyebrow">RATING BATTLE</p>
            <h1 id="home-title">BEYRate</h1>
          </div>
        </div>
      </section>

      <section className="home-section" aria-labelledby="news-title">
        <header className="home-section__heading">
          <div><p className="eyebrow">NEWS</p><h2 id="news-title">お知らせ</h2></div>
          <span>INFORMATION</span>
        </header>
        <div className="news-list home-news-list">
          {!latestNotices.length && <p className="empty-state">お知らせはまだありません。</p>}
          {latestNotices.map((notice) => (
            <article className="news-item" key={notice["notice-id"]}>
              <time dateTime={notice["published-on"]}>{formatDateWithSlashes(notice["published-on"])}</time>
              {notice.url ? (
                <a href={notice.url} target="_blank" rel="noreferrer">
                  <strong>{notice.title}</strong>
                  <span aria-hidden="true">↗</span>
                </a>
              ) : (
                <strong>{notice.title}</strong>
              )}
            </article>
          ))}
        </div>
        {hasMoreNotices && (
          <button className="home-more-button" type="button" onClick={onOpenNews}>
            <span>MORE NEWS</span>
            <strong>もっと見る</strong>
            <span aria-hidden="true">↗</span>
          </button>
        )}
      </section>

      <HomeFeaturePreview
        ranking={ranking}
        tournaments={tournaments}
        statistics={statistics}
        playerNames={playerNames}
        onNavigate={onNavigate}
      />

      <section className="home-section" aria-labelledby="links-title">
        <header className="home-section__heading">
          <div><p className="eyebrow">LINKS</p><h2 id="links-title">リンク</h2></div>
          <span>FOLLOW / ENTRY</span>
        </header>
        <div className="home-link-list" aria-label="BEYRate関連リンク">
          {LINK_ITEMS.map((item) => (
            <a className="home-link-item" href={item.url} target="_blank" rel="noreferrer" key={item.url}>
              <span>{item.index}</span>
              <div>
                <strong>{item.label}</strong>
                <small>{item.detail}</small>
              </div>
              <b aria-hidden="true">↗</b>
            </a>
          ))}
        </div>
      </section>

      <footer className="home-copyright">
        <div>
          <span>BEYRate</span>
          <p>© 2026 BEYRate</p>
        </div>
        <nav className="home-legal-links" aria-label="サイト情報">
          <a href="#terms">利用規約</a>
          <a href="#privacy">プライバシーポリシー</a>
          <a href="#about">このサイトについて</a>
          <a href="#contact">お問い合わせ</a>
        </nav>
      </footer>
    </section>
  );
});
