import { KeyboardEvent, useEffect, useRef, useState } from "react";
import { ConfirmRequest, setConfirmHandler } from "../ui/confirmStore";

/** Shows the app's yes/no questions. Mount once, near the top of the app. */
export default function ConfirmHost() {
  const [req, setReq] = useState<ConfirmRequest | null>(null);
  const dialog = useRef<HTMLDivElement>(null);
  const okBtn = useRef<HTMLButtonElement>(null);

  useEffect(() => setConfirmHandler((r) => setReq(r)), []);

  // Focus the main button, and give focus back to where it was when the question closes.
  useEffect(() => {
    if (!req) return;
    const before = document.activeElement as HTMLElement | null;
    okBtn.current?.focus();
    return () => before?.focus?.();
  }, [req]);

  if (!req) return null;

  const answer = (v: boolean) => { req.resolve(v); setReq(null); };

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); answer(false); }
    else if (e.key === "Tab") {
      const f = Array.from(dialog.current?.querySelectorAll<HTMLElement>("button") ?? []);
      if (!f.length) return;
      const first = f[0], last = f[f.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    }
  };

  return (
    <div className="scrim" onMouseDown={(e) => { if (e.target === e.currentTarget) answer(false); }} onKeyDown={onKeyDown}>
      <div className="cdlg" role="alertdialog" aria-modal="true" aria-labelledby="cdlg-title" aria-describedby="cdlg-msg" ref={dialog}>
        <h2 id="cdlg-title" className="cdlg-title">{req.title}</h2>
        <div id="cdlg-msg" className="cdlg-msg">
          {req.message.split(/\n{2,}/).map((p, i) => <p key={i}>{p}</p>)}
        </div>
        <div className="cdlg-actions">
          <button type="button" className="btn" onClick={() => answer(false)}>{req.cancelLabel ?? "Cancel"}</button>
          <button type="button" className="btn primary" ref={okBtn} onClick={() => answer(true)}>{req.okLabel}</button>
        </div>
      </div>
    </div>
  );
}
