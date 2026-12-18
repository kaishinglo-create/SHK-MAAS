export type SelectorItem = { id: string; label: string };
export type SelectorResult<T> = { items: T[]; page: number; pageSize: number; total: number; totalPages: number };

export type SelectorState<T> = {
  open: boolean;
  qDraft: string;
  q: string;
  page: number;
  items: T[];
  totalPages: number;
  loading: boolean;
  error: string | null;
  requestSeq: number;
  appliedSeq: number;
  parentKey: string;
  pendingId: string | null;
};

export function initialSelectorState<T>(parentKey = ''): SelectorState<T> {
  return { open:false, qDraft:'', q:'', page:1, items:[], totalPages:1, loading:false, error:null, requestSeq:0, appliedSeq:0, parentKey, pendingId:null };
}

export function openSelector<T>(s: SelectorState<T>, parentKey: string): SelectorState<T> {
  // if parent changed, reset list state
  if (s.parentKey !== parentKey) {
    return { ...initialSelectorState<T>(parentKey), open:true };
  }
  return { ...s, open:true, error:null };
}

export function closeSelector<T>(s: SelectorState<T>): SelectorState<T> {
  return { ...s, open:false, loading:false, error:null, pendingId:null };
}

export function beginSearch<T>(s: SelectorState<T>): SelectorState<T> {
  return { ...s, q: s.qDraft, page:1, requestSeq: s.requestSeq + 1, loading:true, error:null };
}
export function beginPageChange<T>(s: SelectorState<T>, page: number): SelectorState<T> {
  return { ...s, page, requestSeq: s.requestSeq + 1, loading:true, error:null };
}
export function beginReload<T>(s: SelectorState<T>): SelectorState<T> {
  return { ...s, requestSeq: s.requestSeq + 1, loading:true, error:null };
}
export function setDraft<T>(s: SelectorState<T>, qDraft: string): SelectorState<T> { return { ...s, qDraft }; }
export function setPending<T>(s: SelectorState<T>, id: string): SelectorState<T> { return { ...s, pendingId: id }; }

export function applyResult<T>(s: SelectorState<T>, seq: number, result: SelectorResult<T>): SelectorState<T> {
  if (seq !== s.requestSeq) return s; // stale
  return { ...s, items: result.items, totalPages: result.totalPages || 1, page: result.page || s.page, loading:false, error:null, appliedSeq: seq };
}
export function applyError<T>(s: SelectorState<T>, seq: number, message: string): SelectorState<T> {
  if (seq !== s.requestSeq) return s; // stale
  return { ...s, loading:false, error: message };
}
export function invalidateForParentChange<T>(s: SelectorState<T>, parentKey: string): SelectorState<T> {
  if (s.parentKey === parentKey) return s;
  return { ...initialSelectorState<T>(parentKey) };
}

export function shouldApply(seq: number, currentSeq: number) { return seq === currentSeq; }
