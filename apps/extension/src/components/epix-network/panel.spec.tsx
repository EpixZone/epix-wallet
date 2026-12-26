import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { IntlProvider } from "react-intl";
import { ThemeProvider } from "styled-components";
import messages from "../../languages/en.json";
import { EpixNetworkPanel } from "./panel";
import { useEpixStatus } from "./use-epix-status";

jest.mock("../../utils", () => jest.requireActual("../../utils/fragment"));
jest.mock("../../styles", () => jest.requireActual("../../styles/colors"));
jest.mock("./use-epix-status", () => ({
  ...jest.requireActual("./use-epix-status"),
  useEpixStatus: jest.fn(),
}));

it.each([false, true])(
  "links the wallet warning to the Tor switch only when routing is on (rounded %s)",
  (rounded) => {
    const render = (torClearnet: boolean) => {
      jest.mocked(useEpixStatus).mockReturnValue({
        available: true,
        status: { tor_status: "Bootstrapping", tor_enabled: false },
        torClearnet,
        setTorClearnet: jest.fn(),
        refresh: jest.fn(),
      });
      return renderToStaticMarkup(
        <IntlProvider locale="en" messages={messages}>
          <ThemeProvider theme={{ mode: "dark" }}>
            <EpixNetworkPanel rounded={rounded} />
          </ThemeProvider>
        </IntlProvider>
      );
    };
    const warning = messages["page.setting.epix.tor.wallet-warning"];
    const on = render(true);
    expect(on).toContain(warning);
    expect(on).toMatch(
      /role="switch" aria-checked="true" aria-describedby="([^"]+)"[\s\S]*role="status" id="\1"/
    );
    const off = render(false);
    expect(off).toContain('aria-checked="false"');
    expect(off).not.toContain("aria-describedby");
    expect(off).not.toContain(warning);
  }
);
