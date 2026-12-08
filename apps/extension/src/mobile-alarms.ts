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
    const delayMs =
      info.when !== undefined
        ? Math.max(0, info.when - Date.now())
        : info.delayInMinutes !== undefined
        ? info.delayInMinutes * 60000
        : periodMs;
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
            for (const listener of [...onAlarm._listeners]) {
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
    get: async (name = "") => describe(name),
    getAll: async () =>
      [...alarms.keys()].map((name) => describe(name) as Alarm),
    clear: async (name = "") => clear(name),
    clearAll: async () => {
      const had = alarms.size > 0;
      for (const name of [...alarms.keys()]) clear(name);
      return had;
    },
    onAlarm,
  };
}
