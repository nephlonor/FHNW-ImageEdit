MODELL: opus
STATUS: DONE
PUSH: ja

# Ziel
Nano Banana 3 (Google, GA 2026-12-08) als drittes Modell neben GPT Image und Nano Banana 2.1.

# Erledigt
- Knopf "Nano Banana 3" (`data-model="nano3"`), gespeichert wie die anderen Modelle. Endpunkte `google/nano-banana-3/edit` (Edit/Inpaint) und `google/nano-banana-3` (ohne Eingabebild).
- Gleiche Anfrage wie 2.1 (aspect_ratio, resolution 2K/4K, safety_tolerance 6, PNG), gleiche Formatliste, Inpaint wie bisher mit rot markierter Kopie.
- Neu bei NB3: transparenter Hintergrund (`background: "transparent"`), Option wird bei NB3 angezeigt.
- Lehnt fal `safety_tolerance` bei NB3 mit 422 ab (Feld in `detail[].loc`), geht die Anfrage einmal ohne ihn neu raus; danach für die Sitzung weggelassen.
- "Mit Nano Banana 2.1 versuchen" bei Inhaltsfilter bleibt 2.1 (auch für NB3-Aufträge).
- Asset-Version `?v=20261209a`.
- Playwright mit gemockter fal-Queue: 14/14 (Endpunkte, Felder, Transparenz, 422-Rückfall, 2.1 unverändert, Neuladen).

# Offen
- fal-Doku (fal.ai) war aus der Session gesperrt. Endpunkt-IDs nur über Suchergebnisse bestätigt; die Felder `resolution`, `safety_tolerance` und `background` bei NB3 sind nicht verifiziert. Erster echter Lauf: Edit, Text und Transparent je einmal testen.
- fal-Preis für NB3 nicht offiziell geprüft (Drittquelle: ca. $0.059 bei 2K, $0.133 bei 4K).
- NB3-Funktionen von fal (`/upsample`, `/layer-decomposition`, `/svg-layering`, `/segment`) nicht eingebaut.
