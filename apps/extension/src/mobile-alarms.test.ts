import { createAlarms } from "./mobile-alarms";

describe("mobile shell alarms", () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it("answers get() before and after create(), as the background expects", async () => {
    const alarms = createAlarms();
    await expect(alarms.get("endpoint-health")).resolves.toBeUndefined();
    alarms.create("endpoint-health", { periodInMinutes: 1 });
    await expect(alarms.get("endpoint-health")).resolves.toMatchObject({
      name: "endpoint-health",
      periodInMinutes: 1,
    });
  });

  it("fires a periodic alarm every period until cleared", async () => {
    const alarms = createAlarms();
    const seen: string[] = [];
    alarms.onAlarm.addListener((alarm: { name: string }) =>
      seen.push(alarm.name)
    );
    alarms.create("tick", { periodInMinutes: 1 });
    jest.advanceTimersByTime(60000);
    jest.advanceTimersByTime(60000);
    expect(seen).toEqual(["tick", "tick"]);
    await expect(alarms.clear("tick")).resolves.toBe(true);
    jest.advanceTimersByTime(120000);
    expect(seen).toEqual(["tick", "tick"]);
    await expect(alarms.get("tick")).resolves.toBeUndefined();
  });

  it("fires a one-shot alarm once and forgets it", async () => {
    const alarms = createAlarms();
    const seen: string[] = [];
    alarms.onAlarm.addListener((alarm: { name: string }) =>
      seen.push(alarm.name)
    );
    alarms.create("once", { delayInMinutes: 0.5 });
    jest.advanceTimersByTime(30000);
    jest.advanceTimersByTime(60000);
    expect(seen).toEqual(["once"]);
    await expect(alarms.getAll()).resolves.toEqual([]);
  });
});
