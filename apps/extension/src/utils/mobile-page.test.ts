import { isMobilePage, isPopupPage } from "./mobile-page";

describe("pages that handle wallet requests", () => {
  it("treats the iOS mobile page like the popup", () => {
    expect(isPopupPage("/popup.html")).toBe(true);
    expect(isPopupPage("/EpixWallet/mobile.html")).toBe(true);
    expect(isMobilePage("/EpixWallet/mobile.html")).toBe(true);
  });

  it("keeps register and other pages out", () => {
    expect(isPopupPage("/register.html")).toBe(false);
    expect(isPopupPage("/EpixWallet/mobile-register.html")).toBe(false);
    expect(isPopupPage("/sidePanel.html")).toBe(false);
    expect(isMobilePage("/popup.html")).toBe(false);
  });
});
