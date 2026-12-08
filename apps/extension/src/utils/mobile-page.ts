// The iOS shell serves the popup UI, the in-page background and the approvals
// as one document, mobile.html (see mobile-shim.ts). It must handle requests
// like popup.html does, and it cannot navigate to popup.html.
export const isMobilePage = (pathname: string) =>
  pathname.endsWith("/mobile.html");

export const isPopupPage = (pathname: string) =>
  pathname === "/popup.html" || isMobilePage(pathname);
