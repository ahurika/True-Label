export type SavedHistoryItem = { id: string; savedAt: string; };

const KEY = 'truelabel_saved_verifications';

export function getSavedHistoryIds(): SavedHistoryItem[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter(x => x && typeof x.id === 'string') : [];
  } catch { return []; }
}

export function addSavedHistoryId(id: string): SavedHistoryItem[] {
  if (typeof window === 'undefined') return [];
  const items = getSavedHistoryIds().filter(x => x.id !== id);
  items.unshift({ id, savedAt: new Date().toISOString() });
  const trimmed = items.slice(0, 50);
  localStorage.setItem(KEY, JSON.stringify(trimmed));
  return trimmed;
}

export function removeSavedHistoryId(id: string): SavedHistoryItem[] {
  if (typeof window === 'undefined') return [];
  const items = getSavedHistoryIds().filter(x => x.id !== id);
  localStorage.setItem(KEY, JSON.stringify(items));
  return items;
}
