import { OutboxMutation } from '../types/stocktaking';
import { loadOutbox, saveOutbox } from './storage';

export function getPendingOutbox(): OutboxMutation[] {
  return loadOutbox();
}

export function enqueueOutboxMutation(
  mutation: Omit<OutboxMutation, 'id' | 'createdAt'>
): OutboxMutation[] {
  const current = loadOutbox();
  // Deduplicate identical docId + type so rapid quantity increments coalesce cleanly
  const filtered = current.filter(
    (m) => !(m.type === mutation.type && m.docId === mutation.docId && m.sessionId === mutation.sessionId)
  );
  const entry: OutboxMutation = {
    ...mutation,
    id: `mut_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
    createdAt: Date.now(),
  };
  const next = [...filtered, entry];
  saveOutbox(next);
  return next;
}

export function removeOutboxMutations(ids: string[]): OutboxMutation[] {
  if (ids.length === 0) return loadOutbox();
  const idSet = new Set(ids);
  const next = loadOutbox().filter((m) => !idSet.has(m.id));
  saveOutbox(next);
  return next;
}
