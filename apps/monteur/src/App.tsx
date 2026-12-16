const items = ['Tagesaufträge','Kunden/Objekt','Checkliste','Materialbedarf (Entwurf)','Statusmeldung','Offline-Hinweis (geplant)'];
export function App() {
  return <main style={{fontFamily:'system-ui,Arial',padding:16,maxWidth:720,margin:'0 auto'}}>
    <h1>MAAS Monteur (PWA Grundstruktur)</h1>
    <p>Single Company · Gerätegebunden · Offline-Sync geplant. Keine produktiven Daten.</p>
    <ul>{items.map(i=><li key={i}>{i}</li>)}</ul>
    <p><small>Sprint 2: navigierbare/mobile Grundstruktur. Sync/API-Anbindung folgt.</small></p>
  </main>;
}
