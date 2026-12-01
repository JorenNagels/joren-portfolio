'use client';

import Script from 'next/script';
import { useEffect } from 'react';
import { track } from '@/lib/track';

// The site's id at cloud.umami.is. It travels in the page's HTML on a public site, so it is not a secret;
// it only says which dashboard the counts belong to.
const WEBSITE_ID = '44fec5d4-b00b-4761-9e3b-255fc0a35ac1';

/**
 * Umami: page views, and one listener for every link that leads away from the page.
 *
 * The links are caught here, once, instead of an onClick on each one. Most of them sit in server components
 * (the plain page, the CV), which cannot carry a handler without becoming client components, and the street
 * repeats the same four links the plain page has. One listener covers all of them, and the ones added next
 * year, without a single call site to keep in step.
 *
 * It fires on capture so it still counts when something nearer the link swallows the click, and it never
 * calls preventDefault: the browser follows the link exactly as it would without this.
 */
export function Analytics() {
  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      const a = (e.target as HTMLElement | null)?.closest?.('a[href]') as HTMLAnchorElement | null;
      if (!a) return;

      const raw = a.getAttribute('href') ?? '';
      if (raw.startsWith('mailto:')) return track('link', { to: 'email', where: where(a) });

      // `a.href` is resolved against the page, so a relative href has an origin to compare.
      let url: URL;
      try {
        url = new URL(a.href);
      } catch {
        return;
      }
      if (url.origin !== location.origin) {
        return track('link', { to: url.hostname.replace(/^www\./, ''), href: url.href, where: where(a) });
      }
      // Of our own pages only the CV is worth an event. The rest is a page view already, and the language
      // switch is answered by the nl/en split of those page views.
      if (url.pathname.endsWith('/cv/')) return track('link', { to: 'cv', where: where(a) });
    };

    document.addEventListener('click', onClick, { capture: true });
    return () => document.removeEventListener('click', onClick, { capture: true });
  }, []);

  return <Script strategy="afterInteractive" src="https://cloud.umami.is/script.js" data-website-id={WEBSITE_ID} />;
}

/**
 * Which copy of the link was clicked. The street and the plain page carry the same four links, and only one
 * of the two is on screen (html.walk hides the plain one), so without this they would land in one pile.
 */
function where(a: HTMLAnchorElement) {
  if (a.closest('.plain')) return 'plain';
  return location.pathname.includes('/cv/') ? 'cv' : 'street';
}
