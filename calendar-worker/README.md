# Verbrauch Zuhause – Kalender (D37 / v186)

Separater Worker; vorhandene Worker, Bindings, Fröling und Cron-Trigger bleiben unverändert.

## Einrichtung vor dem Merge (Windows / PowerShell)

1. ZIP entpacken, Node.js LTS installieren, PowerShell im Ordner calendar-worker öffnen.
2. Cloudflare Dashboard → Storage & databases → KV → Create namespace: **verbrauch-kalender-cache**. Namespace-ID kopieren und in wrangler.toml bei **CALENDAR_KV** statt REPLACE_WITH_NAMESPACE_ID eintragen.
3. In wrangler.toml ALLOWED_ORIGIN auf die tatsächliche Dashboard-Origin setzen (Standard https://simonkreis6289-web.github.io, ohne Pfad). CALENDAR_HOSTS enthält exakt freigegebene öffentliche Anbieterhosts; bei anderen ICS-Anbietern deren vertrauenswürdigen Host ergänzen. iCloud pNN-caldav.icloud.com wird automatisch akzeptiert. Weiterleitungen werden abgelehnt.
4. Im Terminal: `npm ci`, `npm test`, `npx wrangler login`, `npx wrangler deploy`. Worker **verbrauch-kalender** wird erstellt; KV-Binding **CALENDAR_KV** und Cron **0 * * * *** werden automatisch eingerichtet. Workers.dev-URL notieren. Keine Route erforderlich.
5. Zwei unterschiedliche lange zufällige Schlüssel (mindestens 32 Zeichen) lokal erzeugen, nicht in Git speichern. Im Terminal `npx wrangler secret put READ_TOKEN` und anschließend `npx wrangler secret put ADMIN_TOKEN` ausführen; jeweiligen Schlüssel auf Aufforderung eingeben. Alternativ Workers & Pages → verbrauch-kalender → Settings → Variables and Secrets → Add → Secret. Vor Einrichtung des Secrets wird Zugriff abgelehnt.
6. Unter Settings → Bindings CALENDAR_KV kontrollieren; unter Triggers bzw. Settings → Trigger Events stündlichen Cron kontrollieren. Bestehende Cron-Trigger nicht anfassen.
7. Nach Merge Dashboard → Einstellungen → Kalender: Worker-URL und READ_TOKEN eintragen, Gerät speichern / verbinden. ADMIN_TOKEN in den separaten Bereich eingeben, Verwaltung laden. Kalendername, geheime ICS-URL und Farbe eintragen, speichern. Google: Einstellungen → gewünschter Kalender → Kalender integrieren → geheime Adresse im iCal-Format. iCloud: Kalenderfreigabe → Öffentlicher Kalender → Link kopieren (jeder mit Link kann ihn lesen). Anschließend Kalenderfunktion aktivieren und Geräteauswahl/Ansicht speichern.
8. Funktion prüfen: Testtermin erstellen, manuell aktualisieren, Dashboard öffnen, Ansichten und deaktivierten Zustand prüfen. Ein nicht erreichbarer Anbieter darf alte Termine nicht löschen.

## API
Alle Antworten privat/no-store. Authorization: Bearer <Token>. GET /events (Leseschlüssel oder Admin, ohne URLs, ETag/304); GET /admin, POST /admin (id optional, name,url,color,type,active), DELETE /admin (id), POST /refresh (Admin). Keine Schlüssel in URLs oder Git. Geräte-Leseschlüssel und Cache bleiben im lokalen Browser; nur auf vertrauenswürdigen Geräten verwenden. Verwaltungsschlüssel nicht dauerhaft gespeichert. Gerätauswahl ist eine Anzeigepräferenz, keine Zugriffsgrenze zwischen Kalendern.

## Ressourcen
Stündlicher Cron: 24 Aufrufe/Tag, 1 gebündelter KV-Read und maximal 1 Write bei geänderten normalisierten Ereignissen. Geräte alle 30 Minuten, maximal 48 GET pro Gerät/Tag; Preflight kann zusätzliche Worker-Aufrufe verursachen, aber keine KV-Reads. Isolate-Cache 60 Sekunden kann Reads einsparen. Externe Subrequests pro Cron = aktive Kalender. Keine automatischen Writes bei identischem Inhalt; das rollierende Zeitfenster kann auch ohne Anbieteränderung Inhalte verändern. Jede manuelle Aktualisierung zusätzlich ein Read, N Fetches, höchstens ein Write; Änderungen der Verwaltung ebenfalls ein Write. Fünf-Minuten-Sperre und Fehlerstatus sind Isolate-lokal, nicht global garantiert. Dauerhafte reine Status-Writes bewusst vermieden.

| Kalender / Geräte | Cron + Geräte-GETs | Externe Fetches | KV Reads maximal | KV Writes automatisch |
|---|---:|---:|---:|---:|
| 3 / 2 | 120 | 72 | 120 | 0–24 |
| 5 / 3 | 168 | 120 | 168 | 0–24 |
| 10 / 5 | 264 | 240 | 264 | 0–24 |

Speicher: eine JSON-Datei mit Kalenderkonfiguration und Terminen (typisch ca. 300–600 Bytes pro Termin, abhängig vom Titel). Maximal 10 Kalender, 2 MB je ICS-Quelle, 20.000 Iterationsschritte je Serie. Worker-Free-CPU kann bei großen Kalendern limitieren; produktive Auslastung nach Einrichtung kontrollieren. Kein Zugriff auf tatsächlichen Cloudflare-Verbrauch aus dieser Umgebung.

## Tests / Rückbau
npm test prüft ICS-Serien, Ausnahmen, ganztägige Mehrtagestermine und Authentifizierung. npm run deploy -- --dry-run prüft das Bundling ohne Deployment. Bei Problemen Kalender je Gerät deaktivieren, Cron im neuen Worker entfernen oder Worker löschen; KV optional erst nach Sicherung löschen. GitHub-PR zurücknehmen bzw. revertieren. Keine bestehenden Worker ändern.
