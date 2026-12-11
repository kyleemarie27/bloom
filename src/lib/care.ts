import { useCallback, useEffect, useState } from "react";
import type { CareContact } from "../../shared/care";
import { api } from "./api";

/**
 * The care team, shared by both logins. One copy for the whole app (kept in memory and on the phone so
 * the Doctor page and Today open with it), refreshed quietly in the background.
 */
const KEY = "bloom-care";
let cache: CareContact[] | null = (() => {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? (JSON.parse(raw) as CareContact[]) : null;
  } catch {
    return null;
  }
})();
const listeners = new Set<(c: CareContact[]) => void>();
let inflight: Promise<void> | null = null;

function publish(list: CareContact[]) {
  cache = list;
  try { localStorage.setItem(KEY, JSON.stringify(list)); } catch { /* full or private mode */ }
  listeners.forEach((f) => f(list));
}

function refresh() {
  inflight ??= api.careContacts().then((r) => publish(r.contacts)).catch(() => {}).finally(() => { inflight = null; });
  return inflight;
}

export function useCare() {
  const [contacts, setContacts] = useState<CareContact[]>(cache ?? []);
  const [loaded, setLoaded] = useState(cache !== null);
  useEffect(() => {
    const f = (c: CareContact[]) => { setContacts(c); setLoaded(true); };
    listeners.add(f);
    refresh();
    return () => { listeners.delete(f); };
  }, []);
  const save = useCallback(async (c: CareContact) => {
    const { contact } = await api.saveContact(c);
    const list = cache ?? [];
    publish(list.some((x) => x.id === contact.id) ? list.map((x) => (x.id === contact.id ? contact : x)) : [...list, contact]);
    return contact;
  }, []);
  const remove = useCallback(async (id: number) => {
    await api.deleteContact(id);
    publish((cache ?? []).filter((x) => x.id !== id));
  }, []);
  return { contacts, loaded, save, remove };
}
