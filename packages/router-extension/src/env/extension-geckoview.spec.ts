import assert from "assert";

import { ExtensionEnv } from "./extension";
import { InExtensionMessageRequester } from "../requester";

// GeckoView (the Epix Android shell) has no browser.windows. The wallet then
// opens its approval UI as a tab, and the page's request has to reach that tab.
describe("Interaction from a page on GeckoView", () => {
  const g = globalThis as any;
  let previous: any;

  beforeEach(() => {
    previous = g.browser;
    g.browser = {
      runtime: {
        id: "wallet-id",
        getURL: (path: string) => "https://wallet.keplr.app" + path,
      },
      tabs: {
        create: jest.fn(async () => ({ id: 7 })),
        update: jest.fn(),
        get: jest.fn(async () => ({ id: 7, status: "complete" })),
        onRemoved: { addListener: jest.fn(), removeListener: jest.fn() },
        onUpdated: { addListener: jest.fn() },
      },
    };
  });

  afterEach(() => {
    g.browser = previous;
    jest.restoreAllMocks();
  });

  it("sends the request to the tab the wallet opened", async () => {
    const send = jest
      .spyOn(InExtensionMessageRequester, "sendMessageToTab")
      .mockResolvedValue("approved" as never);
    const env = ExtensionEnv.produceEnv(
      { id: "page", url: "https://xauth.content.epix/" },
      {}
    );
    assert.strictEqual(env.isInternalMsg, false);

    const result = await env.requestInteraction("/sign", {
      type: "test",
    } as any);

    assert.strictEqual(result, "approved");
    assert.strictEqual(g.browser.tabs.create.mock.calls.length, 1);
    const url = g.browser.tabs.create.mock.calls[0][0].url as string;
    assert.ok(
      url.includes("popup.html#/sign") && url.includes("interaction=true")
    );
    assert.strictEqual(send.mock.calls[0][0], 7);
  });
});
