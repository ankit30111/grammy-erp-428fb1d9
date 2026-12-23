/** What this person opened last from the search box, kept on this computer only. */
export interface Recent { to: string; title: string; note?: string; kind?: string }

const key = (user: string) => `erp-recent:${user}`;

export function readRecent(user: string): Recent[] {
  try { const v = JSON.parse(localStorage.getItem(key(user)) ?? "[]"); return Array.isArray(v) ? v.slice(0, 6) : []; } catch { return []; }
}

export function addRecent(user: string, item: Recent) {
  try { localStorage.setItem(key(user), JSON.stringify([item, ...readRecent(user).filter((r) => r.to !== item.to)].slice(0, 6))); } catch { /* private window */ }
}
