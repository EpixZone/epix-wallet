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
  "shows the saved Tor routing choice without a wallet notice (rounded %s)",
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
    for (const enabled of [true, false]) {
      const panel = render(enabled);
      expect(panel).toContain(messages["page.setting.epix.route-clearnet"]);
      expect(panel).toContain(`role="switch" aria-checked="${enabled}"`);
      expect(panel).not.toContain("aria-describedby");
      expect(panel).not.toContain('role="status"');
    }
  }
);
