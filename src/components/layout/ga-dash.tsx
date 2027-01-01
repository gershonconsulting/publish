"use client";

import { useEffect } from "react";

/** The Gershon dashboard standard (public/ga-dash.js, the same file in every platform): raised tiles,
 *  numbers that count up, dials and bars that move. Loaded after React has taken over the page.
 *  Mark a tile with data-ga-tile and its number with data-ga-value; data-ga-grow / data-ga-rise for bars.
 *  A tile with its own verdict colour passes it as the CSS variable --ga-fill. */
export function GaDash() {
  useEffect(() => {
    type Kit = { start: (c: Record<string, string>) => (() => void) | undefined };
    const win = window as unknown as { GADash?: Kit };
    let stop: (() => void) | undefined, left = false;
    const go = () => {
      if (!left) stop = win.GADash?.start({ tile: "[data-ga-tile]", value: "[data-ga-value]", grow: "[data-ga-grow]", rise: "[data-ga-rise]" });
    };
    if (win.GADash) go();
    else {
      const s = document.createElement("script");
      s.src = "/ga-dash.js?v=1.0.0";
      s.onload = go;
      document.head.appendChild(s);
    }
    return () => { left = true; stop?.(); };
  }, []);
  return null;
}
