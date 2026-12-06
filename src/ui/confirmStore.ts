export interface ConfirmOptions {
  title: string;
  message: string;
  okLabel: string;
  cancelLabel?: string;
}

export interface ConfirmRequest extends ConfirmOptions {
  resolve: (answer: boolean) => void;
}

let handler: ((r: ConfirmRequest) => void) | null = null;

/** The dialog host registers here; returns a function that unregisters it. */
export function setConfirmHandler(h: (r: ConfirmRequest) => void): () => void {
  handler = h;
  return () => { if (handler === h) handler = null; };
}

/**
 * Asks a yes/no question in a dialog drawn by the app, so it follows the light and dark
 * theme (the operating system's own message boxes stay light). Falls back to the browser's
 * confirm() if no dialog host is on screen.
 */
export function requestConfirm(opts: ConfirmOptions): Promise<boolean> {
  return new Promise((resolve) => {
    if (!handler) { resolve(window.confirm(opts.message)); return; }
    handler({ ...opts, resolve });
  });
}
