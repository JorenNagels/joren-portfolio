/**
 * The clicks worth knowing about, sent to Umami (the script is loaded in components/Analytics.tsx).
 *
 * Umami counts page views by itself, so this is only for the things that are not a page of their own: which
 * poster on the street someone stopped at, which way out they took at the end. Nothing here says anything
 * about the reader — every property is one of the site's own ids — so the site stays cookieless and needs no
 * consent banner.
 *
 * It is deliberately quiet. Before the script has loaded, with it blocked by an ad blocker, or in the
 * headless browser that exports the PDF, `window.umami` is simply absent and the call does nothing.
 */
type Props = Record<string, string | number | boolean>;

declare global {
  interface Window {
    umami?: { track: (event: string, props?: Props) => void };
  }
}

export function track(event: string, props?: Props) {
  if (typeof window === 'undefined') return;
  window.umami?.track(event, props);
}
