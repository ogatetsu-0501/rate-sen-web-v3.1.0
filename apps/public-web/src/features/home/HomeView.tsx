import { BRAND_LOGO_PATH } from "@public/constants";
import { TopOpeningAnimation } from "./TopOpeningAnimation";

interface HomeViewProps {
  animationKey: number;
}

/** TOPページはまずブランド導線と、今後追加する情報枠だけを用意します。 */
export function HomeView({ animationKey }: HomeViewProps) {
  return (
    <section className="home-page" aria-labelledby="home-title">
      <TopOpeningAnimation key={animationKey} />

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
        <div className="home-news-placeholder">
          <p>お知らせをここに掲載します。</p>
        </div>
      </section>

      <section className="home-section" aria-labelledby="social-title">
        <header className="home-section__heading">
          <div><p className="eyebrow">SOCIAL</p><h2 id="social-title">SNS</h2></div>
          <span>FOLLOW / CONTACT</span>
        </header>
        <div className="home-social-grid" aria-label="SNSリンク予定枠">
          <div className="home-social-slot"><span>01</span><strong>SNS LINK</strong></div>
          <div className="home-social-slot"><span>02</span><strong>SNS LINK</strong></div>
          <div className="home-social-slot"><span>03</span><strong>SNS LINK</strong></div>
        </div>
      </section>

      <footer className="home-copyright">
        <span>BEYRate</span>
        <p>© 2026 BEYRate</p>
      </footer>
    </section>
  );
}
