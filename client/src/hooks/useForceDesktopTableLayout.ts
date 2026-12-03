import { useLayoutEffect } from "react";

const DESKTOP_VIEWPORT = "width=1280, viewport-fit=cover";
const DEFAULT_VIEWPORT = "width=device-width, initial-scale=1.0, viewport-fit=cover";

function ensureViewportMeta(): HTMLMetaElement {
  const existing = document.querySelector('meta[name="viewport"]');
  if (existing instanceof HTMLMetaElement) return existing;
  const el = document.createElement("meta");
  el.setAttribute("name", "viewport");
  document.head.appendChild(el);
  return el;
}

function nudgeResize() {
  requestAnimationFrame(() => {
    window.dispatchEvent(new Event("resize"));
  });
}

/**
 * Force the poker table to use desktop layout metrics on phones/PWA —
 * same idea as browser "Desktop site": wider CSS viewport + desktop size tokens.
 * Only while `enabled` (landscape). Portrait keeps the normal mobile viewport so
 * the rotate-device screen stays readable.
 * @returns true when desktop table layout is active.
 */
export function useForceDesktopTableLayout(enabled = true): boolean {
  useLayoutEffect(() => {
    const html = document.documentElement;
    const meta = ensureViewportMeta();
    const previousContent = meta.getAttribute("content") || DEFAULT_VIEWPORT;

    if (!enabled) {
      html.classList.remove("bux-desktop-table");
      meta.setAttribute("content", DEFAULT_VIEWPORT);
      nudgeResize();
      return () => {
        meta.setAttribute("content", previousContent);
      };
    }

    html.classList.add("bux-desktop-table");
    meta.setAttribute("content", DESKTOP_VIEWPORT);
    nudgeResize();

    return () => {
      html.classList.remove("bux-desktop-table");
      meta.setAttribute("content", previousContent);
      nudgeResize();
    };
  }, [enabled]);

  return enabled;
}
