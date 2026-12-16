import type { ReactNode } from 'react';
export function Page({ title, subtitle, children }: { title: string; subtitle?: string; children: ReactNode }) {
  return <div>
    <div style={{marginBottom:16}}>
      <h1 style={{margin:0, fontSize:28}}>{title}</h1>
      {subtitle && <div className="muted" style={{marginTop:6}}>{subtitle}</div>}
    </div>
    {children}
  </div>;
}
