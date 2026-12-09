import { afterEach, describe, expect, it } from "vitest";
import { decideLinkClick, installLinkGuard, isWebAddress } from "../src/links/linkGuard";

const plain = { ctrlKey: false, metaKey: false, button: 0 };
const ctrl = { ctrlKey: true, metaKey: false, button: 0 };
const cmd = { ctrlKey: false, metaKey: true, button: 0 };

function page(html: string): HTMLElement {
  const box = document.createElement("div");
  box.innerHTML = html;
  document.body.appendChild(box);
  return box;
}

afterEach(() => { document.body.innerHTML = ""; });

describe("links never navigate the app window", () => {
  it("blocks a plain click on a link in a note", () => {
    const a = page('<div class="ProseMirror"><p><a href="https://evil.example">x</a></p></div>').querySelector("a")!;
    expect(decideLinkClick(a, plain)).toEqual({ kind: "block" });
  });

  it("opens a web link in a note on Ctrl+click or Cmd+click", () => {
    const a = page('<div class="ProseMirror"><a href=" https://example.com/a ">x</a></div>').querySelector("a")!;
    expect(decideLinkClick(a, ctrl)).toEqual({ kind: "open", url: "https://example.com/a" });
    expect(decideLinkClick(a, cmd)).toEqual({ kind: "open", url: "https://example.com/a" });
  });

  it("never opens anything but a web address", () => {
    for (const href of ["javascript:alert(1)", "file:///C:/Windows/win.ini", "data:text/html,x", "\\\\host\\share", "ms-settings:"]) {
      const a = page(`<div class="ProseMirror"><a href="${href}">x</a></div>`).querySelector("a")!;
      expect(decideLinkClick(a, ctrl)).toEqual({ kind: "block" });
    }
  });

  it("handles SVG links in diagrams, including xlink:href", () => {
    const box = page(
      '<div class="diagram"><svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink">' +
        '<a xlink:href="https://example.com/d"><g><rect id="r"></rect></g></a></svg></div>',
    );
    const rect = box.querySelector("#r")!;
    expect(decideLinkClick(rect, plain)).toEqual({ kind: "block" });
    expect(decideLinkClick(rect, ctrl)).toEqual({ kind: "open", url: "https://example.com/d" });
  });

  it("blocks, but never opens, links outside the document", () => {
    const a = page('<nav><a href="https://example.com">About</a></nav>').querySelector("a")!;
    expect(decideLinkClick(a, ctrl)).toEqual({ kind: "block" });
  });

  it("leaves clicks that are not on links alone", () => {
    const p = page('<div class="ProseMirror"><p id="p">text</p></div>').querySelector("#p")!;
    expect(decideLinkClick(p, ctrl)).toEqual({ kind: "ignore" });
  });

  it("cancels the default action of real clicks and middle-clicks", () => {
    const opened: string[] = [];
    const remove = installLinkGuard(document, (u) => opened.push(u));
    try {
      const a = page('<div class="ProseMirror"><a href="https://example.com/z">x</a></div>').querySelector("a")!;
      const click = new MouseEvent("click", { bubbles: true, cancelable: true });
      a.dispatchEvent(click);
      expect(click.defaultPrevented).toBe(true);
      expect(opened).toEqual([]);

      const ctrlClick = new MouseEvent("click", { bubbles: true, cancelable: true, ctrlKey: true });
      a.dispatchEvent(ctrlClick);
      expect(ctrlClick.defaultPrevented).toBe(true);
      expect(opened).toEqual(["https://example.com/z"]);

      const middle = new MouseEvent("auxclick", { bubbles: true, cancelable: true, button: 1 });
      a.dispatchEvent(middle);
      expect(middle.defaultPrevented).toBe(true);
    } finally {
      remove();
    }
  });

  it("recognises web addresses only", () => {
    expect(isWebAddress("https://a.b")).toBe(true);
    expect(isWebAddress("HTTP://a.b")).toBe(true);
    expect(isWebAddress("javascript:https://a.b")).toBe(false);
    expect(isWebAddress("//a.b")).toBe(false);
  });
});
