import { useEffect, useRef, useState } from 'react';
import { apiFetch, ApiError } from '../api';
import { applyError, applyResult, beginPageChange, beginReload, beginSearch, closeSelector, initialSelectorState, invalidateForParentChange, openSelector, setDraft, setPending, type SelectorItem, type SelectorState } from '../selectorLogic';

type Props = {
  label: string;
  kind: 'customer' | 'property' | 'asset';
  parentId?: string; // required for property(asset) parent filter
  disabled?: boolean;
  selected: SelectorItem | null;
  onSelect: (item: SelectorItem) => void;
  onClear: () => void;
};

function labelFor(kind: Props['kind'], row: any): string {
  if (kind === 'customer') return row.companyName || [row.firstName, row.lastName].filter(Boolean).join(' ') || row.id;
  if (kind === 'property') return `${row.name} (${[row.zip,row.city].filter(Boolean).join(' ') || 'ohne Ort'})`;
  return `${row.type}${row.model ? ' · '+row.model : ''}${row.serialNumber ? ' · SN '+row.serialNumber : ''}`;
}

function endpoint(kind: Props['kind'], q: string, page: number, parentId?: string) {
  const params = new URLSearchParams({ page: String(page), pageSize: '20' });
  if (q.trim()) params.set('q', q.trim());
  if (kind === 'property' && parentId) params.set('customerId', parentId);
  if (kind === 'asset' && parentId) params.set('propertyId', parentId);
  const base = kind === 'customer' ? '/customers' : kind === 'property' ? '/properties' : '/assets';
  return `${base}?${params.toString()}`;
}

export function MasterDataSelector({ label, kind, parentId, disabled, selected, onSelect, onClear }: Props) {
  const parentKey = `${kind}:${parentId || ''}`;
  const [st, setSt] = useState<SelectorState<any>>(initialSelectorState(parentKey));
  const stRef = useRef(st);
  stRef.current = st;
  const selectedRef = useRef(selected);
  selectedRef.current = selected;

  // invalidate when parent changes
  useEffect(() => {
    setSt(s => invalidateForParentChange(s, parentKey));
  }, [parentKey]);

  // resolve selected label by id if missing
  useEffect(() => {
    const sel = selected;
    if (!sel || sel.label !== 'Wird geladen…') return;
    const seq = ++stRef.current.requestSeq;
    // use seq guard via local cancelled flag
    let cancelled = false;
    (async () => {
      try {
        const base = kind === 'customer' ? '/customers' : kind === 'property' ? '/properties' : '/assets';
        const row = await apiFetch<any>(`${base}/${sel.id}`);
        if (cancelled) return;
        // only apply if still same selected id
        if (selectedRef.current?.id === sel.id) onSelect({ id: sel.id, label: labelFor(kind, row) });
      } catch {
        if (cancelled) return;
        if (selectedRef.current?.id === sel.id) onSelect({ id: sel.id, label: `ID ${sel.id.slice(0,8)}… (nicht auflösbar)` });
      }
    })();
    return () => { cancelled = true; void seq; };
  }, [selected?.id, selected?.label, kind]);

  async function runLoad(next: SelectorState<any>) {
    const seq = next.requestSeq;
    setSt(next);
    if ((kind === 'property' || kind === 'asset') && !parentId) {
      setSt(s => s.requestSeq === seq ? { ...s, loading:false, error: kind==='property' ? 'Bitte zuerst einen Kunden wählen.' : 'Bitte zuerst ein Objekt wählen.', items:[], totalPages:1 } : s);
      return;
    }
    try {
      const res = await apiFetch<any>(endpoint(kind, next.q, next.page, parentId));
      setSt(s => applyResult(s, seq, { items: res.items || [], page: res.page || next.page, pageSize: res.pageSize || 20, total: res.total || 0, totalPages: res.totalPages || 1 }));
    } catch (e) {
      const ae = e as ApiError;
      const msg = ae?.status === 401 || ae?.status === 403 ? 'Nicht berechtigt oder Sitzung abgelaufen.' : (ae?.body?.error || ae?.message || 'Fehler beim Laden.');
      setSt(s => applyError(s, seq, String(msg)));
    }
  }

  function onOpen() { const next = openSelector(stRef.current, parentKey); setSt(next); void runLoad(beginReload(next)); }
  function onClose() { setSt(s => closeSelector(s)); }
  function onSearch() { void runLoad(beginSearch(stRef.current)); }
  function onPage(p:number) { void runLoad(beginPageChange(stRef.current, p)); }

  function confirm() {
    const pending = st.items.find((x:any)=>x.id===st.pendingId);
    if (!pending) return;
    onSelect({ id: pending.id, label: labelFor(kind, pending) });
    setSt(s => closeSelector(s));
  }

  const needsParent = (kind==='property' || kind==='asset') && !parentId;

  return <div className="form" style={{gap:6}}>
    <label>{label}
      <div className="row">
        <input readOnly value={selected ? `${selected.label} (${selected.id.slice(0,8)}…)` : ''} placeholder={needsParent ? (kind==='property' ? 'Erst Kunde wählen' : 'Erst Objekt wählen') : 'Keine Auswahl'} />
        <button type="button" className="secondary" onClick={onOpen} disabled={disabled || needsParent}>Auswählen…</button>
        {selected && <button type="button" className="secondary" onClick={onClear} disabled={disabled}>Entfernen</button>}
      </div>
    </label>

    {st.open && <div className="card" style={{margin:0, background:'#fbfdff'}}>
      <div className="row" style={{justifyContent:'space-between'}}>
        <strong>{label} auswählen</strong>
        <button type="button" className="secondary" onClick={onClose}>Schließen</button>
      </div>
      <div className="row" style={{marginTop:8}}>
        <input placeholder="Suche" value={st.qDraft} onChange={e=>setSt(s=>setDraft(s,e.target.value))} />
        <button type="button" className="secondary" onClick={onSearch}>Suchen</button>
      </div>
      {st.loading && <p className="muted">Lade…</p>}
      {st.error && <div className="notice error">{st.error}</div>}
      {!st.loading && !st.error && st.items.length===0 && <p className="muted">Keine Treffer.</p>}
      {!st.error && st.items.length>0 && <table><tbody>
        {st.items.map((row:any)=>(
          <tr key={row.id} style={{background: st.pendingId===row.id ? '#eef6ff' : undefined, cursor:'pointer'}} onClick={()=>setSt(s=>setPending(s,row.id))}>
            <td><input type="radio" name={`sel-${kind}-${parentKey}`} checked={st.pendingId===row.id} onChange={()=>setSt(s=>setPending(s,row.id))} /></td>
            <td>{labelFor(kind,row)}</td>
          </tr>
        ))}
      </tbody></table>}
      <div className="row" style={{marginTop:8}}>
        <button type="button" className="secondary" disabled={st.loading || st.page<=1} onClick={()=>onPage(st.page-1)}>Vorherige</button>
        <span className="small muted">Seite {st.page} / {st.totalPages}</span>
        <button type="button" className="secondary" disabled={st.loading || st.page>=st.totalPages} onClick={()=>onPage(st.page+1)}>Nächste</button>
        <button type="button" onClick={confirm} disabled={!st.pendingId}>Übernehmen</button>
      </div>
    </div>}
  </div>;
}
