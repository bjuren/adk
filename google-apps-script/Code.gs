/**
 * Årdal Dartklubb – mottaker for eksport fra turneringsappen.
 *
 * Oppsett (én gang):
 *  1. Lag et nytt Google-regneark (f.eks. «ADK Dartstatistikk»).
 *  2. Utvidelser → Apps Script. Slett innholdet og lim inn hele denne filen.
 *  3. (Valgfritt) Sett SECRET under til et passord, og legg inn det samme i appen.
 *  4. Implementer → Ny implementering → Type: Nettapp.
 *       Kjør som: Meg   ·   Hvem har tilgang: Alle
 *  5. Godkjenn tilgangene, og kopier nettadressen som slutter på /exec.
 *  6. Lim adressen inn i appen under Innstillinger → Google Sheets.
 *
 * Endrer du skriptet senere: Implementer → Administrer implementeringer → rediger → Ny versjon.
 */

const SECRET = ''; // f.eks. 'årdal180' – tom = ingen kontroll

function doPost(e) {
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const data = JSON.parse(e.postData.contents);
    if (SECRET && data.secret !== SECRET) return json({ ok: false, error: 'Feil hemmelig nøkkel' });

    const ss = SpreadsheetApp.getActiveSpreadsheet();
    (data.sheets || []).forEach((s) => writeSheet(ss, s.name, s.rows));
    if (data.overview) upsertOverview(ss, data.overview);
    return json({ ok: true, sheets: (data.sheets || []).map((s) => s.name) });
  } catch (err) {
    return json({ ok: false, error: String(err) });
  } finally {
    lock.releaseLock();
  }
}

function doGet() {
  return json({ ok: true, message: 'ADK eksport er klar. Bruk appen for å sende data.' });
}

function writeSheet(ss, name, rows) {
  if (!rows || !rows.length) return;
  const width = Math.max.apply(null, rows.map((r) => r.length));
  const values = rows.map((r) => {
    const row = r.slice();
    while (row.length < width) row.push('');
    return row;
  });
  const sh = ss.getSheetByName(name) || ss.insertSheet(name);
  sh.clear();
  sh.getRange(1, 1, values.length, width).setValues(values);
  const head = sh.getRange(1, 1, 1, width);
  head.setFontWeight('bold').setBackground('#1f7a49').setFontColor('#ffffff');
  sh.setFrozenRows(1);
  if (values.length > 1) {
    const banding = sh.getRange(1, 1, values.length, width);
    banding.getBandings().forEach((b) => b.remove());
    banding.applyRowBanding(SpreadsheetApp.BandingTheme.LIGHT_GREY, true, false);
  }
  sh.autoResizeColumns(1, width);
}

function upsertOverview(ss, o) {
  const name = 'Oversikt';
  const sh = ss.getSheetByName(name) || ss.insertSheet(name, 0);
  const header = ['ID'].concat(o.header);
  if (sh.getLastRow() === 0) {
    sh.appendRow(header);
    sh.getRange(1, 1, 1, header.length).setFontWeight('bold').setBackground('#1f7a49').setFontColor('#ffffff');
    sh.setFrozenRows(1);
    sh.hideColumns(1);
  }
  const row = [o.key].concat(o.row);
  const ids = sh.getLastRow() > 1 ? sh.getRange(2, 1, sh.getLastRow() - 1, 1).getValues().map((r) => r[0]) : [];
  const idx = ids.indexOf(o.key);
  if (idx >= 0) sh.getRange(idx + 2, 1, 1, row.length).setValues([row]);
  else sh.appendRow(row);
  sh.autoResizeColumns(2, row.length - 1);
}

function json(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
