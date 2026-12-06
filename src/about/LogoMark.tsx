/**
 * The markdown-flow mark: a dark code panel turning into a rendered page, joined by a station.
 * The same shapes as assets/logo-mark.svg, with the two navy parts exposed to CSS so they can
 * lighten on the dark theme.
 */
export default function LogoMark({ size = 26 }: { size?: number }) {
  return (
    <svg
      className="logo-mark"
      viewBox="0 0 144 104"
      width={size * (144 / 104)}
      height={size}
      aria-hidden="true"
      focusable="false"
    >
      <rect className="lm-panel" x="4" y="4" width="62" height="96" rx="12" />
      <g stroke="#9fc3e8" strokeWidth="6.5" strokeLinecap="round">
        <line x1="16" y1="23" x2="22" y2="35" />
        <line x1="32" y1="23" x2="38" y2="35" />
        <line x1="48" y1="23" x2="54" y2="35" />
      </g>
      <g strokeWidth="7" strokeLinecap="round">
        <line x1="16" y1="60" x2="50" y2="60" stroke="#7fb2e5" />
        <line x1="16" y1="78" x2="40" y2="78" stroke="#f08c00" />
      </g>
      <rect className="lm-page" x="81" y="7" width="56" height="90" rx="10" strokeWidth="6" />
      <g strokeWidth="8" strokeLinecap="round">
        <line x1="93" y1="30" x2="125" y2="30" stroke="#c2255c" />
        <line x1="93" y1="52" x2="121" y2="52" stroke="#1c7ed6" />
        <line x1="93" y1="74" x2="111" y2="74" stroke="#f08c00" />
      </g>
      <circle className="lm-station" cx="72" cy="52" r="8.5" strokeWidth="4.5" />
    </svg>
  );
}
