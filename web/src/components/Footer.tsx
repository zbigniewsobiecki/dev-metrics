/*
 * App footer. The anti-leaderboard declaration is a first-class piece of
 * design voice — mono treatment, deliberate typography, subtle border.
 * Honesty is load-bearing for this product; the footer reinforces the
 * stance on every screen without competing with the data above.
 */
export default function Footer() {
  return (
    <footer className="app-footer">
      <a
        href="docs/anti-patterns.md"
        className="app-footer__stance mono"
        title="See docs/anti-patterns.md for the stance"
        rel="noreferrer noopener"
      >
        No engineer leaderboards. No lone means.
      </a>
    </footer>
  );
}
