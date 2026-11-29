import { useLayoutEffect } from "react";
import { isMobileShell } from "../utils/mobile-shell";

/** Gecko can retain the keyboard height in its layout viewport after IME close. */
export function trackMobilePopupViewport(win: Window, root: HTMLElement) {
  const viewport = win.visualViewport;
  let frame = 0;
  let layoutHeight: number | undefined;
  const update = () => {
    const scale = viewport?.scale ?? 1;
    if (!Number.isFinite(scale) || scale <= 0) return;
    // Gecko can report 1.000000119 at normal zoom after rotating the dialog.
    const zoomed = Math.abs(scale - 1) > 1e-6;
    const currentLayoutHeight = win.innerHeight;
    if (zoomed && layoutHeight === currentLayoutHeight) return;
    // A pinch only magnifies the page. If the underlying window also resized,
    // size the wallet in unzoomed CSS pixels and let the browser handle panning.
    const height = viewport
      ? viewport.height * (zoomed ? scale : 1)
      : currentLayoutHeight;
    const top = zoomed ? 0 : viewport?.offsetTop ?? 0;
    if (!Number.isFinite(height) || height <= 0 || !Number.isFinite(top))
      return;
    layoutHeight = currentLayoutHeight;
    root.style.setProperty("--wallet-viewport-height", `${height}px`);
    root.style.setProperty("--wallet-viewport-top", `${Math.max(0, top)}px`);
    root.dataset["mobilePopupViewport"] = "true";
  };
  const scheduleUpdate = () => {
    win.cancelAnimationFrame(frame);
    frame = win.requestAnimationFrame(update);
  };
  update();
  win.addEventListener("resize", scheduleUpdate);
  viewport?.addEventListener("resize", scheduleUpdate);
  viewport?.addEventListener("scroll", scheduleUpdate);
  return () => {
    win.cancelAnimationFrame(frame);
    win.removeEventListener("resize", scheduleUpdate);
    viewport?.removeEventListener("resize", scheduleUpdate);
    viewport?.removeEventListener("scroll", scheduleUpdate);
    delete root.dataset["mobilePopupViewport"];
    root.style.removeProperty("--wallet-viewport-height");
    root.style.removeProperty("--wallet-viewport-top");
  };
}

export function useMobilePopupViewport() {
  useLayoutEffect(() => {
    if (!isMobileShell()) return;
    return trackMobilePopupViewport(window, document.documentElement);
  }, []);
}
