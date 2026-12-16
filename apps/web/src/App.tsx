import { useState } from 'react';
import { NavLink, Route, Routes, Navigate } from 'react-router-dom';
import { Workspace } from './pages/Workspace';
import { Automation } from './pages/Automation';
import { Login, AiTools, ReadView, Dashboard, Administration, Phone, Integrations, Ledger } from './pages/Tools';
const nav=[
  ['/','Geschäftsführung'],['/betrieb','Betriebsdaten'],['/erp','ERP und Vorgänge'],
  ['/telefon','Telefonprotokolle'],['/partner','Großhandel & Hersteller'],['/journal','Buchungsjournal'],['/ki','KI-Assistent'],['/automation','Automation'],
  ['/benutzer','Benutzer'],['/geraete','Geräte'],['/audit','Audit-Protokoll']
] as const;
export function App() {
  const [signed,setSigned]=useState(!!sessionStorage.getItem('maas_token'));
  if(!signed)return <Login onLogin={()=>setSigned(true)}/>;
  return <div className="layout"><aside className="sidebar"><div className="brand">MAAS Office AI</div>
    <nav className="nav">{nav.map(([to,label])=><NavLink key={to} to={to} end={to==='/'}>{label}</NavLink>)}</nav>
    <button onClick={()=>{sessionStorage.removeItem('maas_token');setSigned(false);}}>Abmelden</button>
  </aside><main className="main"><Routes>
    <Route path="/" element={<Dashboard/>}/><Route path="/betrieb" element={<Workspace section="native"/>}/>
    <Route path="/erp" element={<Workspace section="erp"/>}/><Route path="/ki" element={<AiTools/>}/>
    <Route path="/automation" element={<Automation/>}/><Route path="/telefon" element={<Phone/>}/>
    <Route path="/journal" element={<Ledger/>}/>
    <Route path="/partner" element={<Integrations/>}/>
    <Route path="/benutzer" element={<Administration type="users"/>}/><Route path="/geraete" element={<Administration type="devices"/>}/>
    <Route path="/audit" element={<ReadView title="Audit-Protokoll" path="/audit-logs"/>}/><Route path="*" element={<Navigate to="/" replace/>}/>
  </Routes></main></div>;
}
