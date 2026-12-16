import { NavLink, Route, Routes } from 'react-router-dom';
import { Page } from './components/Page';
import { Automation } from './pages/Automation';
import { ShkPro } from './pages/ShkPro';

const nav = [
  ['/', 'Geschäftsführung'],
  ['/backoffice', 'Backoffice'],
  ['/kunden', 'Kundenverwaltung'],
  ['/objekte-anlagen', 'Objekte & Anlagen'],
  ['/auftraege', 'Auftragsverwaltung'],
  ['/termine', 'Terminplanung'],
  ['/disposition', 'Monteur-Disposition'],
  ['/automation', 'Automation'],
  ['/shk-fachzentrum', 'SHK-Fachzentrum'],
  ['/material', 'Materialverwaltung'],
  ['/grosshandel-hersteller', 'Großhändler & Hersteller'],
  ['/telefon', 'KI-Telefonassistent'],
  ['/dokumente', 'Dokumentenverwaltung'],
  ['/agenten', 'KI-Agenten'],
  ['/system', 'Systemverwaltung'],
  ['/audit-datenschutz', 'Audit & Datenschutz']
] as const;

function Dashboard() {
  return <Page title="Geschäftsführung" subtitle="Tagesübersicht (synthetische Demo-Daten, keine Live-Anbindung)">
    <div className="grid">
      <div className="card"><div className="muted">Offene Servicefälle</div><div className="kpi">3</div></div>
      <div className="card"><div className="muted">Einsätze heute</div><div className="kpi">2</div></div>
      <div className="card"><div className="muted">Freigaben ausstehend</div><div className="kpi">1</div></div>
      <div className="card"><div className="muted">Systemstatus</div><div className="kpi">OK</div></div>
    </div>
    <div className="card"><strong>Hinweis:</strong> Sprint-2-Grundgerüst. Daten werden in Sprint 2/3 an API/DB angebunden. Keine produktiven Aktionen.</div>
  </Page>;
}

const simple = (title: string, subtitle: string, rows: string[]) => () => (
  <Page title={title} subtitle={subtitle}>
    <div className="card">
      <table><thead><tr><th>Bereich</th><th>Status</th></tr></thead><tbody>
        {rows.map(r => <tr key={r}><td>{r}</td><td><span className="badge">Grundstruktur angelegt</span></td></tr>)}
      </tbody></table>
    </div>
  </Page>
);

export function App() {
  return <div className="layout">
    <aside className="sidebar">
      <div className="brand">MAAS Office AI</div>
      <div className="muted" style={{color:'#b9c9df', marginBottom:12}}>Single Company · Local-first</div>
      <nav className="nav">
        {nav.map(([to,label]) => <NavLink key={to} to={to} end={to==='/'} className={({isActive})=>isActive?'active':''}>{label}</NavLink>)}
      </nav>
    </aside>
    <main className="main">
      <Routes>
        <Route path="/" element={<Dashboard/>} />
        <Route path="/backoffice" element={simple('Backoffice','Vorgänge, Rückrufe, interne Aufgaben',['Posteingang','Rückrufliste','Aufgaben'])()} />
        <Route path="/kunden" element={simple('Kundenverwaltung','Kundenstammdaten und Kontakte',['Kundenliste','Kontaktpersonen','Historie'])()} />
        <Route path="/objekte-anlagen" element={simple('Objekte & Anlagenverwaltung','Objekte, Anlagen, Seriennummern',['Objekte','Anlagen','Wartungshistorie'])()} />
        <Route path="/auftraege" element={simple('Auftragsverwaltung','Servicefälle und Arbeitsaufträge',['Servicefälle','Arbeitsaufträge','Status'])()} />
        <Route path="/termine" element={simple('Terminplanung','Einsatzplanung und Kalender',['Kalender','Terminstatus','Rückfragen'])()} />
        <Route path="/disposition" element={simple('Monteur-Disposition','Vorschläge und Zuweisungen (Freigabe nötig)',['Techniker','Touren','Einsatzvorschläge'])()} />
        <Route path="/shk-fachzentrum" element={<ShkPro/>} />
        <Route path="/automation" element={<Automation/>} />
        <Route path="/material" element={simple('Materialverwaltung','Materialstamm und Bestand (Grundstruktur)',['Materialstamm','Lagerbestand','Bedarf'])()} />
        <Route path="/grosshandel-hersteller" element={simple('Großhändler & Hersteller','Adapter-Verträge/Fixtures, keine Live-Bestellung',['Großhändler-Adapter','Hersteller-Adapter','Preis/Verfügbarkeit (Fixture)'])()} />
        <Route path="/telefon" element={simple('KI-Telefonassistent','Fixture-Modus, Aufzeichnung standardmäßig AUS',['Anrufliste','Zusammenfassungen','Eskalationsregeln'])()} />
        <Route path="/dokumente" element={simple('Dokumentenverwaltung','Dokumente und Nachweise',['Dokumentenliste','Upload (geplant)','Versionen'])()} />
        <Route path="/agenten" element={simple('KI-Agenten','Verträge/Registry, keine autonome Außenwirkung',['Agenten-Registry','Freigaben','Tool-Policies'])()} />
        <Route path="/system" element={simple('Systemverwaltung','Benutzer, Geräte, Rollen',['Benutzer','Geräte','Rollen/Berechtigungen'])()} />
        <Route path="/audit-datenschutz" element={simple('Audit & Datenschutz','Nachvollziehbarkeit und Datenschutzkontrollen',['Audit-Log','DSGVO-Kontrollen','Lösch-/Aufbewahrungsregeln'])()} />
      </Routes>
    </main>
  </div>;
}
