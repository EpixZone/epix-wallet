type Listener = (...args: any[]) => any;

// Timer-backed browser.alarms for the mobile shell. The background calls
// alarms.get() while it starts (endpoint health checks), so a missing get()
// threw and stopped the whole background before it listened for requests.
// Alarms live as long as this document, like a fresh background start.
type AlarmInfo = {
  when?: number;
  delayInMinutes?: number;
  periodInMinutes?: number;
};
type Alarm = { name: string; scheduledTime: number; periodInMinutes?: number };
export function createAlarms() {
  const listeners: Listener[] = [];
  const onAlarm = {
    addListener: (l: Listener) => listeners.push(l),
    removeListener: (l: Listener) => {
      const i = listeners.indexOf(l);
      if (i >= 0) listeners.splice(i, 1);
    },
    hasListener: (l: Listener) => listeners.includes(l),
    _listeners: listeners,
  };
  const alarms = new Map<
    string,
    { info: AlarmInfo; next: number; timer: ReturnType<typeof setTimeout> }
  >();
  const describe = (name: string): Alarm | undefined => {
    const entry = alarms.get(name);
    return entry
      ? {
          name,
          scheduledTime: entry.next,
          periodInMinutes: entry.info.periodInMinutes,
        }
      : undefined;
  };
  const clear = (name: string) => {
    const entry = alarms.get(name);
    if (!entry) return false;
    clearTimeout(entry.timer);
    alarms.delete(name);
    return true;
  };
  const create = (nameOrInfo?: string | AlarmInfo, maybeInfo?: AlarmInfo) => {
    const name = typeof nameOrInfo === "string" ? nameOrInfo : "";
    const info =
      (typeof nameOrInfo === "string" ? maybeInfo : nameOrInfo) || {};
    clear(name);
    const periodMs = (info.periodInMinutes || 0) * 60000;
    let delayMs = periodMs;
    if (info.when !== undefined) {
      delayMs = Math.max(0, info.when - Date.now());
    } else if (info.delayInMinutes !== undefined) {
      delayMs = info.delayInMinutes * 60000;
    }
    const schedule = (ms: number) => {
      const entry = {
        info,
        next: Date.now() + ms,
        timer: setTimeout(() => {
          const alarm = describe(name);
          if (periodMs > 0) {
            schedule(periodMs);
          } else {
            alarms.delete(name);
          }
          if (alarm) {
            // A snapshot, so a listener that removes itself does not change
            // the set being iterated.
            const listeners = Array.from(onAlarm._listeners);
            for (const listener of listeners) {
              listener(alarm);
            }
          }
        }, ms),
      };
      alarms.set(name, entry);
    };
    schedule(delayMs);
  };
  return {
    create,
    // browser.alarms methods return promises.
    get: (name = "") => Promise.resolve(describe(name)),
    getAll: () =>
      Promise.resolve(
        Array.from(alarms.keys(), (name) => describe(name) as Alarm)
      ),
    clear: (name = "") => Promise.resolve(clear(name)),
    clearAll: () => {
      const had = alarms.size > 0;
      // Deleting the current key while iterating a Map is safe.
      for (const name of alarms.keys()) clear(name);
      return Promise.resolve(had);
    },
    onAlarm,
  };
}
