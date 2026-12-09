MODELL: opus
STATUS: DONE
PUSH: ja

# Ziel (2026-12-09, zweite Aufgabe)
Jede Generation stand 2–3 min auf „In der Warteschlange (Position 0)“, auch ohne Referenzbild. Ursache finden und beheben.

# Befund
- App-seitig keine Ursache gefunden: Submit/Polling (`falSubmit`, `falPoll`) seit dem ersten Commit unverändert, ein Klick = eine Anfrage, kein Service Worker, kein Upload-Thema (Wartezeit auch ohne Referenzbild).
- Position 0 + IN_QUEUE heisst: fal hat angenommen, vor der Anfrage steht nichts, sie ist aber noch nicht gestartet. Laut fal-Doku (nur über Suchergebnisse, fal.ai ist aus der Session gesperrt): Limit gleichzeitiger Anfragen pro Konto (Start 2, steigt mit bezahlten Rechnungen der letzten 4 Wochen), ist es voll, bleibt die Anfrage in der Queue und fal versucht es mit exponentiellem Backoff erneut. Alternativ Auslastung beim Modell (NB3-Start 2026-12-08).
- Nicht prüfbar von hier: fal-Konto (Dashboard → Concurrency), status.fal.ai.

# Erledigt
- Status- und Ergebnisabfrage mit `cache: 'no-store'` (keine zwischengespeicherte IN_QUEUE-Antwort möglich).
- Ab 20 s auf Position 0: Status „Wartet bei fal auf einen freien Platz · …“ plus Hinweiszeile unter dem Prompt.
- Messung pro Job: angenommen / läuft / fertig. Karte zeigt „Fertig · X gewartet, Y generiert“ (bei kurzer Wartezeit nur Gesamtzeit), Konsole `[fal] Modell: Senden …, Warteschlange …, Generierung … · request_id …`.
- Footer v2.10, Asset-Version `?v=20261209b`.
- Playwright mit gemockter Queue (lange Wartezeit, schneller Job, Position 3, Abbrechen): 13/13; NB3-Test weiter 14/14.

# Offen
- Echte Ursache bestätigen: nächste langsame Generation ansehen (Karte/Konsole) und im fal-Dashboard Concurrency-Limit und laufende Anfragen prüfen.
- Falls oft mehrere Jobs parallel laufen: lokale Warteschlange, die nur bis zum Konto-Limit absendet (vermeidet fals Backoff) – nicht gebaut, Limit unbekannt.

---

# Vorherige Aufgabe: Nano Banana 3

## Ziel
Nano Banana 3 (Google, GA 2026-12-08) als drittes Modell neben GPT Image und Nano Banana 2.1.

## Erledigt
- Knopf "Nano Banana 3" (`data-model="nano3"`), gespeichert wie die anderen Modelle. Endpunkte `google/nano-banana-3/edit` (Edit/Inpaint) und `google/nano-banana-3` (ohne Eingabebild).
- Gleiche Anfrage wie 2.1 (aspect_ratio, resolution 2K/4K, safety_tolerance 6, PNG), gleiche Formatliste, Inpaint wie bisher mit rot markierter Kopie.
- Neu bei NB3: transparenter Hintergrund (`background: "transparent"`), Option wird bei NB3 angezeigt.
- Lehnt fal `safety_tolerance` bei NB3 mit 422 ab (Feld in `detail[].loc`), geht die Anfrage einmal ohne ihn neu raus; danach für die Sitzung weggelassen.
- "Mit Nano Banana 2.1 versuchen" bei Inhaltsfilter bleibt 2.1 (auch für NB3-Aufträge).
- Asset-Version `?v=20261209a`.
- Playwright mit gemockter fal-Queue: 14/14 (Endpunkte, Felder, Transparenz, 422-Rückfall, 2.1 unverändert, Neuladen).

## Offen
- fal-Doku (fal.ai) war aus der Session gesperrt. Endpunkt-IDs nur über Suchergebnisse bestätigt; die Felder `resolution`, `safety_tolerance` und `background` bei NB3 sind nicht verifiziert. Erster echter Lauf: Edit, Text und Transparent je einmal testen.
- fal-Preis für NB3 nicht offiziell geprüft (Drittquelle: ca. $0.059 bei 2K, $0.133 bei 4K).
- NB3-Funktionen von fal (`/upsample`, `/layer-decomposition`, `/svg-layering`, `/segment`) nicht eingebaut.
