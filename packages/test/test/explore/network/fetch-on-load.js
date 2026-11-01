// (a module that asks the network as it loads: no run's request — the exploration stops, 14 D)
export const config = fetch('/api/config').catch(() => null)
