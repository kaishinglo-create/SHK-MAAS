import { test, expect, type Page, type BrowserContext } from '@playwright/test';

const WEB = process.env.E2E_BASE_WEB || 'http://127.0.0.1:4173';
const MONTEUR = process.env.E2E_BASE_MONTEUR || 'http://127.0.0.1:4174';
const API = process.env.E2E_BASE_API || 'http://127.0.0.1:3101';

// Synthetic test credentials (fixture prep) - not logged.
const BUERO = { email: 'buero@maas.local', password: 'Testpass123!', fingerprint: 'fp-buero-e2e-001' };
const MONTEUR_USER = { email: 'monteur@maas.local', password: 'Testpass123!', fingerprint: 'fp-monteur-e2e-001' };
const ADMIN = { email: 'admin@maas.local', password: 'Testpass123!', fingerprint: 'fp-admin-e2e-001' };

async function loginWeb(page: Page, user = BUERO) {
  await page.goto(WEB + '/auftraege');
  await expect(page.getByRole('heading', { name: 'Anmeldung erforderlich' })).toBeVisible();
  await page.getByLabel('E-Mail').fill(user.email);
  await page.getByLabel('Passwort').fill(user.password);
  await page.getByLabel('Gerätekennung (Fingerprint)').fill(user.fingerprint);
  await page.getByRole('button', { name: 'Anmelden' }).click();
  // Wait for logged-in shell (role badge or nav visible)
  await expect(page.getByRole('button', { name: 'Abmelden' })).toBeVisible();
}

async function logoutWeb(page: Page) {
  await page.getByRole('button', { name: 'Abmelden' }).click();
  await expect(page.getByRole('heading', { name: 'Anmeldung erforderlich' })).toBeVisible();
}

async function loginMonteur(page: Page, user = MONTEUR_USER) {
  await page.goto(MONTEUR + '/');
  await page.evaluate((fp) => localStorage.setItem('maas_monteur_device_fp', fp), user.fingerprint);
  await page.goto(MONTEUR + '/');
  await page.getByLabel('E-Mail').fill(user.email);
  await page.getByLabel('Passwort').fill(user.password);
  await page.getByLabel('Passwort').press('Tab'); // keyboard navigation
  await page.getByRole('button', { name: 'Anmelden' }).press('Enter'); // keyboard submit (accessibility evidence)
  await expect(page.getByText('nur eigene zugewiesene Aufträge')).toBeVisible();
}

// --- Fixture prep helpers (explicit): API setup, NOT tested business transitions ---
async function apiLogin(email: string, password: string, fingerprint: string) {
  const res = await fetch(API + '/auth/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password, deviceFingerprint: fingerprint }) });
  if (!res.ok) throw new Error('fixture login failed ' + res.status);
  return (await res.json()).token as string;
}
async function api(token: string, method: string, path: string, body?: any) {
  const res = await fetch(API + path, { method, headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` }, body: body === undefined ? undefined : JSON.stringify(body) });
  const txt = await res.text();
  let j: any = {};
  try { j = txt ? JSON.parse(txt) : {}; } catch { j = { raw: txt }; }
  if (!res.ok) throw new Error(`fixture ${method} ${path} failed ${res.status}: ${txt}`);
  return j;
}
async function fixtureIds() {
  const token = await apiLogin(BUERO.email, BUERO.password, BUERO.fingerprint);
  const cust = await api(token, 'GET', '/customers?query=' + encodeURIComponent('Zzz Letzter') + '&take=5');
  const customer = (cust.items || []).find((c: any) => c.companyName === 'Zzz Letzter Kunde GmbH');
  if (!customer) throw new Error('fixture customer not found');
  const props = await api(token, 'GET', '/properties?customerId=' + customer.id);
  let property = (props.items || []).find((p: any) => p.name === 'Hauptobjekt');
  if (!property) property = await api(token, 'POST', '/properties', { customerId: customer.id, name: 'Hauptobjekt', address: { street: 'Testweg 1', zip: '12345', city: 'Berlin', country: 'DE' } });
  const assets = await api(token, 'GET', '/assets?propertyId=' + property.id);
  let asset = (assets.items || []).find((a: any) => a.type === 'Gastherme');
  if (!asset) asset = await api(token, 'POST', '/assets', { propertyId: property.id, type: 'Gastherme', model: 'Vitodens', serialNumber: 'SN-E2E-FIXTURE' });
  // monteur user id (fixture)
  const users = await api(token, 'GET', '/users/assignable');
  const list = Array.isArray(users) ? users : (users.items || []);
  const monteur = list.find((u: any) => (u.email === MONTEUR_USER.email) || ((u.displayName || '').includes('Monteur')));
  const monteurId = monteur?.id || monteur?.userId;
  // material
  const mats = await api(token, 'GET', '/materials/stock');
  const material = (mats.items || []).find((m: any) => m.sku === 'MAT-E2E-001') || (mats.items || [])[0];
  return { token, customer, property, asset, monteurId, material };
}

async function createServiceCaseFixture(name: string) {
  const fx = await fixtureIds();
  const sc = await api(fx.token, 'POST', '/service-cases', { customerId: fx.customer.id, propertyId: fx.property.id, assetId: fx.asset.id, title: name, description: 'Fixture Servicefall', priority: 'NORMAL' });
  return { ...fx, serviceCase: sc };
}

async function createAssignedOrderFixture(name: string) {
  const fx = await createServiceCaseFixture(name);
  const wo = await api(fx.token, 'POST', '/work-orders', { serviceCaseId: fx.serviceCase.id, customerId: fx.customer.id, propertyId: fx.property.id, assetId: fx.asset.id, title: name, description: 'Fixture Auftrag' });
  if (fx.monteurId) await api(fx.token, 'PATCH', `/work-orders/${wo.id}`, { assignedUserId: fx.monteurId, expectedUpdatedAt: wo.updatedAt });
  const wo2 = await api(fx.token, 'GET', `/work-orders/${wo.id}`);
  return { ...fx, workOrder: wo2 };
}

test.describe('MAAS Browser Acceptance', () => {
  test('Büro: Login/Logout + abgelaufene Sitzung', async ({ page }) => {
    await loginWeb(page);
    await logoutWeb(page);
    await page.evaluate(() => localStorage.setItem('maas_token', 'expired.invalid.token'));
    await page.goto(WEB + '/auftraege');
    await expect(page.getByRole('heading', { name: 'Anmeldung erforderlich' })).toBeVisible();
    await page.evaluate(() => localStorage.removeItem('maas_token'));
  });

  test('Büro: Kunde/Objekt/Anlage anlegen + Auswahl außerhalb erste 100', async ({ page }) => {
    await loginWeb(page);
    await page.getByRole('link', { name: 'Kundenverwaltung' }).click();
    await expect(page.getByRole('heading', { name: 'Kundenverwaltung' })).toBeVisible();
    // Create customer (UI action)
    await page.getByLabel('Firma (optional)').fill('Browser GmbH');
    await page.getByLabel('Vorname *').fill('Browser');
    await page.getByLabel('Nachname *').fill('Testkunde');
    await page.getByLabel('E-Mail').fill('browser@example.test');
    await page.getByRole('button', { name: 'Speichern' }).first().click();
    await expect(page.getByText('Kunde angelegt.')).toBeVisible();
    // Selection outside first 100 (seeded fixture) via real UI search/select
    await page.getByPlaceholder('Suche Kunde').fill('Zzz Letzter');
    await page.getByRole('button', { name: 'Suchen' }).first().click();
    await expect(page.getByRole('cell', { name: 'Zzz Letzter Kunde GmbH' })).toBeVisible();
    await page.getByRole('cell', { name: 'Zzz Letzter Kunde GmbH' }).click();
    await expect(page.locator('tr').filter({ hasText: 'Zzz Letzter Kunde GmbH' })).toBeVisible();
    // Create property (UI)
    await page.getByRole('link', { name: 'Objekte & Anlagen' }).click();
    await expect(page.getByRole('heading', { name: 'Objekte & Anlagen' })).toBeVisible();
    await page.locator('label:has-text("Kunde *") select').first().selectOption({ label: 'Zzz Letzter Kunde GmbH' });
    await page.getByLabel('Objektname *').fill('Hauptobjekt UI');
    await page.getByLabel('Straße *').fill('Testweg 1');
    await page.getByLabel('PLZ *').fill('12345');
    await page.getByLabel('Ort *').fill('Berlin');
    await page.locator('form').filter({ hasText: 'Objektname *' }).getByRole('button', { name: 'Speichern' }).click();
    await expect(page.getByText('Objekt angelegt.')).toBeVisible();
    // Create asset (UI)
    const objSelect = page.locator('label:has-text("Objekt *") select');
    const opt = objSelect.locator('option', { hasText: 'Hauptobjekt UI' }).first();
    const val = await opt.getAttribute('value');
    await objSelect.selectOption(val!);
    await page.getByLabel('Typ *').fill('Gastherme');
    await page.getByLabel('Modell').fill('Vitodens');
    await page.getByLabel('Seriennummer').fill('SN-BROWSER-001');
    await page.locator('form').filter({ hasText: 'Seriennummer' }).getByRole('button', { name: 'Speichern' }).click();
    await expect(page.getByText('Anlage angelegt.')).toBeVisible();
  });

  test('Büro: Servicefall anlegen, bearbeiten und Versionskonflikt', async ({ browser }) => {
    // Fixture prep (explicit): ensure customer/property/asset exist.
    await fixtureIds();
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const page = await context.newPage();
    await loginWeb(page);
    await page.getByRole('link', { name: 'Auftragsverwaltung' }).click();
    await expect(page.getByRole('heading', { name: 'Servicefälle & Workflow' })).toBeVisible();

    // UI: select customer (outside first 100)
    await page.getByRole('button', { name: 'Auswählen…' }).nth(0).click();
    const kundeDialog = page.locator('.card').filter({ hasText: 'Kunde' }).filter({ hasText: 'auswählen' }).first();
    await kundeDialog.getByPlaceholder('Suche').fill('Zzz Letzter');
    await kundeDialog.getByRole('button', { name: 'Suchen' }).click();
    await kundeDialog.getByText('Zzz Letzter Kunde GmbH', { exact: true }).click();
    await kundeDialog.getByRole('button', { name: 'Übernehmen' }).click();
    // UI: select property
    await page.locator('label', { hasText: 'Objekt' }).getByRole('button', { name: 'Auswählen…' }).first().click();
    const objektDialog = page.locator('.card').filter({ hasText: 'Objekt' }).filter({ hasText: 'auswählen' }).first();
    await objektDialog.getByPlaceholder('Suche').fill('Hauptobjekt');
    await objektDialog.getByRole('button', { name: 'Suchen' }).click();
    await objektDialog.getByText('Hauptobjekt', { exact: false }).first().click();
    await objektDialog.getByRole('button', { name: 'Übernehmen' }).click();
    // UI: select asset
    await page.locator('label', { hasText: 'Anlage' }).getByRole('button', { name: 'Auswählen…' }).first().click();
    const anlageDialog = page.locator('.card').filter({ hasText: 'Anlage' }).filter({ hasText: 'auswählen' }).first();
    await anlageDialog.getByRole('button', { name: 'Suchen' }).click();
    await anlageDialog.getByText('Gastherme', { exact: false }).first().click();
    await anlageDialog.getByRole('button', { name: 'Übernehmen' }).click();

    // UI: create service case
    const title = 'E2E Servicefall ' + Date.now();
    await page.getByLabel('Titel *').fill(title);
    await page.getByLabel('Beschreibung').fill('Initialbeschreibung');
    await page.getByRole('button', { name: 'Servicefall anlegen' }).click();
    await expect(page.getByRole('cell', { name: title })).toBeVisible();

    // UI: edit
    await page.getByRole('cell', { name: title }).click();
    await page.getByRole('button', { name: 'Servicefall bearbeiten' }).click();
    const editForm = page.locator('form').filter({ hasText: 'Abbrechen' }).first();
    await editForm.getByLabel('Beschreibung *').fill('Beschreibung geändert');
    await editForm.getByRole('button', { name: 'Speichern' }).click();
    await expect(page.getByText('Beschreibung geändert')).toBeVisible();

    // UI: version conflict - stale save via two browser contexts on same case
    await page.getByRole('button', { name: 'Servicefall bearbeiten' }).click();
    const editForm2 = page.locator('form').filter({ hasText: 'Abbrechen' }).first();
    await editForm2.getByLabel('Titel *').fill(title + ' STALE');
    const page2 = await context.newPage();
    await page2.goto(WEB + '/auftraege');
    await expect(page2.getByText('Servicefälle & Workflow')).toBeVisible();
    await page2.getByRole('cell', { name: title }).click();
    await page2.getByRole('button', { name: 'Servicefall bearbeiten' }).click();
    const editFormP2 = page2.locator('form').filter({ hasText: 'Abbrechen' }).first();
    await editFormP2.getByLabel('Titel *').fill(title + ' V2');
    await editFormP2.getByRole('button', { name: 'Speichern' }).click();
    await expect(page2.getByText(title + ' V2')).toBeVisible();
    await page2.close();
    // stale save should show conflict
    await editForm2.getByRole('button', { name: 'Speichern' }).click();
    await expect(page.locator('.notice').filter({ hasText: /Konflikt|Versionskonflikt/i }).first()).toBeVisible();
    await context.close();
  });

  test('Büro: Angebot -> Version -> dokumentierte Entscheidung -> Auftrag -> Zuweisung', async ({ page }) => {
    // Fixture prep (explicit): service case exists.
    const fx = await createServiceCaseFixture('E2E Quote Case ' + Date.now());
    await loginWeb(page);
    await page.getByRole('link', { name: 'Angebote (Entwürfe)' }).click();
    await expect(page.getByRole('heading', { name: 'Angebote (Entwürfe)' })).toBeVisible();

    // UI: select customer
    await page.getByRole('button', { name: 'Auswählen…' }).nth(0).click();
    const kundeDialog = page.locator('.card').filter({ hasText: 'Kunde' }).filter({ hasText: 'auswählen' }).first();
    await kundeDialog.getByPlaceholder('Suche').fill('Zzz Letzter');
    await kundeDialog.getByRole('button', { name: 'Suchen' }).click();
    await kundeDialog.getByText('Zzz Letzter Kunde GmbH', { exact: true }).click();
    await kundeDialog.getByRole('button', { name: 'Übernehmen' }).click();

    // UI: link service case (required for transfer)
    await page.locator('label:has-text("Servicefall (optional)") select').selectOption(fx.serviceCase.id);

    // UI: fill quote draft
    await page.getByLabel('Titel').fill('E2E Angebot ' + Date.now());
    await page.getByLabel('Notizen').fill('Browser-Test Angebot');
    // line 1 defaults exist
    await page.getByLabel('Beschreibung').fill('Arbeitszeit');
    await page.getByLabel('Menge').first().fill('2.000');
    await page.getByLabel('Einzelpreis (Cent, EUR)').first().fill('9500');
    await page.getByRole('button', { name: 'Entwurf speichern' }).click();
    await expect(page.getByText('Angebotsentwurf angelegt')).toBeVisible();

    // UI: approve version (real transition)
    await page.getByRole('button', { name: 'Aktuellen Entwurf als Version freigeben' }).click();
    await expect(page.getByText('Version eingefroren')).toBeVisible();

    // UI: document external decision (real transition)
    await page.getByLabel('Referenz *').fill('MAIL-E2E-001');
    await page.getByLabel('Notiz', { exact: true }).fill('Dokumentierte externe Entscheidung (Test)');
    await page.getByRole('button', { name: 'Entscheidung speichern' }).click();
    await expect(page.getByText('Kundenentscheidung dokumentiert')).toBeVisible();

    // UI: transfer to work order (real transition)
    await page.getByRole('button', { name: 'In Auftrag übernehmen' }).click();
    await expect(page.getByText(/Auftrag aus angenommener Fassung erstellt|bereits vorhanden/)).toBeVisible();

    // UI: assign in OfficeFlow (real transition)
    await page.getByRole('link', { name: 'Auftragsverwaltung' }).click();
    await expect(page.getByRole('heading', { name: 'Servicefälle & Workflow' })).toBeVisible();
    await page.getByRole('cell', { name: fx.serviceCase.title }).click();
    const assignSelect = page.locator('select').filter({ hasText: /nicht zugewiesen/ }).first();
    await expect(assignSelect).toBeVisible();
    const monteurOption = assignSelect.locator('option', { hasText: 'Max Monteur' }).first();
    const optVal = await monteurOption.getAttribute('value');
    if (optVal) await assignSelect.selectOption(optVal);
    await page.getByRole('button', { name: 'Zuweisung speichern' }).first().click();
    await expect(page.locator('.notice').filter({ hasText: /aktualisiert|Zuweisung/i }).first()).toBeVisible();
  });

  test('Monteur: eigener/fremder Auftrag, Start, Material, Bericht, schmaler Viewport + Tastatur', async ({ browser }) => {
    // Fixture prep (explicit): one assigned order and one foreign (unassigned) order.
    const own = await createAssignedOrderFixture('E2E Monteur Own ' + Date.now());
    const foreign = await createServiceCaseFixture('E2E Monteur Foreign ' + Date.now());
    // foreign work order (not assigned to monteur)
    await api(own.token, 'POST', '/work-orders', { serviceCaseId: foreign.serviceCase.id, customerId: foreign.customer.id, propertyId: foreign.property.id, assetId: foreign.asset.id, title: foreign.serviceCase.title, description: 'Foreign fixture' });

    const context = await browser.newContext({ viewport: { width: 390, height: 844 } }); // narrow viewport
    const page = await context.newPage();
    // Keyboard login (Tab/Enter) - schmaler Viewport + Tastaturbedienung
    await page.goto(MONTEUR + '/');
    await page.evaluate((fp) => localStorage.setItem('maas_monteur_device_fp', fp), MONTEUR_USER.fingerprint);
    await page.goto(MONTEUR + '/');
    await page.getByLabel('E-Mail').fill(MONTEUR_USER.email);
    await page.getByLabel('Passwort').fill(MONTEUR_USER.password);
    await page.getByLabel('Passwort').press('Tab'); // keyboard navigation
    await page.getByRole('button', { name: 'Anmelden' }).press('Enter'); // keyboard submit
    await expect(page.getByText('nur eigene zugewiesene Aufträge')).toBeVisible();

    // Own order visible, foreign not visible
    await expect(page.getByRole('button', { name: own.serviceCase.title })).toBeVisible();
    await expect(page.getByText(foreign.serviceCase.title)).toHaveCount(0);

    // Start work (UI)
    await page.getByRole('button', { name: own.serviceCase.title }).click();
    await expect(page.getByText('Arbeit starten')).toBeVisible();
    await page.getByRole('button', { name: 'Arbeit starten' }).click();
    await expect(page.getByText('Status: IN_PROGRESS').first()).toBeVisible();

    // Material consume (UI) - fixed to opened order
    await expect(page.getByText('Material (dieser Auftrag)')).toBeVisible();
    await page.getByLabel('Material').selectOption({ index: 1 }); // first real material
    await page.getByLabel('Menge').first().fill('3.000');
    await page.getByRole('button', { name: 'Verbrauch buchen' }).click();
    await expect(page.getByText('Materialverbrauch gebucht')).toBeVisible();
    await expect(page.locator('th', { hasText: 'Rückgabefähig' })).toBeVisible();

    // Material return (UI) - partial
    await page.getByLabel('Quell-Verbrauch').selectOption({ index: 1 });
    await page.locator('label:has-text("Menge") input').nth(1).fill('1.000');
    await page.getByRole('button', { name: 'Rückgabe buchen' }).click();
    await expect(page.getByText('Materialrückgabe gebucht')).toBeVisible();

    // Report draft + submit (UI)
    await page.getByLabel('Ausgeführte Arbeiten *').fill('Wartung ausgeführt, Material verbraucht und teilweise zurückgegeben.');
    await page.getByRole('button', { name: 'Entwurf speichern' }).click();
    await expect(page.getByText('Entwurf gespeichert')).toBeVisible();
    page.once('dialog', d => d.accept());
    await page.getByRole('button', { name: 'Bericht an Büro übergeben' }).click();
    await expect(page.getByText(/Bericht an Büro übergeben \(Server bestätigt\)|Zur Büroprüfung/i).first()).toBeVisible();

    await context.close();
  });

  test('Büro/Monteur: Berichtskorrektur -> neue Fassung -> interne Prüfung', async ({ browser }) => {
    // Fixture prep (explicit): assigned order with submitted report.
    const fx = await createAssignedOrderFixture('E2E Korrektur ' + Date.now());
    // fixture: start + report draft + submit via API (not the tested transition) - as assigned monteur
    const monteurToken = await apiLogin(MONTEUR_USER.email, MONTEUR_USER.password, MONTEUR_USER.fingerprint);
    await api(monteurToken, 'POST', `/work-orders/${fx.workOrder.id}/start`, { expectedUpdatedAt: fx.workOrder.updatedAt });
    const draft = await api(monteurToken, 'PUT', `/work-orders/${fx.workOrder.id}/report/draft`, { workDone: 'Erstbericht', openIssues: 'Offen', idempotencyKey: crypto.randomUUID() });
    const draftUpdatedAt = draft?.updatedAt || draft?.report?.updatedAt || draft?.revision?.updatedAt;
    await api(monteurToken, 'POST', `/work-orders/${fx.workOrder.id}/report/submit`, { workDone: 'Erstbericht', openIssues: 'Offen', startedAt: null, endedAt: null, durationMinutes: null, expectedUpdatedAt: draftUpdatedAt, idempotencyKey: crypto.randomUUID() });

    const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const office = await ctx.newPage();
    await loginWeb(office);
    await office.getByRole('link', { name: 'Auftragsverwaltung' }).click();
    await office.getByRole('cell', { name: fx.serviceCase.title }).click();
    await office.getByRole('button', { name: 'Status aktualisieren' }).click();
    await expect(office.getByText('Zur Büroprüfung').first()).toBeVisible();

    // UI: request correction (real transition)
    await office.getByLabel('Begründung (Pflicht bei Korrekturrückgabe)').fill('Bitte offene Punkte ergänzen');
    await office.getByRole('button', { name: 'Korrektur anfordern' }).click();
    await expect(office.locator('.notice').filter({ hasText: 'Korrektur angefordert' }).first()).toBeVisible();

    // Monteur: correct and resubmit (real UI transitions)
    const mCtx = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const mPage = await mCtx.newPage();
    await loginMonteur(mPage);
    await mPage.getByRole('button', { name: fx.serviceCase.title }).click();
    await expect(mPage.getByText('Korrektur angefordert', { exact: true })).toBeVisible();
    await mPage.getByLabel('Offene Punkte').fill('Keine offenen Punkte mehr.');
    await mPage.getByRole('button', { name: 'Entwurf speichern' }).click();
    await expect(mPage.getByText('Entwurf gespeichert')).toBeVisible();
    mPage.once('dialog', d => d.accept());
    const submitBtn = mPage.getByRole('button', { name: 'Korrigierten Bericht übergeben' }).or(mPage.getByRole('button', { name: 'Bericht an Büro übergeben' }));
    await submitBtn.click();
    await expect(mPage.getByText(/Bericht an Büro übergeben \(Server bestätigt\)|Zur Büroprüfung/i).first()).toBeVisible();

    // Office: review (real transition) - old revisions remain visible in history
    await office.getByRole('button', { name: 'Status aktualisieren' }).click();
    await office.getByRole('button', { name: 'Intern prüfen' }).click();
    await expect(office.locator('.notice').filter({ hasText: 'Intern geprüft' }).first()).toBeVisible();

    await mCtx.close();
    await ctx.close();
  });

  test('Büro: Rechnungsentwurf mit Herkunft/Ausgabesperre (kein Ausstellen)', async ({ page }) => {
    await fixtureIds(); // fixture prep
    // Admin-Rolle hat invoices:write/approve (Büro-Prozess, berechtigte Rolle)
    await loginWeb(page, { email: 'admin@maas.local', password: 'Testpass123!', fingerprint: 'fp-admin-e2e-001' });
    await page.getByRole('link', { name: 'Rechnungsentwürfe (intern)' }).click();
    await expect(page.getByRole('heading', { name: 'Rechnungsentwürfe (intern)' })).toBeVisible();

    // UI: select customer
    await page.getByRole('button', { name: 'Auswählen…' }).first().click();
    const dlg = page.locator('.card').filter({ hasText: 'Kunde' }).filter({ hasText: 'auswählen' }).first();
    await dlg.getByPlaceholder('Suche').fill('Zzz Letzter');
    await dlg.getByRole('button', { name: 'Suchen' }).click();
    await dlg.getByText('Zzz Letzter Kunde GmbH', { exact: true }).click();
    await dlg.getByRole('button', { name: 'Übernehmen' }).click();

    // UI: create invoice draft
    await page.getByLabel('Titel').fill('E2E Rechnung ' + Date.now());
    await page.getByLabel('Beschreibung *').fill('Wartungsarbeit');
    await page.getByLabel('Menge').fill('2.000');
    await page.getByLabel('Einzelpreis (Cent)').fill('9500');
    await page.getByRole('button', { name: 'Entwurf anlegen' }).click();
    await expect(page.getByText('Interner Rechnungsentwurf angelegt')).toBeVisible();
    await expect(page.getByText('Ausgabe gesperrt', { exact: false }).first()).toBeVisible();
    await expect(page.getByText(/Ausgestellt: nein \(erwartet\)/i)).toBeVisible();

    // UI: internal approval (real transition) - output lock must remain
    await page.getByRole('button', { name: 'Intern freigeben' }).click();
    await expect(page.getByText('Intern freigegeben')).toBeVisible();
    await expect(page.getByText(/Ausgabe gesperrt/i).first()).toBeVisible();
    await expect(page.getByText(/Ausgestellt: nein \(erwartet\)/i)).toBeVisible();
  });

  test('Büro: Zahlungseingang, gesperrte Zuordnung (kein Entwurfsziel), Storno', async ({ page }) => {
    await fixtureIds(); // fixture prep
    // Admin-Rolle hat payments:write (berechtigte Büro-Rolle)
    await loginWeb(page, { email: 'admin@maas.local', password: 'Testpass123!', fingerprint: 'fp-admin-e2e-001' });
    await page.getByRole('link', { name: 'Zahlungseingänge' }).click();
    await expect(page.getByRole('heading', { name: 'Zahlungseingänge (manuell)' })).toBeVisible();

    // UI: select customer
    await page.getByRole('button', { name: 'Auswählen…' }).first().click();
    const dlg = page.locator('.card').filter({ hasText: 'Kunde' }).filter({ hasText: 'auswählen' }).first();
    await dlg.getByPlaceholder('Suche').fill('Zzz Letzter');
    await dlg.getByRole('button', { name: 'Suchen' }).click();
    await dlg.getByText('Zzz Letzter Kunde GmbH', { exact: true }).click();
    await dlg.getByRole('button', { name: 'Übernehmen' }).click();

    // UI: create payment
    await page.getByLabel('Betrag (EUR) *').fill('100.00');
    await page.getByRole('button', { name: 'Zahlungseingang erfassen' }).click();
    await expect(page.getByText('Zahlungseingang erfasst')).toBeVisible();
    await expect(page.getByText('unzugeordnet').first()).toBeVisible();

    // UI: allocation blocked (no permissible target / draft not a claim)
    await page.getByRole('button', { name: 'Zuordnung prüfen' }).first().click();
    await expect(page.getByText(/Zuordnung blockiert|blockiert/i)).toBeVisible();

    // UI: reversal (real transition)
    page.once('dialog', d => d.accept('Fehlerhafte Erfassung E2E'));
    await page.getByRole('button', { name: 'Stornieren' }).first().click();
    await expect(page.locator('.notice').filter({ hasText: /storniert|Gegeneintrag/i }).first()).toBeVisible();
  });

  test('Büro: Workflow starten + Freigabe/Ablehnung (UI)', async ({ browser }) => {
    // Fixture prep
    const fx = await createServiceCaseFixture('E2E Workflow Reject ' + Date.now());
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const page = await context.newPage();
    await loginWeb(page);
    await page.getByRole('link', { name: 'Auftragsverwaltung' }).click();
    await page.getByRole('cell', { name: fx.serviceCase.title }).click();

    // UI: start workflow (real transition)
    await page.getByRole('button', { name: 'Workflow starten' }).click();
    await expect(page.getByText(/Workflow gestartet|angelegt|Wartet auf|gestartet/i).first()).toBeVisible();

    // UI: reject in approvals (select row then reject)
    await page.getByRole('link', { name: 'Freigaben' }).click();
    await expect(page.getByRole('heading', { name: /Freigaben/ }).first()).toBeVisible();
    await page.getByRole('button', { name: 'Aktualisieren' }).click();
    await expect(page.getByText('PENDING').first()).toBeVisible();
    await page.getByText('PENDING').first().click();
    const rejectBtn = page.getByRole('button', { name: 'Ablehnen' });
    await expect(rejectBtn).toBeVisible();
    await rejectBtn.click();
    await expect(page.getByText(/Abgelehnt|REJECTED/i).first()).toBeVisible();

    // Second case for approve flow
    const fx2 = await createServiceCaseFixture('E2E Workflow Approve ' + Date.now());
    await page.getByRole('link', { name: 'Auftragsverwaltung' }).click();
    await page.getByRole('cell', { name: fx2.serviceCase.title }).click();
    await page.getByRole('button', { name: 'Workflow starten' }).click();
    await expect(page.getByText(/Workflow gestartet|angelegt|Wartet auf|gestartet/i).first()).toBeVisible();
    await page.getByRole('link', { name: 'Freigaben' }).click();
    await expect(page.getByRole('heading', { name: /Freigaben/ }).first()).toBeVisible();
    await page.getByRole('button', { name: 'Aktualisieren' }).click();
    await expect(page.getByText('PENDING').first()).toBeVisible();
    await page.getByText('PENDING').first().click();
    const approveBtn = page.getByRole('button', { name: 'Freigeben' });
    await expect(approveBtn).toBeVisible();
    await approveBtn.click();
    await expect(page.getByText(/Freigegeben|APPROVED/i).first()).toBeVisible();
    await context.close();
  });

  test('Büro: STOP/Recovery über echten UI-Flow (separater Nachweis)', async ({ browser }) => {
    test.setTimeout(180000);
    // Explizite Fixture-Vorbereitung (kein UI-Übergangsbeweis): Servicefall + Workflow im Zustand
    // "genehmigt, aber nicht finalisiert" mit gültigen Schemawerten, damit der vorhandene UI-Recovery-Pfad
    // ("Ausführung fortsetzen") geprüft werden kann. STOP-Aktivierung/Blockierung/STOP-Aufhebung/Recovery erfolgen über UI.
    const fx = await createServiceCaseFixture('E2E STOP Recovery ' + Date.now());
    const token = await apiLogin(ADMIN.email, ADMIN.password, ADMIN.fingerprint);
    // Cleanup-Schutz: Kill-Switch-Status darf Folgetests nicht beeinflussen.
    await api(token, 'POST', '/system/kill-switch', { enabled: false }).catch(() => {});
    await api(token, 'POST', `/workflows/service-case/${fx.serviceCase.id}/start`, { idempotencyKey: crypto.randomUUID() });
    // Fixture-Prep (gültige Schemawerte, aus Engine-Vertrag abgeleitet): approval=APPROVED, approval-step=COMPLETED,
    // persist_work_order=PENDING, write_audit=PENDING, instance=RUNNING.
    const { execFileSync } = await import('node:child_process');
    const dbUrl = (process.env.DATABASE_URL || 'postgresql://postgres@127.0.0.1:55432/maas_e2e?schema=public').replace('?schema=public','');
    const psql = process.env.PSQL_BIN || '/usr/lib/postgresql/17/bin/psql';
    const caseId = fx.serviceCase.id;
    const sql = `
      DO $$
      DECLARE inst_id text;
      BEGIN
        SELECT id INTO inst_id FROM "WorkflowInstance" WHERE "businessKey"='${caseId}' ORDER BY "createdAt" DESC LIMIT 1;
        IF inst_id IS NULL THEN RAISE EXCEPTION 'no instance'; END IF;
        UPDATE "ApprovalRequest" SET status='APPROVED', "decidedAt"=now(), "decidedBy"=(SELECT id FROM "User" WHERE email='admin@maas.local' LIMIT 1)
          WHERE "instanceId"=inst_id AND "stepKey"='approval' AND status='PENDING';
        UPDATE "WorkflowStep" SET status='COMPLETED', "completedAt"=now() WHERE "instanceId"=inst_id AND "stepKey"='approval';
        UPDATE "WorkflowStep" SET status='PENDING', "startedAt"=NULL, "completedAt"=NULL, error=NULL WHERE "instanceId"=inst_id AND "stepKey"='persist_work_order';
        UPDATE "WorkflowStep" SET status='PENDING', "startedAt"=NULL, "completedAt"=NULL, error=NULL WHERE "instanceId"=inst_id AND "stepKey"='write_audit';
        UPDATE "WorkflowInstance" SET status='RUNNING', "currentStep"='persist_work_order', "completedAt"=NULL WHERE id=inst_id;
      END $$;`;
    execFileSync(psql, [dbUrl, '-v', 'ON_ERROR_STOP=1', '-c', sql], { stdio: 'pipe' });

    const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const page = await context.newPage();
    try {
    // UI: Login
    await loginWeb(page, { email: ADMIN.email, password: ADMIN.password, fingerprint: ADMIN.fingerprint });

    // UI: STOP aktivieren (Ausgangszustand per API-Reset = AUS; kein Toggle aus unbekanntem Zustand)
    await page.getByRole('link', { name: 'Automation' }).click();
    await expect(page.getByRole('heading', { name: 'Automation' })).toBeVisible();
    const stopBtn = page.getByRole('button', { name: 'Workflow-STOP aktivieren' });
    const liftBtn = page.getByRole('button', { name: 'Workflow-STOP aufheben' });
    // Warten auf geladenen Kill-Switch-Zustand (einer der beiden Buttons muss sichtbar sein)
    await expect(stopBtn.or(liftBtn)).toBeVisible();
    if (await liftBtn.isVisible()) {
      // Sollte nach API-Reset nicht vorkommen; deterministisch auf AUS bringen
      page.once('dialog', d => d.accept());
      await liftBtn.click();
      await expect(stopBtn).toBeVisible();
    }
    page.once('dialog', d => d.accept());
    await stopBtn.click();
    await expect(page.getByText('Workflow-STOP aktiviert')).toBeVisible();
    await expect(liftBtn).toBeVisible();

    // UI: blockierte Aktion nachweisen (Ausführung fortsetzen muss wegen STOP blockiert werden)
    await page.getByRole('link', { name: 'Auftragsverwaltung' }).click();
    await expect(page.getByRole('heading', { name: 'Servicefälle & Workflow' })).toBeVisible({ timeout: 15000 });
    await page.getByPlaceholder('Suche Titel/Beschreibung').fill(fx.serviceCase.title);
    await page.getByRole('button', { name: 'Suchen' }).click();
    await expect(page.getByRole('cell', { name: fx.serviceCase.title })).toBeVisible({ timeout: 15000 });
    await page.getByRole('cell', { name: fx.serviceCase.title }).click();
    await page.getByRole('button', { name: 'Status aktualisieren' }).click();
    const recoverBtn = page.getByRole('button', { name: 'Ausführung fortsetzen' });
    await expect(recoverBtn).toBeVisible();
    await recoverBtn.click();
    await expect(page.locator('.notice').filter({ hasText: /Workflow-Stopp aktiv|blockiert|nicht fortgesetzt/i }).first()).toBeVisible();

    // UI: STOP aufheben
    await page.getByRole('link', { name: 'Automation' }).click();
    const liftBtn2 = page.getByRole('button', { name: 'Workflow-STOP aufheben' });
    await expect(liftBtn2).toBeVisible();
    page.once('dialog', d => d.accept());
    await liftBtn2.click();
    await expect(page.getByText('Workflow-STOP aufgehoben')).toBeVisible();

    // UI: Recovery tatsächlich klicken
    await page.getByRole('link', { name: 'Auftragsverwaltung' }).click();
    await expect(page.getByRole('heading', { name: 'Servicefälle & Workflow' })).toBeVisible({ timeout: 15000 });
    await page.getByPlaceholder('Suche Titel/Beschreibung').fill(fx.serviceCase.title);
    await page.getByRole('button', { name: 'Suchen' }).click();
    await expect(page.getByRole('cell', { name: fx.serviceCase.title })).toBeVisible({ timeout: 15000 });
    await page.getByRole('cell', { name: fx.serviceCase.title }).click();
    await page.getByRole('button', { name: 'Status aktualisieren' }).click();
    const recoverBtn2 = page.getByRole('button', { name: 'Ausführung fortsetzen' });
    await expect(recoverBtn2).toBeVisible();
    await recoverBtn2.click();
    await expect(page.locator('.notice').filter({ hasText: /Ausführung fortgesetzt|abgeschlossen|Recovery/i }).first()).toBeVisible();

    // Verifikation: genau 1 Auftrag/Termin, keine erneute Freigabe
    const woRes = await fetch(`${API}/work-orders`, { headers: { Authorization: `Bearer ${token}` } });
    const woJson: any = await woRes.json();
    const wos = (woJson.items || []).filter((w: any) => w.serviceCaseId === caseId);
    expect(wos.length).toBe(1);
    const apptRes = await fetch(`${API}/appointments`, { headers: { Authorization: `Bearer ${token}` } });
    const apptJson: any = await apptRes.json();
    const appts = (apptJson.items || []).filter((a: any) => a.workOrderId === wos[0].id);
    expect(appts.length).toBe(1);

    } finally {
      // Cleanup: STOP darf Folgetests nicht beeinflussen (auch bei Assertion-Fehler)
      await api(token, 'POST', '/system/kill-switch', { enabled: false }).catch(() => {});
      await context.close().catch(() => {});
    }
  });

  test('Büro: Reservierung, Bestellentwurf, Teilwareneingang (Material/Lager UI)', async ({ page }) => {
    // Fixture prep (explicit): assigned work order exists so reservation can target it.
    const fx = await createAssignedOrderFixture('E2E Material ' + Date.now());
    await loginWeb(page, { email: 'admin@maas.local', password: 'Testpass123!', fingerprint: 'fp-admin-e2e-001' });
    await page.getByRole('link', { name: 'Materialverwaltung' }).click();
    await expect(page.getByRole('heading', { name: 'Material / Lager (intern)' })).toBeVisible();

    // UI: select material and work order
    await page.locator('label:has-text("Material") select').first().selectOption({ index: 1 });
    // select work order by matching id fragment
    const woSelect = page.locator('label:has-text("Arbeitsauftrag") select');
    const woOption = woSelect.locator('option').filter({ hasText: fx.workOrder.id.slice(0, 8) }).first();
    const woVal = await woOption.getAttribute('value');
    if (woVal) await woSelect.selectOption(woVal);
    else await woSelect.selectOption({ index: 1 });
    await page.getByLabel('Menge').fill('2.000');

    // UI: reserve (real transition)
    await page.getByRole('button', { name: 'Reservieren' }).click();
    await expect(page.getByText('Reservierung angelegt')).toBeVisible();
    await expect(page.getByText('ACTIVE').first()).toBeVisible();

    // UI: create purchase order draft (real transition)
    await page.locator('label:has-text("Lieferant (Bestellentwurf)") select').selectOption({ index: 1 });
    await page.getByRole('button', { name: 'Internen Bestellentwurf anlegen' }).click();
    await expect(page.getByText(/Interner Bestellentwurf angelegt/)).toBeVisible();

    // UI: partial goods receipt (real transition) - prompt for quantity
    page.once('dialog', async d => { await d.accept('1.000'); });
    await page.getByRole('button', { name: 'Wareneingang buchen' }).first().click();
    await expect(page.getByText('Wareneingang gebucht')).toBeVisible();
  });

  test('Büro+Monteur: kompletter Kernablauf im Browser (End-to-End-Kette)', async ({ browser }) => {
    test.setTimeout(180000);
    // Fixture prep (explicit): property/asset exist.
    const fx = await fixtureIds();
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const page = await context.newPage();
    // Admin-Rolle für End-to-End-Kette (enthält benötigte Rechnungs-/Zahlungs-Berechtigungen).
    await loginWeb(page, { email: 'admin@maas.local', password: 'Testpass123!', fingerprint: 'fp-admin-e2e-001' });

    // UI: select seeded customer outside first 100
    await page.getByRole('link', { name: 'Kundenverwaltung' }).click();
    await page.getByPlaceholder('Suche Kunde').fill('Zzz Letzter');
    await page.getByRole('button', { name: 'Suchen' }).first().click();
    await expect(page.getByRole('cell', { name: 'Zzz Letzter Kunde GmbH' })).toBeVisible();
    await page.getByRole('cell', { name: 'Zzz Letzter Kunde GmbH' }).click();

    // UI: create service case
    await page.getByRole('link', { name: 'Auftragsverwaltung' }).click();
    await page.getByRole('button', { name: 'Auswählen…' }).nth(0).click();
    const kundeDialog = page.locator('.card').filter({ hasText: 'Kunde' }).filter({ hasText: 'auswählen' }).first();
    await kundeDialog.getByPlaceholder('Suche').fill('Zzz Letzter');
    await kundeDialog.getByRole('button', { name: 'Suchen' }).click();
    await kundeDialog.getByText('Zzz Letzter Kunde GmbH', { exact: true }).click();
    await kundeDialog.getByRole('button', { name: 'Übernehmen' }).click();
    await page.locator('label', { hasText: 'Objekt' }).getByRole('button', { name: 'Auswählen…' }).first().click();
    const objektDialog = page.locator('.card').filter({ hasText: 'Objekt' }).filter({ hasText: 'auswählen' }).first();
    await objektDialog.getByPlaceholder('Suche').fill('Hauptobjekt');
    await objektDialog.getByRole('button', { name: 'Suchen' }).click();
    await objektDialog.getByText('Hauptobjekt', { exact: false }).first().click();
    await objektDialog.getByRole('button', { name: 'Übernehmen' }).click();
    await page.locator('label', { hasText: 'Anlage' }).getByRole('button', { name: 'Auswählen…' }).first().click();
    const anlageDialog = page.locator('.card').filter({ hasText: 'Anlage' }).filter({ hasText: 'auswählen' }).first();
    await anlageDialog.getByRole('button', { name: 'Suchen' }).click();
    await anlageDialog.getByText('Gastherme', { exact: false }).first().click();
    await anlageDialog.getByRole('button', { name: 'Übernehmen' }).click();
    const caseTitle = 'E2E Kette ' + Date.now();
    await page.getByLabel('Titel *').fill(caseTitle);
    await page.getByLabel('Beschreibung').fill('Kettenablauf');
    await page.getByRole('button', { name: 'Servicefall anlegen' }).click();
    await expect(page.getByRole('cell', { name: caseTitle })).toBeVisible();

    // UI: edit + conflict
    await page.getByRole('cell', { name: caseTitle }).click();
    await page.getByRole('button', { name: 'Servicefall bearbeiten' }).click();
    const editForm = page.locator('form').filter({ hasText: 'Abbrechen' }).first();
    await editForm.getByLabel('Beschreibung *').fill('Kettenablauf geändert');
    await editForm.getByRole('button', { name: 'Speichern' }).click();
    await expect(page.getByText('Kettenablauf geändert')).toBeVisible();
    await page.getByRole('button', { name: 'Servicefall bearbeiten' }).click();
    const editForm2 = page.locator('form').filter({ hasText: 'Abbrechen' }).first();
    await editForm2.getByLabel('Titel *').fill(caseTitle + ' STALE');
    const page2 = await context.newPage();
    await page2.goto(WEB + '/auftraege');
    await expect(page2.getByRole('heading', { name: 'Servicefälle & Workflow' })).toBeVisible({ timeout: 15000 });
    await page2.getByPlaceholder('Suche Titel/Beschreibung').fill(caseTitle);
    await page2.getByRole('button', { name: 'Suchen' }).click();
    await expect(page2.getByRole('cell', { name: caseTitle })).toBeVisible({ timeout: 15000 });
    await page2.getByRole('cell', { name: caseTitle }).click();
    await page2.getByRole('button', { name: 'Servicefall bearbeiten' }).click();
    const editFormP2 = page2.locator('form').filter({ hasText: 'Abbrechen' }).first();
    await editFormP2.getByLabel('Titel *').fill(caseTitle + ' V2');
    await editFormP2.getByRole('button', { name: 'Speichern' }).click();
    await expect(page2.getByText(caseTitle + ' V2')).toBeVisible();
    await page2.close();
    await editForm2.getByRole('button', { name: 'Speichern' }).click();
    await expect(page.locator('.notice').filter({ hasText: /Konflikt|Versionskonflikt/i }).first()).toBeVisible();

    // UI: quote -> approve -> decision -> transfer
    await page.getByRole('link', { name: 'Angebote (Entwürfe)' }).click();
    const quoteForm = page.locator('.card').filter({ hasText: 'Angebotsentwurf' }).first();
    await quoteForm.getByRole('button', { name: 'Auswählen…' }).first().click();
    const k2 = quoteForm.locator('.card').filter({ hasText: 'auswählen' }).first();
    await expect(k2.getByRole('button', { name: 'Suchen' })).toBeVisible();
    await k2.getByPlaceholder('Suche').fill('Zzz Letzter');
    await k2.getByRole('button', { name: 'Suchen' }).click();
    await k2.getByText('Zzz Letzter Kunde GmbH', { exact: true }).click();
    await k2.getByRole('button', { name: 'Übernehmen' }).click();
    // link service case for transfer
    const caseSelect = page.locator('label:has-text("Servicefall (optional)") select');
    await expect(caseSelect.locator('option').nth(1)).toBeAttached({ timeout: 10000 });
    const caseOpt = caseSelect.locator('option', { hasText: caseTitle }).first();
    const caseOptVal = await caseOpt.getAttribute('value');
    if (caseOptVal) await caseSelect.selectOption(caseOptVal);
    else await caseSelect.selectOption({ index: 1 });
    await page.getByLabel('Titel').fill('Angebot Kette ' + Date.now());
    await page.getByLabel('Beschreibung').fill('Arbeit');
    await page.getByLabel('Menge').first().fill('1.000');
    await page.getByLabel('Einzelpreis (Cent, EUR)').first().fill('10000');
    await page.getByRole('button', { name: 'Entwurf speichern' }).click();
    await expect(page.getByText('Angebotsentwurf angelegt')).toBeVisible();
    await page.getByRole('button', { name: 'Aktuellen Entwurf als Version freigeben' }).click();
    await expect(page.getByText('Version eingefroren')).toBeVisible();
    await page.getByLabel('Referenz *').fill('MAIL-KETTE-001');
    await page.getByLabel('Notiz', { exact: true }).fill('Kettenentscheidung (Test)');
    await page.getByRole('button', { name: 'Entscheidung speichern' }).click();
    await expect(page.getByText('Kundenentscheidung dokumentiert')).toBeVisible();
    await page.getByRole('button', { name: 'In Auftrag übernehmen' }).click();
    await expect(page.getByText(/Auftrag aus angenommener Fassung erstellt|bereits vorhanden/)).toBeVisible();

    // UI: assign in OfficeFlow (navigate to case list, then select case by unique search)
    await page.goto(WEB + '/auftraege');
    await expect(page.getByRole('heading', { name: 'Servicefälle & Workflow' })).toBeVisible({ timeout: 15000 });
    await page.getByPlaceholder('Suche Titel/Beschreibung').fill(caseTitle);
    await page.getByRole('button', { name: 'Suchen' }).click();
    await expect(page.getByRole('cell', { name: caseTitle })).toBeVisible({ timeout: 15000 });
    await page.getByRole('cell', { name: caseTitle }).click();
    const assignSelect = page.locator('select').filter({ hasText: /nicht zugewiesen/ }).first();
    await expect(assignSelect).toBeVisible({ timeout: 15000 });
    const monteurOption = assignSelect.locator('option', { hasText: 'Max Monteur' }).first();
    const optVal = await monteurOption.getAttribute('value');
    if (optVal) await assignSelect.selectOption(optVal);
    await page.getByRole('button', { name: 'Zuweisung speichern' }).first().click();
    await expect(page.locator('.notice').filter({ hasText: /aktualisiert|Zuweisung/i }).first()).toBeVisible();

    // Monteur narrow viewport: start, material, report
    const mCtx = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const mPage = await mCtx.newPage();
    await loginMonteur(mPage);
    // find the assigned order for this case
    await expect(mPage.getByRole('heading', { name: 'Meine Aufträge' })).toBeVisible();
    await mPage.getByRole('button', { name: new RegExp(caseTitle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')) }).first().click();
    await mPage.getByRole('button', { name: 'Arbeit starten' }).click();
    await expect(mPage.getByText(/Status: IN_PROGRESS|IN_PROGRESS/).first()).toBeVisible();
    await mPage.getByLabel('Material').selectOption({ index: 1 });
    await mPage.getByLabel('Menge').first().fill('1.000');
    await mPage.getByRole('button', { name: 'Verbrauch buchen' }).click();
    await expect(mPage.getByText('Materialverbrauch gebucht')).toBeVisible();
    await mPage.getByLabel('Ausgeführte Arbeiten *').fill('Kette erledigt.');
    await mPage.getByRole('button', { name: 'Entwurf speichern' }).click();
    await expect(mPage.getByText('Entwurf gespeichert')).toBeVisible();
    mPage.once('dialog', d => d.accept());
    await mPage.getByRole('button', { name: 'Bericht an Büro übergeben' }).click();
    await expect(mPage.getByText(/Bericht an Büro übergeben \(Server bestätigt\)|Zur Büroprüfung/i).first()).toBeVisible();

    // Office review
    await page.getByRole('button', { name: 'Status aktualisieren' }).click();
    await page.getByRole('button', { name: 'Intern prüfen' }).click();
    await expect(page.locator('.notice').filter({ hasText: /Intern geprüft/i }).first()).toBeVisible();

    // Invoice + lock
    await page.getByRole('link', { name: 'Rechnungsentwürfe (intern)' }).click();
    const invForm = page.locator('.card').filter({ hasText: 'Ausgabe gesperrt' }).first();
    await invForm.getByRole('button', { name: 'Auswählen…' }).first().click();
    const k3 = invForm.locator('.card').filter({ hasText: 'auswählen' }).first();
    await expect(k3.getByRole('button', { name: 'Suchen' })).toBeVisible();
    await k3.getByPlaceholder('Suche').fill('Zzz Letzter');
    await k3.getByRole('button', { name: 'Suchen' }).click();
    await k3.getByText('Zzz Letzter Kunde GmbH', { exact: true }).click();
    await k3.getByRole('button', { name: 'Übernehmen' }).click();
    await page.getByLabel('Titel').fill('Rechnung Kette ' + Date.now());
    await page.getByLabel('Beschreibung *').fill('Arbeit');
    await page.getByLabel('Menge').fill('1.000');
    await page.getByLabel('Einzelpreis (Cent)').fill('10000');
    await page.getByRole('button', { name: 'Entwurf anlegen' }).click();
    await expect(page.getByText('Interner Rechnungsentwurf angelegt')).toBeVisible();
    await expect(page.getByText(/Ausgabe gesperrt/i).first()).toBeVisible();

    // Payment + blocked allocation + reversal
    await page.getByRole('link', { name: 'Zahlungseingänge' }).click();
    const payForm = page.locator('.card').filter({ hasText: 'Zahlungseingang erfassen' }).first();
    await payForm.getByRole('button', { name: 'Auswählen…' }).click();
    const k4 = payForm.locator('.card').filter({ hasText: 'auswählen' }).first();
    await k4.getByPlaceholder('Suche').fill('Zzz Letzter');
    await k4.getByRole('button', { name: 'Suchen' }).click();
    await k4.getByText('Zzz Letzter Kunde GmbH', { exact: true }).click();
    await k4.getByRole('button', { name: 'Übernehmen' }).click();
    await page.getByLabel('Betrag (EUR) *').fill('50.00');
    await page.getByRole('button', { name: 'Zahlungseingang erfassen' }).click();
    await expect(page.getByText('Zahlungseingang erfasst')).toBeVisible();
    await page.getByRole('button', { name: 'Zuordnung prüfen' }).first().click();
    await expect(page.getByText(/Zuordnung blockiert|blockiert/i).first()).toBeVisible();
    page.once('dialog', d => d.accept('Storno Kette'));
    await page.getByRole('button', { name: 'Stornieren' }).first().click();
    await expect(page.locator('.notice').filter({ hasText: /storniert|Gegeneintrag/i }).first()).toBeVisible();

    await mCtx.close();
    await context.close();
  });
});
