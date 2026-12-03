import { useLayoutEffect } from "react";

const DESKTOP_VIEWPORT = "width=1280, viewport-fit=cover";
const DEFAULT_VIEWPORT = "width=device-width, initial-scale=1.0, viewport-fit=cover";

/**
 * Force the poker table to use desktop layout metrics on phones/PWA —
 * same idea as browser "Desktop site": wider CSS viewport + desktop size tokens.
 * Restores the normal mobile viewport when leaving the table.
 * @returns always true while this hook is mounted (pass to PokerTable).
 */
export function useForceDesktopTableLayout(): boolean {
  useLayoutEffect(() => {
    const html = document.documentElement;
    const meta =
      document.querySelector('meta[name="viewport"]') ||
      (() => {
        const el = document.createElement("meta");
        el.setAttribute("name", "viewport");
        document.head.appendChild(el);
        return el;
      })();

    const previousContent = meta.getAttribute("content") || DEFAULT_VIEWPORT;
    html.classList.add("bux-desktop-table");
    meta.setAttribute("content", DESKTOP_VIEWPORT);

    // Let layout/CSS + windowSize listeners pick up the new viewport.
    requestAnimationFrame(() => {
      window.dispatchEvent(new Event("resize"));
    });

    return () => {
      html.classList.remove("bux-desktop-table");
      meta.setAttribute("content", previousContent);
      requestAnimationFrame(() => {
        window.dispatchEvent(new Event("resize"));
      });
    };
  }, []);

  return true;
}
