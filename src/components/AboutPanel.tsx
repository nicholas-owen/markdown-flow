import { KeyboardEvent, useEffect, useRef, useState } from "react";
import { APP, AUTHOR, CREDITS, LINKS } from "../about/info";
import { openExternal } from "../workspace/fs";
import AboutArt from "../about/AboutArt";
import { isTauri } from "../workspace/fs";
import type { useUpdater } from "../updates/useUpdater";

interface Props {
  onClose: () => void;
  updater: ReturnType<typeof useUpdater>;
}

/** The GitHub mark, from Tabler Icons (MIT). Drawn in the text colour. */
const GithubIcon = () => (
  <svg className="link-icon" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M9 19c-4.3 1.4 -4.3 -2.5 -6 -3m12 5v-3.5c0 -1 .1 -1.4 -.5 -2c2.8 -.3 5.5 -1.4 5.5 -6a4.6 4.6 0 0 0 -1.3 -3.2a4.2 4.2 0 0 0 -.1 -3.2s-1.1 -.3 -3.5 1.3a12.3 12.3 0 0 0 -6.2 0c-2.4 -1.6 -3.5 -1.3 -3.5 -1.3a4.2 4.2 0 0 0 -.1 3.2a4.6 4.6 0 0 0 -1.3 3.2c0 4.6 2.7 5.7 5.5 6c-.6 .6 -.6 1.2 -.5 2v3.5" />
  </svg>
);

const Link = ({ url, children }: { url: string; children: React.ReactNode }) => (
  <a
    href={url}
    className="ext-link"
    onClick={(e) => { e.preventDefault(); void openExternal(url); }}
  >
    {children}
  </a>
);

/** Information panel laid over the whole app: name, author, links and licences. */
export default function AboutPanel({ onClose, updater }: Props) {
  const dialog = useRef<HTMLDivElement>(null);
  const closeBtn = useRef<HTMLButtonElement>(null);
  const creditsEnd = useRef<HTMLUListElement>(null);
  const [licences, setLicences] = useState(false);
  const busy = updater.state.phase === "checking" || updater.state.phase === "downloading";

  // Opening the list makes the dialog taller: bring the end of it into view.
  useEffect(() => {
    if (licences) creditsEnd.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [licences]);

  // Focus moves into the panel, and back to where it was when the panel closes.
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    closeBtn.current?.focus();
    return () => before?.focus?.();
  }, []);

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      onClose();
    } else if (e.key === "Tab") {
      // Keep Tab inside the panel.
      const f = Array.from(
        dialog.current?.querySelectorAll<HTMLElement>("a[href], button:not([disabled])") ?? [],
      );
      if (!f.length) return;
      const first = f[0];
      const last = f[f.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    }
  };

  return (
    <div className="scrim" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }} onKeyDown={onKeyDown}>
      <div className="about" role="dialog" aria-modal="true" aria-labelledby="about-title" ref={dialog}>
        <button ref={closeBtn} type="button" className="about-close" aria-label="Close About" onClick={onClose}>×</button>

        <AboutArt />

        <div className="about-center">
          <header className="about-head">
            <h2 id="about-title">{APP.name}</h2>
            <p className="about-version muted">
              Version {APP.version}
              {isTauri() && " · "}
              {isTauri() && (
                <button
                  type="button"
                  className="about-linkbtn"
                  disabled={busy}
                  onClick={() => void updater.check(true)}
                >
                  Check for updates
                </button>
              )}
            </p>
            <p className="about-status" role="status">
              {!isTauri() ? "Updates are checked in the desktop app."
                : updater.state.phase === "checking" ? "Checking…"
                : updater.state.phase === "downloading" ? `Downloading${updater.state.percent !== null ? ` · ${updater.state.percent}%` : "…"}`
                : updater.state.phase === "error" ? `Could not check: ${updater.state.message}`
                : updater.state.phase === "available" ? (
                  <>
                    Version {updater.state.version} is available.{" "}
                    <button type="button" className="about-linkbtn strong" onClick={() => void updater.install()}>Update and restart</button>
                  </>
                )
                : updater.upToDate ? "You're up to date." : ""}
            </p>
          </header>
          <p className="about-tagline">{APP.tagline}</p>

          <section aria-label="Author">
            <p className="about-line">{AUTHOR.name} <span className="muted">· © {APP.year}</span></p>
            {APP.licence && <p className="about-line muted">{APP.licence} licence</p>}
          </section>

          {LINKS.length > 0 && (
            <section aria-label="Links">
              <ul className="about-list about-links">
                {LINKS.map((l) => (
                  <li key={l.url}><Link url={l.url}>{l.icon === "github" && <GithubIcon />}{l.label}</Link></li>
                ))}
              </ul>
            </section>
          )}

          {isTauri() && (
            <section aria-label="Update settings" className="about-switch-row">
              <span id="auto-update-label">Check automatically</span>
              <button
                type="button"
                role="switch"
                aria-checked={updater.auto}
                aria-labelledby="auto-update-label"
                className="switch"
                onClick={() => updater.setAuto(!updater.auto)}
              >
                <span className="switch-knob" />
              </button>
            </section>
          )}

          <section aria-label="Open-source licences" className="about-credits">
            <button
              type="button"
              className="about-fold"
              aria-expanded={licences}
              onClick={() => setLicences((o) => !o)}
            >
              <span>Open-source licences</span>
              <span className="muted">{CREDITS.length} <span className={"fold-chev" + (licences ? " open" : "")} aria-hidden="true">›</span></span>
            </button>
            {licences && (
              <ul className="about-list credits" ref={creditsEnd}>
                {CREDITS.map((c) => (
                  <li key={c.name} title={`${c.what} · ${c.licence}`}>
                    <Link url={c.url}>{c.name}</Link>
                    <span className="muted">{c.short}</span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
