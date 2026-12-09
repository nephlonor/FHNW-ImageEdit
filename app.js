/* FHNW ImageEditor
 * GPT Image 2.5 (Sunburst), Nano Banana 2.1 und Nano Banana 3 über die fal.ai Queue-API.
 * Reine Client-App: der API-Key bleibt im Browser des Studierenden. */

(function () {
    'use strict';

    /* ------------------------------------------------------------------ */
    /* Konstanten                                                          */
    /* ------------------------------------------------------------------ */

    var MODEL_ID = 'openai/gpt-image-2.5/sunburst/edit';
    var TEXT_MODEL_ID = 'openai/gpt-image-2.5/sunburst/text-to-image';
    var QUEUE_URL = 'https://queue.fal.run/' + MODEL_ID;
    var TEXT_QUEUE_URL = 'https://queue.fal.run/' + TEXT_MODEL_ID;

    // Die oberste Stufe der API ('max') bringt keinen sichtbaren Gewinn mehr und
    // ist deshalb nicht dabei; 'xhigh' ist das Ende der Skala und heisst im UI
    // schlicht „high“.
    var QUALITY_STEPS = ['low', 'medium', 'high', 'xhigh'];
    var QUALITY_LABELS = ['low', 'medium', 'high', 'high+'];
    var REQ_FORMAT = 'png';

    var MASK_COLOR = '#ffd500';       // Farbe der gemalten Maske
    var MASK_RGB = [255, 213, 0];     // dieselbe Farbe als Zahlen
    var UNDO_MAX = 20;                // Schritte für „Zurück“

    // Nano Banana 2.1 (Google) als zweites Modell. Nur 2K und 4K, Moderation
    // auf der lockersten Stufe (6). Kein Qualitätsregler, kein transparenter
    // Hintergrund.
    var NANO_MODEL_ID = 'google/nano-banana-2.1/edit';
    var NANO_TEXT_MODEL_ID = 'google/nano-banana-2.1';
    var NANO_QUEUE_URL = 'https://queue.fal.run/' + NANO_MODEL_ID;
    var NANO_TEXT_QUEUE_URL = 'https://queue.fal.run/' + NANO_TEXT_MODEL_ID;
    var NANO_SAFETY = '6';

    // GPT Image: fal lässt die Prüfung nur für freigeschaltete Konten lockern
    // („Authorized callers may set false to request relaxed screening“). Wir
    // bitten immer darum; lehnt fal den Parameter für ein Konto ab, geht die
    // Anfrage einmal ohne ihn neu raus, und er bleibt für diese Sitzung weg.
    var gptRelaxedScreening = true;
    var NANO_LABEL = 'Nano Banana 2.1';

    // Nano Banana 3 (Google, seit 2026-12-08) als drittes Modell: dieselbe
    // Schnittstelle wie 2.1 (Seitenverhältnisse, 2K/4K, rot markiertes Inpaint),
    // dazu ein transparenter Hintergrund. Intern 'nano3'; 'nano' bleibt 2.1.
    var NANO3_MODEL_ID = 'google/nano-banana-3/edit';
    var NANO3_TEXT_MODEL_ID = 'google/nano-banana-3';
    var NANO3_QUEUE_URL = 'https://queue.fal.run/' + NANO3_MODEL_ID;
    var NANO3_TEXT_QUEUE_URL = 'https://queue.fal.run/' + NANO3_TEXT_MODEL_ID;
    var NANO3_LABEL = 'Nano Banana 3';
    // Ob fal safety_tolerance bei Nano Banana 3 annimmt, ist nicht
    // dokumentiert; lehnt es den Parameter ab, bleibt er für die Sitzung weg.
    var nano3Safety = true;
    var MODEL_STORAGE = 'fhnw.imageeditor.model';

    // Nano Banana 3 Tools (Tab „NB3 Tools“), immer Nano Banana 3, unabhängig
    // vom gewählten Modell. Felder laut fals Schema (über eine Drittquelle
    // geprüft, fal.ai war beim Bauen nicht erreichbar).
    var NANO3_TOOL_BASE = 'https://queue.fal.run/google/nano-banana-3/';
    var TOOL_STORAGE = 'fhnw.imageeditor.tool';
    var UP8_MIN_EDGE = 1800;   // 8K braucht ein Eingabebild ab etwa 2K
    var NANO3_TOOLS = {
        upscale: {
            label: 'Hochskalieren', path: 'upsample', needsImage: true,
            tiers: ['2K', '4K', '8K'], tier: '4K',
            hint: 'Rechnet das erste Bild hoch. Bildaufbau und Seitenverhältnis bleiben. ' +
                '8K braucht ein Bild ab etwa 2K. Kein Prompt nötig.',
            placeholder: 'Kein Prompt nötig'
        },
        cutout: {
            label: 'Freistellen', path: 'segment', needsImage: true,
            tiers: ['2K', '4K'], tier: '2K',
            hint: 'Schneidet aus dem ersten Bild aus, was im Prompt steht (mehrere mit Komma ' +
                'trennen, höchstens 10) – als PNG mit transparentem Hintergrund an der ' +
                'Originalposition. Leerer Prompt: das Hauptmotiv.',
            placeholder: 'Was freistellen? z. B. Person, Fahrrad (leer = Hauptmotiv)'
        },
        svg: {
            label: 'SVG', path: 'svg-layering', needsImage: false,
            tiers: ['1K', '2K'], tier: '1K',
            hint: 'Baut ein bearbeitbares SVG aus Vektorformen, Ebenen und echtem Text. Mit Bild ' +
                'wird es nachgebaut, ohne Bild entsteht es aus dem Prompt. Text in ' +
                'Anführungszeichen kommt als echter Text.',
            placeholder: 'Beschreibung (leer = Bild als SVG nachbauen)'
        }
    };
    var CUTOUT_PROMPT = 'Extract the main subject.';
    var SVG_PROMPT = 'Recreate this image as an editable layered SVG with live text.';
    // Ohne diesen Zusatz packt das Modell den Grossteil des Bilds als
    // eingebettete Rasterebenen ins SVG – kaum Vektorgrafik.
    var SVG_VECTOR = 'Build it as true vector artwork: draw every element with SVG shapes and paths ' +
        'in named layer groups, keep all text as live text, and do not embed raster images.';
    var currentTool = 'upscale';
    var toolTiers = {};
    var toolRatio = '1:1';
    try {
        var storedTool = JSON.parse(localStorage.getItem(TOOL_STORAGE) || '{}');
        if (NANO3_TOOLS[storedTool.tool]) currentTool = storedTool.tool;
        if (storedTool.tiers && typeof storedTool.tiers === 'object') toolTiers = storedTool.tiers;
        if (storedTool.ratio) toolRatio = storedTool.ratio;
    } catch (e) { /* egal */ }

    var KEY_STORAGE = 'fhnw.imageeditor.key';
    var RATIO_STORAGE = 'fhnw.imageeditor.ratio';
    var TIER_STORAGE = 'fhnw.imageeditor.tier';
    var QUALITY_STORAGE = 'fhnw.imageeditor.quality';

    var MAX_INPUT_EDGE = 2048;   // Kantenlänge, mit der Bilder hochgeladen werden
    var MAX_RESULT_EDGE = 4096;  // Inpaint-Ergebnis: in der Auflösung des Basisbilds, bis 4K
    var MAX_REFS = 8;            // Quell-/Referenzbilder pro Generierung
    var MAX_PAYLOAD_MB = 14;     // Sicherheitsnetz gegen zu grosse Requests
    var POLL_MS = 1600;
    var JOB_TIMEOUT_MS = 15 * 60 * 1000;

    var TIER_PX = { '2K': 2048, '4K': 4096 };

    // Grössen, die GPT Image annimmt: Kanten in 16er-Schritten, max. 3840 px,
    // 0,65–8,3 Megapixel, höchstens 3:1. Dokumentiert ist das bei
    // Text-to-Image; Edit läuft auf demselben Modell und bekommt dieselben
    // Grenzen, statt z. B. 4096 × 4096 anzufragen.
    var GPT_MAX_EDGE = 3840;
    var GPT_MAX_PX = 8294400;
    var GPT_MIN_PX = 655360;
    var TEXT_FALLBACK_RATIO = '3:2';

    // only: 'gpt' / 'nano' – Seitenverhältnisse, die nur ein Modell kennt.
    var RATIOS = [
        { value: 'auto', label: 'AUTO' },
        { value: '1:8', w: 1, h: 8, only: 'nano' },
        { value: '1:4', w: 1, h: 4, only: 'nano' },
        { value: '1:3', w: 1, h: 3, only: 'gpt' },
        { value: '9:21', w: 9, h: 21, only: 'gpt' },
        { value: '1:2', w: 1, h: 2, only: 'gpt' },
        { value: '9:16', w: 9, h: 16 },
        { value: '2:3', w: 2, h: 3 },
        { value: '3:4', w: 3, h: 4 },
        { value: '4:5', w: 4, h: 5 },
        { value: '1:1', w: 1, h: 1 },
        { value: '5:4', w: 5, h: 4 },
        { value: '4:3', w: 4, h: 3 },
        { value: '3:2', w: 3, h: 2 },
        { value: '16:9', w: 16, h: 9 },
        { value: '2:1', w: 2, h: 1, only: 'gpt' },
        { value: '21:9', w: 21, h: 9 },
        { value: '3:1', w: 3, h: 1, only: 'gpt' },
        { value: '4:1', w: 4, h: 1, only: 'nano' },
        { value: '8:1', w: 8, h: 1, only: 'nano' }
    ];

    /* ------------------------------------------------------------------ */
    /* Helfer                                                              */
    /* ------------------------------------------------------------------ */

    function $(sel, root) { return (root || document).querySelector(sel); }
    function $$(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }
    function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }

    function uid() {
        if (window.crypto && crypto.randomUUID) return crypto.randomUUID();
        return Date.now().toString(36) + Math.random().toString(36).slice(2);
    }

    function el(tag, cls, text) {
        var n = document.createElement(tag);
        if (cls) n.className = cls;
        if (text != null) n.textContent = text;
        return n;
    }

    function loadImage(src) {
        return new Promise(function (resolve, reject) {
            var img = new Image();
            img.crossOrigin = 'anonymous';
            img.onload = function () { resolve(img); };
            img.onerror = function () { reject(new Error('Bild konnte nicht geladen werden.')); };
            img.src = src;
        });
    }

    function fileToDataUrl(file) {
        return new Promise(function (resolve, reject) {
            var fr = new FileReader();
            fr.onload = function () { resolve(fr.result); };
            fr.onerror = function () { reject(new Error('Datei konnte nicht gelesen werden.')); };
            fr.readAsDataURL(file);
        });
    }

    function blobToDataUrl(blob) {
        return new Promise(function (resolve, reject) {
            var fr = new FileReader();
            fr.onload = function () { resolve(fr.result); };
            fr.onerror = function () { reject(new Error('Antwort konnte nicht gelesen werden.')); };
            fr.readAsDataURL(blob);
        });
    }

    // Skaliert ein Bild auf eine maximale Kantenlänge und gibt eine Data-URL zurück.
    function shrink(src, maxEdge, mime, quality) {
        return loadImage(src).then(function (img) {
            var scale = Math.min(1, maxEdge / Math.max(img.width, img.height));
            var w = Math.max(1, Math.round(img.width * scale));
            var h = Math.max(1, Math.round(img.height * scale));
            if (scale === 1 && src.length < 1200000) {
                return { dataUrl: src, w: img.width, h: img.height };
            }
            var c = document.createElement('canvas');
            c.width = w; c.height = h;
            var ctx = c.getContext('2d');
            ctx.imageSmoothingQuality = 'high';
            ctx.drawImage(img, 0, 0, w, h);
            var url = c.toDataURL(mime || 'image/jpeg', quality || 0.92);
            releaseCanvas(c);
            return { dataUrl: url, w: w, h: h };
        });
    }

    // Ein Referenzbild so, wie es an die API geht: höchstens 2048 px. Ohne
    // Transparenz als JPEG, mit Transparenz als PNG – sonst würde aus einer
    // freigestellten Figur eine auf schwarzem Grund. Ein 4K-Ergebnis als PNG hat
    // schnell 15–20 MB und hat die Anfrage gesprengt.
    function prepareRef(src, maxEdge) {
        return loadImage(src).then(function (img) {
            var scale = Math.min(1, (maxEdge || MAX_INPUT_EDGE) / Math.max(img.width, img.height));
            if (scale === 1 && src.length < 1200000) {
                return { dataUrl: src, w: img.width, h: img.height };
            }
            var w = Math.max(1, Math.round(img.width * scale));
            var h = Math.max(1, Math.round(img.height * scale));
            var c = document.createElement('canvas');
            c.width = w; c.height = h;
            var ctx = c.getContext('2d', { willReadFrequently: true });
            ctx.imageSmoothingQuality = 'high';
            ctx.drawImage(img, 0, 0, w, h);
            var d = ctx.getImageData(0, 0, w, h).data;
            var transparent = false;
            for (var i = 3; i < d.length; i += 4) { if (d[i] < 255) { transparent = true; break; } }
            var url = transparent ? c.toDataURL('image/png') : c.toDataURL('image/jpeg', 0.92);
            releaseCanvas(c);
            return { dataUrl: url, w: w, h: h };
        });
    }

    // dims (optional) bekommt die Grösse des Bilds, das ohnehin geladen wird.
    function thumbnail(src, size, dims) {
        return loadImage(src).then(function (img) {
            if (dims) { dims.w = img.naturalWidth; dims.h = img.naturalHeight; }
            var s = size || 300;
            var c = document.createElement('canvas');
            c.width = s; c.height = s;
            var ctx = c.getContext('2d');
            ctx.fillStyle = '#000';
            ctx.fillRect(0, 0, s, s);
            var scale = Math.max(s / img.width, s / img.height);
            var w = img.width * scale, h = img.height * scale;
            ctx.drawImage(img, (s - w) / 2, (s - h) / 2, w, h);
            var url = c.toDataURL('image/jpeg', 0.78);
            releaseCanvas(c);
            return url;
        }).catch(function () { return null; });
    }

    // Ergebnis als Data-URL holen – erst per fetch, sonst über ein <img> auf
    // Canvas. Ohne Pixel im Zugriff kann das Inpaint nicht zusammengesetzt werden.
    function toDataUrl(url) {
        return fetch(url).then(function (r) {
            if (!r.ok) throw new Error('HTTP ' + r.status);
            return r.blob();
        }).then(blobToDataUrl).catch(function () {
            return loadImage(url).then(function (img) {
                var c = document.createElement('canvas');
                c.width = img.naturalWidth || img.width;
                c.height = img.naturalHeight || img.height;
                c.getContext('2d').drawImage(img, 0, 0);
                var url = c.toDataURL('image/png');
                releaseCanvas(c);
                return url;
            });
        });
    }

    // Sehr grosse Originale nicht in voller Grösse in den Verlauf schreiben.
    function boundedBase(src) {
        if (approxBytes(src) <= 2 * 1024 * 1024) return Promise.resolve(src);
        return shrink(src, MAX_RESULT_EDGE, 'image/jpeg', 0.95)
            .then(function (o) { return o.dataUrl; })
            .catch(function () { return src; });
    }

    function approxBytes(dataUrl) {
        var i = dataUrl.indexOf(',');
        return Math.round((dataUrl.length - i - 1) * 0.75);
    }

    function formatTime(ts) {
        var d = new Date(ts);
        return d.toLocaleDateString('de-CH', { day: '2-digit', month: '2-digit' }) + ' ' +
            d.toLocaleTimeString('de-CH', { hour: '2-digit', minute: '2-digit' });
    }

    // Bild sichern. Auf Touch-Geräten über das Teilen-Menü („Bild sichern“):
    // ein 4K-Ergebnis als Data-URL lässt sich auf dem iPhone weder
    // herunterladen noch per Gedrückthalten sichern. Sonst als Datei über eine
    // Blob-URL. Alles synchron, damit der Klick als Nutzeraktion gilt.
    function download(src, name) {
        var blob = dataUrlToBlob(src);
        if (!blob) { clickDownload(src, name); return; }
        var file = new File([blob], withExt(name, blob.type), { type: blob.type });
        if (prefersShare() && navigator.canShare && navigator.canShare({ files: [file] })) {
            navigator.share({ files: [file] }).catch(function (e) {
                if (e && e.name === 'AbortError') return;   // im Menü abgebrochen
                saveBlob(blob, file.name);
            });
            return;
        }
        saveBlob(blob, file.name);
    }

    function prefersShare() {
        return !!(window.matchMedia && window.matchMedia('(pointer: coarse)').matches);
    }

    function saveBlob(blob, name) {
        var url = URL.createObjectURL(blob);
        clickDownload(url, name);
        setTimeout(function () { URL.revokeObjectURL(url); }, 60000);
    }

    function clickDownload(href, name) {
        var a = document.createElement('a');
        a.href = href;
        a.download = name;
        document.body.appendChild(a);
        a.click();
        a.remove();
    }

    function withExt(name, mime) {
        var ext = { 'image/png': '.png', 'image/jpeg': '.jpg', 'image/webp': '.webp', 'image/svg+xml': '.svg' }[mime];
        return ext ? name.replace(/\.[a-z]+$/i, '') + ext : name;
    }

    // Data-URL → Blob, synchron (fetch wäre asynchron und kostet die Nutzeraktion).
    function dataUrlToBlob(src) {
        var m = /^data:([^;,]*)(;base64)?,/.exec(src || '');
        if (!m || !m[2]) return null;
        try {
            var bin = atob(src.slice(m[0].length));
            var bytes = new Uint8Array(bin.length);
            for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
            return new Blob([bytes], { type: m[1] || 'application/octet-stream' });
        } catch (e) {
            return null;
        }
    }

    /* ------------------------------------------------------------------ */
    /* API-Key: oben eingeben, nach dem Bestätigen nach unten wegrutschen   */
    /* ------------------------------------------------------------------ */

    var apiPanel = document.importNode($('#apiPanelTemplate').content, true).firstElementChild;
    var slotTop = $('#apiSlotTop');
    var slotBottom = $('#apiSlotBottom');
    slotTop.appendChild(apiPanel);

    var apiKeyInput = $('#apiKey', apiPanel);
    var apiMask = $('#apiMask', apiPanel);

    function getKey() {
        try { return (localStorage.getItem(KEY_STORAGE) || '').trim(); }
        catch (e) { return ''; }
    }

    function setKey(value) {
        try {
            if (value) localStorage.setItem(KEY_STORAGE, value);
            else localStorage.removeItem(KEY_STORAGE);
        } catch (e) { /* Privater Modus: dann gilt der Key nur für diese Sitzung. */ }
    }

    function maskKey(k) {
        if (!k) return '';
        var tail = k.slice(-4);
        return '••••' + tail;
    }

    // Verschiebt den Block in den Ziel-Slot und animiert die Bewegung (FLIP).
    function moveApiPanel(target, stowed, animate) {
        var first = apiPanel.getBoundingClientRect();
        target.appendChild(apiPanel);
        apiPanel.classList.toggle('stowed', !!stowed);
        if (!animate || !apiPanel.animate) return;
        var last = apiPanel.getBoundingClientRect();
        var dy = first.top - last.top;
        if (!dy) return;
        apiPanel.animate(
            [{ transform: 'translateY(' + dy + 'px)', opacity: 0.65 }, { transform: 'none', opacity: 1 }],
            { duration: 620, easing: 'cubic-bezier(.22,.8,.24,1)' }
        );
    }

    function confirmKey() {
        var value = apiKeyInput.value.trim();
        if (!value) {
            apiKeyInput.focus();
            if (apiKeyInput.animate) {
                apiKeyInput.animate(
                    [{ transform: 'translateX(0)' }, { transform: 'translateX(-6px)' },
                     { transform: 'translateX(6px)' }, { transform: 'translateX(0)' }],
                    { duration: 220 }
                );
            }
            return;
        }
        setKey(value);
        apiMask.textContent = maskKey(value);
        apiKeyInput.value = '';
        moveApiPanel(slotBottom, true, true);
    }

    $('#apiSave', apiPanel).addEventListener('click', confirmKey);
    apiKeyInput.addEventListener('keydown', function (e) {
        if (e.key === 'Enter') { e.preventDefault(); confirmKey(); }
    });

    $('#apiEdit', apiPanel).addEventListener('click', function () {
        apiPanel.classList.remove('stowed');
        apiKeyInput.value = getKey();
        apiKeyInput.focus();
    });

    $('#apiClear', apiPanel).addEventListener('click', function () {
        setKey('');
        apiKeyInput.value = '';
        apiMask.textContent = '';
        moveApiPanel(slotTop, false, true);
        apiKeyInput.focus();
    });

    function requireKey() {
        var k = getKey();
        if (k) return k;
        apiPanel.classList.remove('stowed');
        moveApiPanel(slotTop, false, true);
        apiKeyInput.focus();
        return '';
    }

    (function initKey() {
        var k = getKey();
        if (k) {
            apiMask.textContent = maskKey(k);
            moveApiPanel(slotBottom, true, false);
        }
    })();

    /* ------------------------------------------------------------------ */
    /* Modus                                                               */
    /* ------------------------------------------------------------------ */

    var mode = 'edit';
    var inpaintSection = $('#inpaintSection');
    var uploadLabel = $('#uploadLabel');

    // handoff === false: Modus wechseln, ohne Bilder zu verschieben (wenn der
    // Aufrufer das Basisbild selbst setzt, z. B. "In Inpaint öffnen").
    function setMode(next, handoff) {
        if (next !== mode && handoff !== false) {
            if (next === 'inpaint') {
                // Edit → Inpaint: das erste Bild wird zum Basisbild – aus dem
                // Original, damit ein 4K-Bild nicht als 2K weitergeht.
                var first = refs.length ? refs.shift() : null;
                var firstSrc = first && (first.source || first.dataUrl);
                if (first && firstSrc !== baseOriginal) {
                    loadBase(firstSrc).catch(function (err) { console.warn(err); });
                }
            } else if (mode === 'inpaint' && baseUrl) {
                // Inpaint → Edit/Tools: Basisbild wird zum ersten Referenzbild, für die
                // API in Arbeitsgrösse, das Original bleibt für den Rückweg.
                if (refs.length >= MAX_REFS) refs.pop();
                refs.unshift({ id: uid(), dataUrl: baseUrl, w: baseW, h: baseH, source: baseOriginal, name: 'Basisbild' });
            }
        }
        mode = next;
        $$('.tab').forEach(function (t) {
            var on = t.dataset.mode === next;
            t.classList.toggle('is-active', on);
            t.setAttribute('aria-selected', on ? 'true' : 'false');
        });
        inpaintSection.classList.toggle('hidden', next !== 'inpaint');
        updateFormatUI();
        renderPreviews();
    }

    $$('.tab').forEach(function (t) {
        t.addEventListener('click', function () { setMode(t.dataset.mode); });
    });

    /* ------------------------------------------------------------------ */
    /* Quell- und Referenzbilder                                           */
    /* ------------------------------------------------------------------ */

    var refs = [];
    var previewGrid = $('#previewGrid');

    function renderPreviews() {
        previewGrid.innerHTML = '';
        refs.forEach(function (item, i) {
            var box = el('div', 'thumb');
            var img = el('img');
            img.src = item.dataUrl;
            img.alt = item.name || 'Bild ' + (i + 1);
            img.addEventListener('click', function () { openLightbox(item.dataUrl); });
            box.appendChild(img);

            var firstIsBase = mode === 'edit' || (mode === 'tools' && NANO3_TOOLS[currentTool].needsImage);
            if (firstIsBase && i === 0) box.appendChild(el('span', 'badge', 'Basis'));

            var rm = el('button', 'remove', '×');
            rm.type = 'button';
            rm.title = 'Entfernen';
            rm.addEventListener('click', function () {
                refs = refs.filter(function (r) { return r.id !== item.id; });
                renderPreviews();
            });
            box.appendChild(rm);
            previewGrid.appendChild(box);
        });
        syncRatioToFirstImage();
    }

    function addFiles(files) {
        var list = Array.prototype.slice.call(files).filter(function (f) {
            return (f.type || '').indexOf('image/') === 0;
        });
        if (!list.length) return;

        var chain = Promise.resolve();
        list.forEach(function (file) {
            chain = chain.then(function () {
                if (refs.length >= MAX_REFS) return;
                return fileToDataUrl(file)
                    .then(function (raw) {
                        return prepareRef(raw).then(function (out) {
                            refs.push({ id: uid(), dataUrl: out.dataUrl, w: out.w, h: out.h, source: raw, name: file.name });
                            renderPreviews();
                        });
                    })
                    .catch(function (err) { console.warn('Upload fehlgeschlagen:', err); });
            });
        });
    }

    $('#imageUpload').addEventListener('change', function (e) {
        addFiles(e.target.files);
        e.target.value = '';
    });

    // Drag & Drop auf die Bilder-Karte.
    (function dropZone() {
        var card = $('#imageUpload').closest('.card');
        ['dragenter', 'dragover'].forEach(function (ev) {
            card.addEventListener(ev, function (e) {
                e.preventDefault();
                card.classList.add('is-drop');
            });
        });
        ['dragleave', 'drop'].forEach(function (ev) {
            card.addEventListener(ev, function (e) {
                e.preventDefault();
                card.classList.remove('is-drop');
            });
        });
        card.addEventListener('drop', function (e) {
            if (e.dataTransfer && e.dataTransfer.files) addFiles(e.dataTransfer.files);
        });
    })();

    /* ------------------------------------------------------------------ */
    /* Maske malen                                                         */
    /* ------------------------------------------------------------------ */

    // Pinsel, Radierer, Zurück und Leeren auf einer Maske – vom Editor und vom
    // Fenster „Maske bearbeiten“ gemeinsam genutzt.
    //   view      Fläche, auf der gemalt wird (Grösse = angezeigtes Bild)
    //   mask()    Canvas der harten Maske in voller Auflösung
    //   brush()   Pinselgrösse in Bildschirmpixeln
    //   mode()    'brush' oder 'erase'
    //   canPaint()
    //   onStart / onMove / onEnd   Rückmeldungen für die Anzeige
    function createMaskPainter(o) {
        var painting = false;
        var undo = [];

        function ctx() { return o.mask().getContext('2d', { willReadFrequently: true }); }

        // Für „Zurück“ genügt der Alphakanal: ein Viertel des Speichers einer
        // vollen RGBA-Kopie – bei 20 Schritten in 2048 px rund 60 statt 250 MB.
        function snapshot() {
            var m = o.mask();
            try {
                var d = ctx().getImageData(0, 0, m.width, m.height).data;
                var a = new Uint8Array(m.width * m.height);
                for (var i = 0, j = 3; i < a.length; i++, j += 4) a[i] = d[j];
                undo.push({ w: m.width, h: m.height, a: a });
                if (undo.length > UNDO_MAX) undo.shift();
            } catch (e) { /* ignorieren */ }
        }

        function restore(snap) {
            var m = o.mask();
            if (snap.w !== m.width || snap.h !== m.height) return false;
            var c = ctx();
            var img = c.createImageData(snap.w, snap.h);
            var d = img.data;
            for (var i = 0, j = 0; i < snap.a.length; i++, j += 4) {
                if (!snap.a[i]) continue;
                d[j] = MASK_RGB[0]; d[j + 1] = MASK_RGB[1]; d[j + 2] = MASK_RGB[2]; d[j + 3] = snap.a[i];
            }
            c.putImageData(img, 0, 0);
            return true;
        }

        function pos(e) {
            var r = o.view.getBoundingClientRect(), m = o.mask();
            return {
                x: (e.clientX - r.left) * (m.width / r.width),
                y: (e.clientY - r.top) * (m.height / r.height)
            };
        }

        o.view.addEventListener('pointerdown', function (e) {
            if (!o.canPaint()) return;
            e.preventDefault();
            try { o.view.setPointerCapture(e.pointerId); } catch (err) { /* egal */ }
            snapshot();
            painting = true;
            var c = ctx(), m = o.mask();
            var r = o.view.getBoundingClientRect();
            var lw = o.brush() * (m.width / r.width);
            c.lineCap = c.lineJoin = 'round';
            c.lineWidth = lw;
            c.globalCompositeOperation = o.mode() === 'erase' ? 'destination-out' : 'source-over';
            c.strokeStyle = c.fillStyle = MASK_COLOR;
            var p = pos(e);
            c.beginPath();
            c.arc(p.x, p.y, lw / 2, 0, Math.PI * 2);
            c.fill();
            c.beginPath();
            c.moveTo(p.x, p.y);
            if (o.onStart) o.onStart();
        });

        o.view.addEventListener('pointermove', function (e) {
            if (!painting) return;
            e.preventDefault();
            var p = pos(e), c = ctx();
            c.lineTo(p.x, p.y);
            c.stroke();
            if (o.onMove) o.onMove();
        });

        function end() {
            if (!painting) return;
            painting = false;
            ctx().globalCompositeOperation = 'source-over';
            if (o.onEnd) o.onEnd();
        }

        o.view.addEventListener('pointerup', end);
        o.view.addEventListener('pointercancel', end);
        window.addEventListener('pointerup', end);

        return {
            undo: function () { var snap = undo.pop(); return snap ? restore(snap) : false; },
            clear: function () {
                snapshot();
                var m = o.mask();
                ctx().clearRect(0, 0, m.width, m.height);
            },
            resetUndo: function () { undo.length = 0; }
        };
    }

    /* ------------------------------------------------------------------ */
    /* Inpaint-Editor                                                      */
    /* ------------------------------------------------------------------ */

    var baseCanvas = $('#baseCanvas');
    var maskView = $('#maskView');                       // sichtbare, weich gezeichnete Vorschau
    var maskCanvas = document.createElement('canvas');   // harte Maske, Quelle für alles Weitere
    var inpaintStage = $('#inpaintStage');
    var inpaintTools = $('#inpaintTools');
    var brushSize = $('#brushSize');
    var FEATHER_MAX = 10;    // Kante: 0–10
    var featherRange = $('#featherRange');
    featherRange.max = String(FEATHER_MAX);

    var PREVIEW_EDGE = 1400;

    var baseUrl = null;      // Basisbild als JPEG-Data-URL (exakt baseW × baseH)
    var baseSrc = null;      // Quelle, aus der das Basisbild geladen wurde
    var baseW = 0, baseH = 0;
    var resultW = 0, resultH = 0;   // Grösse des Inpaint-Ergebnisses (bis 4K)
    var baseOriginal = null;        // das Bild, aus dem das Basisbild geladen wurde
    var brushMode = 'brush';

    function maskCtx() { return maskCanvas.getContext('2d', { willReadFrequently: true }); }

    function feather() { return parseInt(featherRange.value, 10) || 0; }

    // Vorschau in reduzierter Auflösung: der Weichzeichner skaliert mit der
    // Kantenlänge, die angezeigte Weichheit entspricht daher dem Ergebnis.
    var previewPending = false;
    function scheduleMaskView() {
        if (previewPending) return;
        previewPending = true;
        requestAnimationFrame(function () { previewPending = false; renderMaskView(); });
    }

    function renderMaskView() {
        if (!baseW) return;
        var ctx = maskView.getContext('2d');
        ctx.clearRect(0, 0, maskView.width, maskView.height);
        ctx.drawImage(featheredMask(maskCanvas, maskView.width, maskView.height, feather(), 512, 4), 0, 0);
    }

    function loadBase(src) {
        return loadImage(src).then(function (img) {
            var scale = Math.min(1, MAX_INPUT_EDGE / Math.max(img.width, img.height));
            baseW = Math.max(1, Math.round(img.width * scale));
            baseH = Math.max(1, Math.round(img.height * scale));
            baseCanvas.width = baseW; baseCanvas.height = baseH;
            maskCanvas.width = baseW; maskCanvas.height = baseH;

            var p = Math.min(1, PREVIEW_EDGE / Math.max(baseW, baseH));
            maskView.width = Math.max(1, Math.round(baseW * p));
            maskView.height = Math.max(1, Math.round(baseH * p));

            var ctx = baseCanvas.getContext('2d');
            ctx.imageSmoothingQuality = 'high';
            ctx.drawImage(img, 0, 0, baseW, baseH);
            maskCtx().clearRect(0, 0, baseW, baseH);
            editorPainter.resetUndo();
            baseUrl = baseCanvas.toDataURL('image/jpeg', 0.94);

            // Gemalt und an die API geschickt wird in Arbeitsgrösse (max. 2048 px),
            // zusammengesetzt aber in der Auflösung des Basisbilds bis 4K: ein
            // 4K-Bild bleibt ausserhalb der Maske pixelgenau 4K.
            var big = Math.min(1, MAX_RESULT_EDGE / Math.max(img.width, img.height));
            resultW = Math.max(1, Math.round(img.width * big));
            resultH = Math.max(1, Math.round(img.height * big));
            baseOriginal = src;
            if (big < 1) {
                var full = document.createElement('canvas');
                full.width = resultW; full.height = resultH;
                var fctx = full.getContext('2d');
                fctx.imageSmoothingQuality = 'high';
                fctx.drawImage(img, 0, 0, resultW, resultH);
                baseSrc = full.toDataURL('image/png');
                releaseCanvas(full);
            } else {
                baseSrc = src;
            }
            inpaintStage.classList.remove('hidden');
            inpaintTools.classList.remove('hidden');
            renderMaskView();
            updateFormatUI();
        });
    }

    $('#inpaintUpload').addEventListener('change', function (e) {
        var file = e.target.files && e.target.files[0];
        e.target.value = '';
        if (!file) return;
        fileToDataUrl(file)
            .then(loadBase)
            .catch(function (err) { alert('Bild konnte nicht geladen werden: ' + err.message); });
    });

    function setBrushMode(m) {
        brushMode = m;
        $('#brushBtn').classList.toggle('is-active', m === 'brush');
        $('#eraseBtn').classList.toggle('is-active', m === 'erase');
    }

    $('#brushBtn').addEventListener('click', function () { setBrushMode('brush'); });
    $('#eraseBtn').addEventListener('click', function () { setBrushMode('erase'); });

    var editorPainter = createMaskPainter({
        view: maskView,
        mask: function () { return maskCanvas; },
        brush: function () { return parseInt(brushSize.value, 10); },
        mode: function () { return brushMode; },
        canPaint: function () { return !!baseUrl; },
        onStart: scheduleMaskView,
        onMove: scheduleMaskView,
        onEnd: renderMaskView
    });

    $('#undoBtn').addEventListener('click', function () {
        if (editorPainter.undo()) renderMaskView();
    });

    $('#clearMaskBtn').addEventListener('click', function () {
        editorPainter.clear();
        renderMaskView();
    });

    brushSize.addEventListener('input', function () { $('#brushSizeOut').textContent = brushSize.value; });
    featherRange.addEventListener('input', function () {
        $('#featherOut').textContent = featherRange.value;
        scheduleMaskView();
    });

    function maskIsEmpty() {
        try {
            var d = maskCtx().getImageData(0, 0, maskCanvas.width, maskCanvas.height).data;
            for (var i = 3; i < d.length; i += 4) if (d[i] > 8) return false;
            return true;
        } catch (e) { return true; }
    }

    // Das Original mit der markierten Fläche in kräftigem Rot. Zusammen mit dem
    // unveränderten Original und dem Wrapper-Prompt ist das die Bildmaske für
    // das Modell; die Kante entsteht anschliessend lokal beim Zusammensetzen.
    function buildMarkedImage() {
        var out = document.createElement('canvas');
        out.width = baseW; out.height = baseH;
        var ctx = out.getContext('2d');
        ctx.drawImage(baseCanvas, 0, 0);

        var red = document.createElement('canvas');
        red.width = baseW; red.height = baseH;
        var rctx = red.getContext('2d');
        rctx.fillStyle = 'rgb(255,28,60)';
        rctx.fillRect(0, 0, baseW, baseH);
        rctx.globalCompositeOperation = 'destination-in';
        rctx.drawImage(maskCanvas, 0, 0);

        ctx.drawImage(red, 0, 0);
        releaseCanvas(red);

        var marked = out.toDataURL('image/jpeg', 0.92);
        releaseCanvas(out);
        return marked;
    }

    function inpaintPrompt(userPrompt, refCount) {
        var p = 'Two images are provided. Image 1 is the original photo. Image 2 is identical but has one ' +
            'region highlighted in solid red — that red region is an edit mask. Reproduce image 1 exactly, ' +
            'changing ONLY the masked region as follows: ' + userPrompt + '. Everything outside the masked ' +
            'region must remain pixel-identical to image 1. Do not include any red highlight in the output. ' +
            'Match lighting, grain, perspective and color of the surroundings so the edit blends seamlessly.';
        if (refCount > 0) {
            p += ' The ' + (refCount === 1 ? 'image' : refCount + ' images') + ' after the first two ' +
                (refCount === 1 ? 'is an additional reference image' : 'are additional reference images') +
                ' — use ' + (refCount === 1 ? 'it' : 'them') + ' as visual reference for the requested edit.';
        }
        return p;
    }

    // Weiche Kante für die lokale Nachbearbeitung.
    // Weiche Maskenkante als echte Gausskurve – in jedem Browser gleich.
    // Früher lief das über canvas.filter, das Safari nicht kann: dort wurde die
    // Maske stark verkleinert und wieder hochgezogen, was eine kantige,
    // pixelige Treppe ergab. Jetzt wird der Alphakanal selbst weichgezeichnet:
    // drei Box-Durchläufe je Richtung ergeben praktisch eine Gausskurve.
    // Gerechnet wird verkleinert (eine weiche Kante hat keine feinen Details)
    // und danach glatt hochskaliert.

    // So viele Rechenpixel pro Standardabweichung reichen, damit das
    // Hochskalieren einer weichen Kante glatt bleibt. Eine breite Kante kann
    // deshalb in einem viel kleineren Bild gerechnet werden als eine schmale.
    var BLUR_SAMPLES = 8;

    function boxSizesForGauss(sigma, n) {
        var wIdeal = Math.sqrt(12 * sigma * sigma / n + 1);
        var wl = Math.floor(wIdeal);
        if (wl % 2 === 0) wl--;
        var wu = wl + 2;
        var mIdeal = (12 * sigma * sigma - n * wl * wl - 4 * n * wl - 3 * n) / (-4 * wl - 4);
        var m = Math.round(mIdeal);
        var sizes = [];
        for (var i = 0; i < n; i++) sizes.push(i < m ? wl : wu);
        return sizes;
    }

    // Gleitender Mittelwert über 2r+1 Werte einer Zeile oder Spalte. Ausserhalb
    // des Bildes gilt der Randwert, damit eine bis an den Rand gemalte Maske
    // dort nicht ausfranst.
    function boxBlurLine(src, dst, start, stride, n, r) {
        var inv = 1 / (2 * r + 1);
        var last = n - 1;
        var first = src[start];
        var end = src[start + last * stride];
        var sum = 0, i, k;
        for (i = -r; i <= r; i++) sum += src[start + (i < 0 ? 0 : (i > last ? last : i)) * stride];

        // Nur die ersten und letzten r Werte brauchen den Randwert – der
        // grosse Rest der Zeile läuft ohne Abfragen.
        var a = Math.min(r + 1, n);          // bis hier fällt links der Randwert weg
        var b = Math.max(a, n - r - 1);      // ab hier kommt rechts der Randwert dazu
        k = start;
        for (i = 0; i < a; i++, k += stride) {
            dst[k] = sum * inv;
            sum += (i + r + 1 > last ? end : src[start + (i + r + 1) * stride]) - first;
        }
        var addIdx = start + (a + r + 1) * stride;
        var remIdx = start + (a - r) * stride;
        for (; i < b; i++, k += stride, addIdx += stride, remIdx += stride) {
            dst[k] = sum * inv;
            sum += src[addIdx] - src[remIdx];
        }
        for (; i < n; i++, k += stride) {
            dst[k] = sum * inv;
            sum += end - src[start + (i - r < 0 ? 0 : i - r) * stride];
        }
    }

    function gaussBlur(alpha, w, h, sigma) {
        var tmp = new Float32Array(alpha.length);
        boxSizesForGauss(sigma, 3).forEach(function (size) {
            var r = (size - 1) / 2;
            if (r < 1) return;
            var x, y;
            for (y = 0; y < h; y++) boxBlurLine(alpha, tmp, y * w, 1, w, r);
            for (x = 0; x < w; x++) boxBlurLine(tmp, alpha, x, w, h, r);
        });
        return alpha;
    }

    // workEdge / samples: längste Kante und Rechenpixel pro Standardabweichung.
    // Die Vorschau rechnet gröber, damit das Malen flüssig bleibt; das
    // Zusammensetzen genauer.
    function featheredMask(maskImg, w, h, feather, workEdge, samples) {
        var out = document.createElement('canvas');
        out.width = w; out.height = h;
        var ctx = out.getContext('2d');
        var blur = Math.min(200, (feather || 0) * Math.max(w, h) / 512);
        if (blur <= 0.5) {
            ctx.drawImage(maskImg, 0, 0, w, h);
            return out;
        }

        var s = Math.min(1, (workEdge || 1024) / Math.max(w, h), (samples || BLUR_SAMPLES) / blur);
        var ww = Math.max(1, Math.round(w * s));
        var wh = Math.max(1, Math.round(h * s));
        var work = document.createElement('canvas');
        work.width = ww; work.height = wh;
        // Pixel werden hier gelesen und geschrieben – im Arbeitsspeicher statt
        // auf der Grafikkarte spart das die langsame Rückübertragung.
        var wctx = work.getContext('2d', { willReadFrequently: true });
        wctx.imageSmoothingEnabled = true;
        wctx.imageSmoothingQuality = 'high';
        wctx.drawImage(maskImg, 0, 0, ww, wh);

        var img = wctx.getImageData(0, 0, ww, wh);
        var d = img.data;
        var n = ww * wh;
        var a = new Float32Array(n);
        var i, p;
        for (i = 0; i < n; i++) a[i] = d[i * 4 + 3];
        gaussBlur(a, ww, wh, blur * s);
        for (i = 0; i < n; i++) {
            p = i * 4;
            d[p] = MASK_RGB[0]; d[p + 1] = MASK_RGB[1]; d[p + 2] = MASK_RGB[2];
            d[p + 3] = a[i];
        }
        wctx.putImageData(img, 0, 0);

        // Fürs Vergrössern einer bereits weichen Kante genügt die normale
        // Interpolation – 'high' kostet hier ein Vielfaches ohne sichtbaren Gewinn.
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'low';
        ctx.drawImage(work, 0, 0, w, h);
        releaseCanvas(work);
        return out;
    }

    // Gibt den Speicher der Zeichenfläche sofort frei, statt auf die
    // Speicherbereinigung zu warten – auf Mobilgeräten ist das der Unterschied
    // zwischen „läuft“ und „Tab weg“.
    function releaseCanvas(canvas) {
        if (!canvas) return;
        canvas.width = 1;
        canvas.height = 1;
    }

    function needImage(src, what) {
        if (!src) return Promise.reject(new Error(what + ' fehlt.'));
        return loadImage(src).catch(function () {
            throw new Error(what + ' konnte nicht geladen werden.');
        });
    }

    // Ergebnis = Modellbild im Maskenbereich, Original ausserhalb – gerechnet
    // aus bereits geladenen Bildern, in w × h. Gibt ein Canvas zurück, das der
    // Aufrufer wieder freigibt. workEdge/samples wie bei featheredMask.
    function composeInpaint(res, base, mask, w, h, featherValue, workEdge, samples) {
        var soft = null, clipped = null, out = null;
        try {
            soft = featheredMask(mask, w, h, featherValue, workEdge, samples);

            clipped = document.createElement('canvas');
            clipped.width = w; clipped.height = h;
            var cctx = clipped.getContext('2d');
            cctx.drawImage(res, 0, 0, w, h);
            cctx.globalCompositeOperation = 'destination-in';
            cctx.drawImage(soft, 0, 0);
            releaseCanvas(soft); soft = null;

            out = document.createElement('canvas');
            out.width = w; out.height = h;
            var octx = out.getContext('2d');
            octx.drawImage(base, 0, 0, w, h);
            octx.drawImage(clipped, 0, 0);
            releaseCanvas(clipped); clipped = null;

            var done = out;
            out = null;
            return done;
        } finally {
            releaseCanvas(soft);
            releaseCanvas(clipped);
            releaseCanvas(out);
        }
    }

    // Canvas → PNG-Data-URL; das Canvas wird dabei freigegeben.
    function canvasToPng(canvas) {
        var w = canvas.width, h = canvas.height;
        try {
            var url = canvas.toDataURL('image/png');
            // Reicht der Zeichenspeicher nicht, liefern manche Browser
            // „data:,“ zurück, statt einen Fehler zu werfen.
            if (!url || url.length < 1024) {
                throw new Error('Das Bild ist zu gross für diesen Browser (' + w + ' × ' + h + ' px).');
            }
            return url;
        } finally {
            releaseCanvas(canvas);
        }
    }

    function compositeInpaint(resultUrl, snap) {
        return Promise.all([
            needImage(resultUrl, 'Das Ergebnis'),
            needImage(snap.base, 'Das Basisbild'),
            needImage(snap.overlay, 'Die Maske')
        ]).then(function (imgs) {
            return canvasToPng(composeInpaint(imgs[0], imgs[1], imgs[2], snap.w, snap.h, snap.feather));
        });
    }

    /* ------------------------------------------------------------------ */
    /* Format                                                              */
    /* ------------------------------------------------------------------ */

    var ratioSelect = $('#ratioSelect');
    var tierSeg = $('#tierSeg');
    var modelSeg = $('#modelSeg');

    var currentRatio = 'auto';
    var currentTier = '2K';
    var currentModel = 'gpt';

    try {
        currentRatio = localStorage.getItem(RATIO_STORAGE) || 'auto';
        currentTier = localStorage.getItem(TIER_STORAGE) || '2K';
        var savedModel = localStorage.getItem(MODEL_STORAGE);
        if (savedModel === 'nano' || savedModel === 'nano3') currentModel = savedModel;
    } catch (e) { /* egal */ }
    if (!TIER_PX[currentTier]) currentTier = '2K';

    // Beide Nano-Banana-Modelle: kein Qualitätsregler, Auflösung 2K/4K.
    function isGoogle(model) { return model === 'nano' || model === 'nano3'; }
    function isNano() { return isGoogle(currentModel); }
    // Transparenter Hintergrund: GPT Image und Nano Banana 3.
    function canTransparent(model) { return model === 'gpt' || model === 'nano3'; }
    function modelLabel(model) { return model === 'nano3' ? NANO3_LABEL : model === 'nano' ? NANO_LABEL : 'GPT Image'; }
    function nanoEndpoint(model, text) {
        if (model === 'nano3') return text ? NANO3_TEXT_QUEUE_URL : NANO3_QUEUE_URL;
        return text ? NANO_TEXT_QUEUE_URL : NANO_QUEUE_URL;
    }

    // Nano Banana 3 kennt dieselben Seitenverhältnisse wie 2.1.
    function ratiosFor(model) {
        var fam = isGoogle(model) ? 'nano' : model;
        return RATIOS.filter(function (r) { return !r.only || r.only === fam; });
    }

    function fillRatios() {
        var list = ratiosFor(currentModel);
        ratioSelect.innerHTML = '';
        list.forEach(function (r) {
            var o = document.createElement('option');
            o.value = r.value;
            o.textContent = r.label || r.value;
            ratioSelect.appendChild(o);
        });
        currentRatio = nearestRatio(currentRatio, currentModel);
        ratioSelect.value = currentRatio;
    }

    // Das Format beim anderen Modell: dasselbe, wenn es dort existiert, sonst
    // das nächstliegende Seitenverhältnis.
    function nearestRatio(value, model) {
        var list = ratiosFor(model);
        if (list.some(function (r) { return r.value === value; })) return value;
        var cur = ratioEntry(value), best = 'auto', bestDist = Infinity;
        if (cur.w) {
            list.forEach(function (r) {
                if (!r.w) return;
                var dist = Math.abs(Math.log((r.w / r.h) / (cur.w / cur.h)));
                if (dist < bestDist) { bestDist = dist; best = r.value; }
            });
        }
        return best;
    }

    function ratioEntry(value) {
        for (var i = 0; i < RATIOS.length; i++) if (RATIOS[i].value === value) return RATIOS[i];
        return RATIOS[0];
    }

    function dimsFor(value, tier, textToImage) {
        var r = ratioEntry(value);
        if (!r.w) {
            if (!textToImage) return null;         // Edit: AUTO folgt dem Eingabebild
            r = ratioEntry(TEXT_FALLBACK_RATIO);   // AUTO hat ohne Eingabebild nichts abzuleiten
        }
        var long = TIER_PX[tier] || TIER_PX['2K'];
        var w, h;
        if (r.w >= r.h) { w = long; h = long * r.h / r.w; }
        else { h = long; w = long * r.w / r.h; }

        var s = Math.min(1, GPT_MAX_EDGE / Math.max(w, h), Math.sqrt(GPT_MAX_PX / (w * h)));
        w *= s; h *= s;
        var up = Math.sqrt(GPT_MIN_PX / (w * h));
        if (up > 1) { w *= up; h *= up; }
        var snap16 = function (v) { return Math.max(256, Math.round(v / 16) * 16); };
        w = snap16(w); h = snap16(h);
        // Das Runden auf 16er-Schritte kann eine Grenze knapp reissen – dann
        // die längere Kante nachziehen, bis alles wieder passt.
        var guard = 0;
        while (guard++ < 300 && Math.min(w, h) > 256 &&
               (Math.max(w, h) > GPT_MAX_EDGE || w * h > GPT_MAX_PX || Math.max(w / h, h / w) > 3)) {
            if (w >= h) w -= 16; else h -= 16;
        }
        return { width: w, height: h };
    }

    function textRatio() {
        return currentRatio === 'auto' ? TEXT_FALLBACK_RATIO : currentRatio;
    }

    // Das erste Bild bestimmt das Seitenverhältnis. Bilder aus einem Ergebnis
    // kennen ihre Masse noch nicht – die werden dann einmal nachgemessen.
    function measureRef(item) {
        if (!item || item.w || item.measuring) return;
        item.measuring = true;
        var probe = new Image();
        probe.onload = function () {
            item.w = probe.naturalWidth;
            item.h = probe.naturalHeight;
            item.measuring = false;
            syncRatioToFirstImage();
        };
        probe.onerror = function () { item.measuring = false; };
        probe.src = item.dataUrl;
    }

    function closestRatio() {
        var first = refs[0];
        if (!first || !first.w || !first.h) return null;
        var target = first.w / first.h;
        var best = null, bestDist = Infinity;
        ratiosFor(currentModel).forEach(function (r) {
            if (!r.w) return;
            var dist = Math.abs(Math.log((r.w / r.h) / target));
            if (dist < bestDist) { bestDist = dist; best = r.value; }
        });
        return best;
    }

    // Neues erstes Bild → dessen Seitenverhältnis wird gesetzt, auch über AUTO
    // hinweg. Damit steht die Auflösung fest, statt vom Modell zu kommen.
    var matchedFirst = null;

    function syncRatioToFirstImage() {
        var first = refs[0];
        if (mode !== 'edit' || !first) { matchedFirst = null; updateFormatUI(); return; }
        if (!first.w || !first.h) { measureRef(first); updateFormatUI(); return; }
        if (matchedFirst !== first.id) {
            matchedFirst = first.id;
            var match = closestRatio();
            if (match && match !== currentRatio) {
                currentRatio = match;
                ratioSelect.value = match;
            }
        }
        updateFormatUI();
    }

    // 'xhigh' heisst im UI „high+“, damit es sich von der Stufe darunter
    // unterscheidet und trotzdem nicht als API-Name dasteht.
    function qualityLabel(value) {
        if (value === 'nano') return NANO_LABEL;
        if (value === 'nano3') return NANO3_LABEL;
        var i = QUALITY_STEPS.indexOf(value);
        return i < 0 ? '' : QUALITY_LABELS[i];
    }

    function modeLabel(m) {
        if (m && m.indexOf('tool-') === 0) {
            var t = NANO3_TOOLS[m.slice(5)];
            return t ? t.label : 'Tool';
        }
        if (m === 'inpaint') return 'Inpaint';
        if (m === 'text') return 'Text';
        return 'Edit';
    }

    function updateFormatUI() {
        // Im Inpaint-Modus folgt die Ausgabe zwingend dem Basisbild, und das
        // Zusammensetzen füllt transparente Stellen wieder – beides ohne Wahl.
        $('#formatCard').classList.toggle('hidden', mode === 'inpaint' || mode === 'tools');
        // Nano Banana: keine Qualitätsstufe; transparenter Hintergrund nur bei 3.
        $('#qualityCard').classList.toggle('hidden', isNano() || mode === 'tools');
        $('#bgTransparentLabel').classList.toggle('hidden', !canTransparent(currentModel));
        $$('.seg-btn', modelSeg).forEach(function (b) {
            b.classList.toggle('is-active', b.dataset.model === currentModel);
        });
        // AUTO leitet vom Eingabebild ab – ohne Bild greift statt dessen 3:2,
        // dann zählt auch die Grössenwahl wieder. Nano Banana wendet die
        // Auflösung auch bei AUTO an.
        tierSeg.classList.toggle('is-off', !isNano() && currentRatio === 'auto' && refs.length > 0);

        $$('.seg-btn', tierSeg).forEach(function (b) {
            b.classList.toggle('is-active', b.dataset.tier === currentTier);
        });
        updateToolUI();
    }

    /* ------------------------------------------------------------------ */
    /* Nano Banana 3 Tools                                                 */
    /* ------------------------------------------------------------------ */

    function toolTier() {
        var t = NANO3_TOOLS[currentTool];
        var v = toolTiers[currentTool];
        return t.tiers.indexOf(v) >= 0 ? v : t.tier;
    }

    function saveToolState() {
        try {
            localStorage.setItem(TOOL_STORAGE, JSON.stringify({ tool: currentTool, tiers: toolTiers, ratio: toolRatio }));
        } catch (e) { /* egal */ }
    }

    function updateToolUI() {
        var on = mode === 'tools';
        var t = NANO3_TOOLS[currentTool];
        $('#toolsCard').classList.toggle('hidden', !on);
        modelSeg.classList.toggle('hidden', on);
        $$('.seg-btn', $('#toolSeg')).forEach(function (b) {
            b.classList.toggle('is-active', b.dataset.tool === currentTool);
        });
        $('#toolHint').textContent = t.hint;
        var tierBox = $('#toolTierSeg');
        tierBox.innerHTML = '';
        t.tiers.forEach(function (tier) {
            var b = el('button', 'seg-btn' + (tier === toolTier() ? ' is-active' : ''), tier);
            b.type = 'button';
            b.dataset.tier = tier;
            tierBox.appendChild(b);
        });
        // Seitenverhältnis nur für ein SVG ohne Bild – sonst folgt es dem Bild.
        $('#toolRatio').classList.toggle('hidden', !(currentTool === 'svg' && !refs.length));
        $('#prompt').placeholder = on ? t.placeholder : 'Prompt';
        $('#genBtn').textContent = on ? 'Ausführen' : 'Generieren';
        $('#uploadLabel').textContent = !on ? 'Referenzbilder' : t.needsImage ? 'Bild' : 'Referenzbilder (optional)';
    }

    (function initTools() {
        var sel = $('#toolRatio');
        ratiosFor('nano3').forEach(function (r) {
            var o = document.createElement('option');
            o.value = r.value;
            o.textContent = r.label || r.value;
            sel.appendChild(o);
        });
        if (!ratiosFor('nano3').some(function (r) { return r.value === toolRatio; })) toolRatio = '1:1';
        sel.value = toolRatio;
        sel.addEventListener('change', function () { toolRatio = sel.value; saveToolState(); });
        $$('.seg-btn', $('#toolSeg')).forEach(function (b) {
            b.addEventListener('click', function () {
                currentTool = b.dataset.tool;
                saveToolState();
                renderPreviews();
            });
        });
        $('#toolTierSeg').addEventListener('click', function (e) {
            var b = e.target.closest('[data-tier]');
            if (!b) return;
            toolTiers[currentTool] = b.dataset.tier;
            saveToolState();
            updateToolUI();
        });
    })();

    function cutoutObjects(text) {
        return String(text || '').split(/[,;\n]+/).map(function (x) { return x.trim(); })
            .filter(Boolean).slice(0, 10);
    }

    function toolSnapshot(promptText) {
        var t = NANO3_TOOLS[currentTool];
        var first = refs[0] || null;
        if (t.needsImage && !first) throw new Error('Bitte zuerst ein Bild wählen.');
        var tier = toolTier();
        if (currentTool === 'upscale' && tier === '8K' && first && first.w && Math.max(first.w, first.h) < UP8_MIN_EDGE) {
            throw new Error('8K braucht ein Bild ab etwa 2K (dieses hat ' + first.w + ' × ' + first.h +
                ' px). Zuerst auf 4K hochskalieren.');
        }
        if (currentTool === 'svg' && !first && promptText.length < 3) {
            throw new Error('Für ein SVG ohne Bild bitte im Prompt beschreiben, was es zeigen soll.');
        }
        return {
            mode: 'tool-' + currentTool,
            tool: currentTool,
            prompt: promptText,
            model: 'nano3',
            tier: tier,
            endpoint: NANO3_TOOL_BASE + t.path,
            refs: currentTool === 'svg' ? refs.slice() : [first],
            ratio: currentTool === 'svg' && !first ? toolRatio : 'auto',
            formatLabel: t.label + ' · ' + tier
        };
    }

    // Hochskalieren und Freistellen bekommen das Original statt der
    // 2K-Arbeitskopie, solange es (bis 4K) in die Anfrage passt.
    function toolInput(ref) {
        var src = ref.source;
        if (!src || src === ref.dataUrl) return Promise.resolve(ref.dataUrl);
        return prepareRef(src, 4096).then(function (out) {
            return approxBytes(out.dataUrl) > (MAX_PAYLOAD_MB - 1) * 1048576 ? ref.dataUrl : out.dataUrl;
        }).catch(function () { return ref.dataUrl; });
    }

    function hasAlpha(src) {
        if (/^data:image\/jpe?g/i.test(src)) return Promise.resolve(false);
        return loadImage(src).then(function (img) {
            var k = Math.min(1, 256 / Math.max(img.width, img.height));
            var c = document.createElement('canvas');
            c.width = Math.max(1, Math.round(img.width * k));
            c.height = Math.max(1, Math.round(img.height * k));
            var x = c.getContext('2d', { willReadFrequently: true });
            x.drawImage(img, 0, 0, c.width, c.height);
            var d = x.getImageData(0, 0, c.width, c.height).data;
            releaseCanvas(c);
            for (var i = 3; i < d.length; i += 4) { if (d[i] < 250) return true; }
            return false;
        }).catch(function () { return false; });
    }

    function toolPayload(spec, images, alpha) {
        var p;
        if (spec.tool === 'upscale') {
            // 8K als PNG hat schnell 100 MB – ohne Transparenz als JPEG.
            p = { image_urls: [images[0]], resolution: spec.tier,
                output_format: spec.tier === '8K' && !alpha ? 'jpeg' : 'png' };
        } else if (spec.tool === 'cutout') {
            var objects = cutoutObjects(spec.prompt);
            p = { image_url: images[0], placement: 'original', resolution: spec.tier };
            if (objects.length) {
                p.objects = objects;
                if (objects.length > 1) p.thinking_level = 'high';
            } else {
                p.prompt = CUTOUT_PROMPT;
            }
        } else {
            p = { prompt: (spec.prompt || SVG_PROMPT) + '\n\n' + SVG_VECTOR, aspect_ratio: spec.ratio, resolution: spec.tier };
            if (images.length) p.image_urls = images;
        }
        if (nano3Safety) p.safety_tolerance = NANO_SAFETY;
        return p;
    }

    /* SVG: Grösse, Verträglichkeit, Inhalt */

    // Grösse aus width/height (px) des Wurzel-Tags, sonst aus der viewBox.
    function svgSize(text) {
        var head = (String(text).match(/<svg\b[^>]*>/i) || [''])[0];
        function px(name) {
            var m = head.match(new RegExp('\\s' + name + '\\s*=\\s*["\']\\s*([\\d.]+)\\s*(?:px)?\\s*["\']', 'i'));
            return m ? parseFloat(m[1]) : 0;
        }
        var w = px('width'), h = px('height');
        var sized = !!(w && h);
        var vb = head.match(/viewBox\s*=\s*["']\s*[-\d.e]+[\s,]+[-\d.e]+[\s,]+([\d.e]+)[\s,]+([\d.e]+)/i);
        if (!sized && vb) {
            var vw = parseFloat(vb[1]), vh = parseFloat(vb[2]);
            if (vw > 0 && vh > 0) {
                if (w) h = w * vh / vw;
                else if (h) w = h * vw / vh;
                else { w = vw; h = vh; }
            }
        }
        return { w: Math.round(w) || 1024, h: Math.round(h) || 1024, sized: sized };
    }

    // Das Modell schreibt SVG-2-`href` an eingebettete Bilder. Illustrator und
    // andere Programme lesen nur `xlink:href` und lassen diese Ebenen weg –
    // übrig bleiben ein paar Formen auf Weiss. Deshalb `xlink:href` (samt
    // Namensraum) neben jedes `href`, und width/height, wo sie fehlen.
    function svgCompat(text) {
        var out = String(text);
        var head = (out.match(/<svg\b[^>]*>/i) || [''])[0];
        if (!head) return out;
        var fixed = head;
        if (!/\sxmlns:xlink\s*=/.test(head)) fixed = fixed.replace(/<svg\b/i, '<svg xmlns:xlink="http://www.w3.org/1999/xlink"');
        if (!/\sxmlns\s*=/.test(head)) fixed = fixed.replace(/<svg\b/i, '<svg xmlns="http://www.w3.org/2000/svg"');
        var size = svgSize(head);
        if (!size.sized) {
            fixed = fixed.replace(/\s(width|height)\s*=\s*("[^"]*"|'[^']*')/gi, '')
                .replace(/<svg\b/i, '<svg width="' + size.w + '" height="' + size.h + '"');
        }
        out = out.replace(head, fixed);
        return out.replace(/<(image|use|feImage|textPath)\b[^>]*>/gi, function (tag) {
            if (/\sxlink:href\s*=/.test(tag)) return tag;
            var m = tag.match(/\shref\s*=\s*("[^"]*"|'[^']*')/);
            return m ? tag.replace(m[0], m[0] + ' xlink:href=' + m[1]) : tag;
        });
    }

    function svgStats(text) {
        function n(re) { return (String(text).match(re) || []).length; }
        return {
            shapes: n(/<(path|rect|circle|ellipse|polygon|polyline|line)\b/gi),
            texts: n(/<text\b/gi),
            images: n(/<image\b/gi)
        };
    }

    function svgInfoText(o) {
        if (!o.stats) return 'SVG';
        var s = o.stats;
        return 'SVG · ' + o.w + ' × ' + o.h + ' · ' + s.shapes + (s.shapes === 1 ? ' Form' : ' Formen') +
            ' · ' + s.texts + (s.texts === 1 ? ' Text' : ' Texte') +
            ' · ' + s.images + (s.images === 1 ? ' eingebettetes Bild' : ' eingebettete Bilder');
    }

    function svgTextOf(url) {
        var m = /^data:[^,]*?(;base64)?,/.exec(url);
        if (m) {
            var body = url.slice(m[0].length);
            if (!m[1]) return Promise.resolve(decodeURIComponent(body));
            var bin = atob(body);
            var bytes = new Uint8Array(bin.length);
            for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
            return Promise.resolve(new TextDecoder().decode(bytes));
        }
        return fetch(url, { cache: 'no-store' }).then(function (r) {
            if (!r.ok) throw new Error('HTTP ' + r.status);
            return r.text();
        });
    }

    function loadSvg(url) {
        return svgTextOf(url).then(function (text) {
            var fixed = svgCompat(text);
            var size = svgSize(fixed);
            return blobToDataUrl(new Blob([fixed], { type: 'image/svg+xml' })).then(function (dataUrl) {
                return { dataUrl: dataUrl, stats: svgStats(fixed), w: size.w, h: size.h };
            });
        });
    }

    // Antwort von fal → [{ dataUrl, remote, label, svg?, preview?, stats?, w?, h? }]
    function toolOutputs(spec, data) {
        var desc = data && data.description ? ' Antwort des Modells: ' + String(data.description).slice(0, 200) : '';
        if (spec.tool === 'svg') {
            if (!data || !data.svg || !data.svg.url) throw new Error('fal hat kein SVG zurückgegeben.' + desc);
            var prev = data.preview_image && data.preview_image.url;
            return Promise.all([
                loadSvg(data.svg.url).catch(function (e) {
                    console.warn('SVG liess sich nicht lesen:', e);
                    return { dataUrl: null, stats: null, w: 0, h: 0 };
                }),
                prev ? toDataUrl(prev).catch(function () { return null; }) : null
            ]).then(function (r) {
                var o = r[0];
                if (o.stats) console.info('[fal] SVG:', o.stats);
                return [{ svg: true, dataUrl: o.dataUrl, remote: data.svg.url, preview: r[1], stats: o.stats, w: o.w, h: o.h, label: 'SVG' }];
            });
        }
        var list = ((data && data.images) || []).filter(function (x) { return x && x.url; });
        if (!list.length) throw new Error('Die API hat kein Bild zurückgegeben.' + desc);
        if (spec.tool === 'upscale') list = list.slice(0, 1);
        var objects = spec.tool === 'cutout' ? cutoutObjects(spec.prompt) : [];
        return Promise.all(list.map(function (x, i) {
            return toDataUrl(x.url).catch(function () { return null; }).then(function (dataUrl) {
                var label = spec.tool === 'upscale' ? 'Hochskaliert · ' + spec.tier
                    : (objects[i] || (list.length > 1 ? 'Objekt ' + (i + 1) : 'Freigestellt'));
                return { dataUrl: dataUrl, remote: x.url, label: label };
            });
        }));
    }

    function showToolResult(ui, spec, outs) {
        ui.stopBar();
        ui.setStatus(ui.statusText || 'Fertig');
        ui.dismissible();
        var wrap = el('div', 'tool-results' + (outs.length > 1 ? ' is-multi' : ''));
        outs.forEach(function (o) {
            var fig = el('figure', 'tool-result');
            var img = el('img', 'job-img is-alpha');
            // SVG: die SVG-Datei selbst, nicht die Vorschau.
            var shown = o.dataUrl || o.remote;
            img.src = shown;
            img.alt = o.label;
            img.addEventListener('click', function () { openLightbox(shown); });
            fig.appendChild(img);
            var cap = el('figcaption', 'tool-cap');
            if (outs.length > 1 || spec.tool === 'cutout') cap.appendChild(el('span', 'tool-label', o.label));
            var size = el('span', 'tool-size');
            cap.appendChild(size);
            if (o.svg) size.textContent = svgInfoText(o);
            else {
                img.addEventListener('load', function onSize() {
                    img.removeEventListener('load', onSize);
                    if (img.naturalWidth) size.textContent = sizeText(img.naturalWidth, img.naturalHeight);
                });
            }
            fig.appendChild(cap);
            var acts = el('div', 'job-actions');
            var name = 'fhnw-imageeditor-' + Date.now() + (o.svg ? '.svg' : '.png');
            addAction(acts, o.svg ? 'SVG herunterladen' : 'Herunterladen', function () { download(shown, name); }, true);
            if (o.svg && o.preview) {
                addAction(acts, 'PNG herunterladen', function () { download(o.preview, name.replace(/\.svg$/, '.png')); });
            }
            // Weiterverwenden als Rasterbild – beim SVG über die Vorschau von fal.
            var raster = o.svg ? o.preview : shown;
            if (raster) {
                addAction(acts, 'Als Quellbild übernehmen', function () { useAsSource(raster); });
                if (!o.svg) addAction(acts, 'In Inpaint öffnen', function () { openInInpaint(raster); });
            }
            fig.appendChild(acts);
            wrap.appendChild(fig);
        });
        ui.card.insertBefore(wrap, ui.actions);
    }

    function saveToolHistory(spec, outs) {
        var base = Date.now();
        return outs.reduce(function (chain, o, i) {
            return chain.then(function () {
                var data = o.dataUrl || o.remote;
                if (!data) return;
                return addHistory({
                    id: uid(),
                    ts: base + (outs.length - i),
                    mode: spec.mode,
                    prompt: spec.prompt || o.label,
                    format: spec.formatLabel,
                    quality: 'nano3',
                    dataUrl: data,
                    // Vorschaubild beim SVG aus fals Vorschau: Safari lässt die
                    // eingebetteten Ebenen weg, wenn es ein SVG auf ein Canvas zeichnet.
                    thumbSrc: o.svg ? o.preview : null,
                    svg: !!o.svg
                });
            });
        }, Promise.resolve());
    }

    function runToolJob(spec, key) {
        var ui = createJobCard(spec);
        var state = { cancelled: false };
        var started = Date.now();
        var cancelBtn = addAction(ui.actions, 'Abbrechen', function () {
            state.cancelled = true;
            ui.stopBar();
            ui.setHint(null);
            ui.setStatus('Abgebrochen');
            ui.dismissible();
            cancelBtn.remove();
        });
        ui.setStatus('Wird vorbereitet …');
        var prep = spec.tool === 'svg'
            ? Promise.resolve(spec.refs.map(function (r) { return r.dataUrl; }))
            : toolInput(spec.refs[0]).then(function (u) { return [u]; });

        prep.then(function (images) {
            var bytes = images.reduce(function (sum, u) { return sum + approxBytes(u); }, 0);
            if (bytes > MAX_PAYLOAD_MB * 1024 * 1024) {
                throw new Error('Die gewählten Bilder sind zusammen zu gross (' + (bytes / 1048576).toFixed(1) +
                    ' MB). Bitte weniger oder kleinere Bilder verwenden.');
            }
            var alphaCheck = spec.tool === 'upscale' && spec.tier === '8K' ? hasAlpha(images[0]) : Promise.resolve(false);
            return alphaCheck.then(function (alpha) {
                if (state.cancelled) throw new Error('__cancelled__');
                ui.setStatus('Wird gesendet …');
                return falJob(toolPayload(spec, images, alpha), key, spec.endpoint, ui, state, started,
                    NANO3_LABEL + ' ' + NANO3_TOOLS[spec.tool].label);
            });
        }).then(function (data) {
            return toolOutputs(spec, data);
        }).then(function (outs) {
            if (state.cancelled) return;
            cancelBtn.remove();
            showToolResult(ui, spec, outs);
            return saveToolHistory(spec, outs);
        }).catch(function (err) {
            if (state.cancelled || err.message === '__cancelled__') {
                if (state.handle) falCancel(state.handle.cancel_url, key);
                return;
            }
            console.error(err);
            ui.fail(err.message || String(err));
            if (cancelBtn.parentNode) cancelBtn.remove();
            addAction(ui.actions, 'Erneut versuchen', function () {
                ui.card.remove();
                runJob(spec, getKey());
            }, true);
        });
    }


    /* ------------------------------------------------------------------ */
    /* Qualität                                                            */
    /* ------------------------------------------------------------------ */

    var qualityRange = $('#qualityRange');
    var qualityDots = $('#qualityDots');
    var THUMB_PX = 16;                     // muss zur Breite in styles.css passen
    var currentQuality = 0;

    try {
        var storedQuality = parseInt(localStorage.getItem(QUALITY_STORAGE), 10);
        // Ein gespeicherter Wert oberhalb der Skala (früher gab es eine Stufe
        // mehr) rutscht auf die höchste, statt auf low zurückzufallen.
        if (storedQuality >= 0) currentQuality = Math.min(storedQuality, QUALITY_STEPS.length - 1);
    } catch (e) { /* egal */ }

    qualityRange.max = String(QUALITY_STEPS.length - 1);
    qualityRange.value = String(currentQuality);

    // Ein Punkt pro Stufe, genau unter der jeweiligen Position des Reglers.
    QUALITY_STEPS.forEach(function (name, i) {
        var dot = document.createElement('i');
        var p = i / (QUALITY_STEPS.length - 1);
        dot.style.left = 'calc(' + (p * 100) + '% + ' + ((0.5 - p) * THUMB_PX).toFixed(2) + 'px)';
        dot.title = name;
        qualityDots.appendChild(dot);
    });

    function updateQualityDots() {
        $$('i', qualityDots).forEach(function (dot, i) {
            dot.classList.toggle('is-on', i <= currentQuality);
        });
    }
    updateQualityDots();

    qualityRange.addEventListener('input', function () {
        currentQuality = parseInt(qualityRange.value, 10) || 0;
        try { localStorage.setItem(QUALITY_STORAGE, String(currentQuality)); } catch (e) { /* egal */ }
        updateQualityDots();
    });

    $$('.seg-btn', modelSeg).forEach(function (b) {
        b.addEventListener('click', function () {
            currentModel = isGoogle(b.dataset.model) ? b.dataset.model : 'gpt';
            try { localStorage.setItem(MODEL_STORAGE, currentModel); } catch (e) {}
            fillRatios();
            try { localStorage.setItem(RATIO_STORAGE, currentRatio); } catch (e) {}
            matchedFirst = null;
            syncRatioToFirstImage();
        });
    });

    ratioSelect.addEventListener('change', function () {
        currentRatio = ratioSelect.value;
        try { localStorage.setItem(RATIO_STORAGE, currentRatio); } catch (e) {}
        updateFormatUI();
    });

    $$('.seg-btn', tierSeg).forEach(function (b) {
        b.addEventListener('click', function () {
            currentTier = b.dataset.tier;
            try { localStorage.setItem(TIER_STORAGE, currentTier); } catch (e) {}
            updateFormatUI();
        });
    });

    /* ------------------------------------------------------------------ */
    /* fal.ai Queue                                                        */
    /* ------------------------------------------------------------------ */

    // fals Inhaltsprüfung: categories sagt, was beanstandet wurde, und
    // 'model_moderated' darin, dass die Moderation des Modells selbst (OpenAI
    // bzw. Google) abgelehnt hat – ohne diesen Eintrag war es fals Filter.
    function contentPolicyText(d) {
        var cats = Array.isArray(d.categories) ? d.categories : [];
        var labels = cats.filter(function (c) { return c !== 'model_moderated'; });
        var field = d.loc && d.loc.length ? String(d.loc[d.loc.length - 1]) : '';
        var text = 'Vom Inhaltsfilter abgelehnt';
        if (field === 'prompt') text += ' (Prompt)';
        else if (/image/.test(field)) text += ' (Bild)';
        if (labels.length) text += ' – ' + labels.join(', ');
        if (cats.length) text += ' · geprüft von ' + (cats.indexOf('model_moderated') >= 0 ? 'der Moderation des Modells' : 'fal');
        return text + '.';
    }

    function isContentPolicy(body) {
        var detail = body && body.detail;
        return Array.isArray(detail) && detail.some(function (d) { return d && d.type === 'content_policy_violation'; });
    }

    function errorText(res, body) {
        var detail = body && body.detail;
        if (typeof detail === 'string') return detail;
        if (Array.isArray(detail) && detail.length) {
            return detail.map(function (d) {
                if (d && d.type === 'content_policy_violation') return contentPolicyText(d);
                return (d.loc ? d.loc.join('.') + ': ' : '') + (d.msg || JSON.stringify(d));
            }).join(' | ');
        }
        if (body && body.message) return body.message;
        if (res.status === 401 || res.status === 403) return 'API-Key ungültig oder ohne Berechtigung (HTTP ' + res.status + ').';
        if (res.status === 402) return 'Kein Guthaben auf dem fal.ai-Konto (HTTP 402).';
        if (res.status === 429) return 'Zu viele Anfragen – bitte kurz warten (HTTP 429).';
        return 'HTTP ' + res.status + ' ' + (res.statusText || '');
    }

    function readError(res) {
        return res.text().then(function (txt) {
            var body = null;
            try { body = JSON.parse(txt); } catch (e) { /* kein JSON */ }
            var msg = errorText(res, body);
            if (!body && txt) msg += ' – ' + txt.slice(0, 200);
            var err = new Error(msg);
            err.status = res.status;
            err.body = body;
            err.contentPolicy = isContentPolicy(body) ||
                /safety system|content checker|content policy|moderation/i.test(msg);
            return err;
        });
    }

    // 75 → „1:15 min“, 42 → „42 s“
    function fmtDuration(secs) {
        secs = Math.max(0, Math.round(secs));
        if (secs < 60) return secs + ' s';
        var s = secs % 60;
        return Math.floor(secs / 60) + ':' + (s < 10 ? '0' : '') + s + ' min';
    }

    // Ab dieser Wartezeit auf Position 0 sagt die Statuszeile, dass fal die
    // Anfrage noch nicht gestartet hat – vor ihr steht nichts mehr, sie wartet
    // auf einen freien Platz im fal-Konto oder auf Kapazität beim Modell.
    var LONG_QUEUE_SECS = 20;

    function falSubmit(payload, key, endpoint) {
        return fetch(endpoint || QUEUE_URL, {
            method: 'POST',
            headers: { 'Authorization': 'Key ' + key, 'Content-Type': 'application/json' },
            body: JSON.stringify(payload)
        }).then(function (res) {
            if (!res.ok) return readError(res).then(function (e) { throw e; });
            return res.json();
        });
    }

    // Weist fal eine GPT-Anfrage schon beim Absenden zurück, während sie um die
    // lockerere Prüfung bittet, einmal ohne diesen Wunsch neu senden. Fehler
    // beim Generieren selbst (z. B. eine Ablehnung durch die Inhaltsprüfung)
    // kommen erst später und lösen keinen zweiten Versuch aus.
    // Feld, das fal in einer Validierungsantwort beanstandet
    // ({detail: [{loc: ['body', 'feld'], …}]}), sonst null.
    function rejectedField(err) {
        var d = err && err.body && err.body.detail;
        if (!Array.isArray(d)) return null;
        for (var i = 0; i < d.length; i++) {
            var loc = d[i] && d[i].loc;
            if (Array.isArray(loc) && loc.length) return String(loc[loc.length - 1]);
        }
        return null;
    }

    function submitWithFallback(payload, key, endpoint) {
        return falSubmit(payload, key, endpoint).catch(function (err) {
            var rejected = err && !err.contentPolicy &&
                (err.status === 400 || err.status === 403 || err.status === 422);
            // Nano Banana 3: safety_tolerance abgelehnt – ohne ihn neu senden.
            if (rejected && endpoint && endpoint.indexOf(NANO3_TEXT_MODEL_ID) >= 0 &&
                    'safety_tolerance' in payload && rejectedField(err) === 'safety_tolerance') {
                console.warn('fal hat safety_tolerance bei Nano Banana 3 abgelehnt – Anfrage geht ohne den Parameter neu raus.');
                var r3 = {};
                Object.keys(payload).forEach(function (k) { if (k !== 'safety_tolerance') r3[k] = payload[k]; });
                return falSubmit(r3, key, endpoint).then(function (h) { nano3Safety = false; return h; });
            }
            if (!rejected || payload.enable_safety_checker !== false) throw err;
            console.warn('fal hat enable_safety_checker=false abgelehnt (' + err.message + ') – Anfrage geht ohne den Parameter neu raus.');
            var retry = {};
            Object.keys(payload).forEach(function (k) { if (k !== 'enable_safety_checker') retry[k] = payload[k]; });
            return falSubmit(retry, key, endpoint).then(function (h) {
                gptRelaxedScreening = false;
                return h;
            });
        });
    }

    function falPoll(statusUrl, key, onStatus, state) {
        var deadline = Date.now() + JOB_TIMEOUT_MS;

        function step() {
            if (state.cancelled) throw new Error('__cancelled__');
            if (Date.now() > deadline) throw new Error('Zeitüberschreitung – die Anfrage hat zu lange gedauert.');
            // no-store: jede Abfrage muss den aktuellen Stand von fal holen,
            // nie eine zwischengespeicherte „IN_QUEUE“-Antwort.
            return fetch(statusUrl, { cache: 'no-store', headers: { 'Authorization': 'Key ' + key } })
                .then(function (res) {
                    if (res.status === 429) return sleep(3000).then(step);
                    if (!res.ok) return readError(res).then(function (e) { throw e; });
                    return res.json().then(function (data) {
                        if (data.status === 'COMPLETED') return data;
                        onStatus(data);
                        return sleep(POLL_MS).then(step);
                    });
                });
        }
        return step();
    }

    function falResult(responseUrl, key) {
        return fetch(responseUrl, { cache: 'no-store', headers: { 'Authorization': 'Key ' + key } })
            .then(function (res) {
                if (!res.ok) return readError(res).then(function (e) { throw e; });
                return res.json();
            });
    }

    function falCancel(cancelUrl, key) {
        if (!cancelUrl) return;
        fetch(cancelUrl, { method: 'PUT', headers: { 'Authorization': 'Key ' + key } })
            .catch(function () { /* best effort */ });
    }

    /* ------------------------------------------------------------------ */
    /* Jobs                                                                */
    /* ------------------------------------------------------------------ */

    var jobsEl = $('#jobs');

    function createJobCard(spec) {
        var card = el('section', 'job');
        var head = el('div', 'job-head');
        head.appendChild(el('span', 'job-badge', modeLabel(spec.mode)));
        head.appendChild(el('span', null, spec.formatLabel));
        if (isGoogle(spec.model)) head.appendChild(el('span', 'job-quality', modelLabel(spec.model)));
        else if (qualityLabel(spec.quality)) head.appendChild(el('span', 'job-quality', qualityLabel(spec.quality)));
        var spacer = el('span', 'job-spacer');
        head.appendChild(spacer);
        var status = el('span', 'job-status', 'Wird gesendet …');
        head.appendChild(status);
        card.appendChild(head);

        if (spec.prompt) card.appendChild(el('p', 'job-prompt', spec.prompt));

        var bar = el('div', 'job-bar');
        bar.appendChild(el('span'));
        card.appendChild(bar);

        var hint = el('p', 'job-hint');
        hint.hidden = true;
        card.appendChild(hint);

        var actions = el('div', 'job-actions');
        card.appendChild(actions);

        jobsEl.insertBefore(card, jobsEl.firstChild);

        // Ist der Job durch, wird aus der Statusanzeige der Schliessen-Knopf:
        // das Ergebnis liegt im Verlauf, die Karte darf weg.
        function makeDismissible() {
            if (status.classList.contains('is-dismiss')) return;
            status.classList.add('is-dismiss');
            status.setAttribute('role', 'button');
            status.setAttribute('tabindex', '0');
            status.title = 'Schliessen';
            status.addEventListener('click', function () { card.remove(); });
            status.addEventListener('keydown', function (e) {
                if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); card.remove(); }
            });
        }

        return {
            card: card,
            setStatus: function (t) { status.textContent = t; },
            setHint: function (t) { hint.textContent = t || ''; hint.hidden = !t; },
            // Was tatsächlich zurückkam – kleiner als angefordert wird markiert.
            setSize: function (text, short) {
                var s = el('span', 'job-size' + (short ? ' is-short' : ''), text);
                head.insertBefore(s, spacer);
            },
            stopBar: function () { bar.remove(); },
            dismissible: makeDismissible,
            actions: actions,
            fail: function (msg) {
                card.classList.add('is-error');
                bar.remove();
                hint.hidden = true;
                status.textContent = 'Fehler';
                card.insertBefore(el('p', 'job-error', msg), actions);
                makeDismissible();
            }
        };
    }

    function addAction(container, label, fn, primary) {
        var b = el('button', 'btn btn-small ' + (primary ? 'btn-primary' : 'btn-ghost'), label);
        b.type = 'button';
        b.addEventListener('click', fn);
        container.appendChild(b);
        return b;
    }

    // „Als Quellbild übernehmen“ / „Als Quelle“: im Edit-Modus wird es das erste
    // Bild, im Inpaint-Modus eine weitere Referenz – das Basisbild bleibt.
    function useAsSource(url) {
        return prepareRef(url).then(function (out) {
            var item = { id: uid(), dataUrl: out.dataUrl, w: out.w, h: out.h, source: url, name: 'Ergebnis' };
            if (refs.length >= MAX_REFS) refs.pop();
            if (mode === 'inpaint') refs.push(item);
            else refs.unshift(item);
            renderPreviews();
            previewGrid.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }).catch(function (e) { alert('Bild konnte nicht übernommen werden: ' + e.message); });
    }

    function openInInpaint(url) {
        setMode('inpaint', false);
        return loadBase(url).then(function () {
            inpaintStage.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }).catch(function (err) { alert(err.message); });
    }

    // result: { dataUrl, remote, raw }  – raw ist die unveränderte Modellausgabe,
    // sie wird für das nachträgliche Anpassen von Maske und Kante gebraucht.
    function sizeText(w, h) {
        var mp = (w * h / 1e6).toLocaleString('de-CH', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
        return w + ' × ' + h + ' px · ' + mp + ' MP';
    }

    // Längere Kante, die angefordert wurde – 0, wenn das Modell sie wählt.
    function expectedEdge(spec) {
        if (spec.imageSize && spec.imageSize.width) return Math.max(spec.imageSize.width, spec.imageSize.height);
        if (isGoogle(spec.model)) return TIER_PX[spec.tier] || 0;
        return 0;
    }

    function showResult(ui, spec, result, historyId) {
        ui.stopBar();
        ui.setStatus(ui.statusText || 'Fertig');
        ui.dismissible();

        var img = el('img', 'job-img');
        // Inpaint hat die Grösse schon im Kopf (Basisbild), sonst zeigen, was kam.
        if (spec.mode !== 'inpaint') {
            img.addEventListener('load', function onSize() {
                img.removeEventListener('load', onSize);
                var w = img.naturalWidth, h = img.naturalHeight;
                if (!w) return;
                var want = expectedEdge(spec);
                var short = want > 0 && Math.max(w, h) < want * 0.9;
                ui.setSize(sizeText(w, h) + (short ? ' – kleiner als angefordert' : ''), short);
            });
        }
        img.src = result.dataUrl || result.remote;
        img.alt = spec.prompt || 'Ergebnis';
        img.addEventListener('click', function () { openLightbox(img.src); });
        ui.card.insertBefore(img, ui.actions);

        addAction(ui.actions, 'Herunterladen', function () {
            download(img.src, 'fhnw-imageeditor-' + Date.now() + '.png');
        }, true);

        addAction(ui.actions, 'Als Quellbild übernehmen', function () { useAsSource(img.src); });
        addAction(ui.actions, 'In Inpaint öffnen', function () { openInInpaint(img.src); });

        if (spec.mode === 'inpaint' && spec.composite && result.raw && spec.inpaint) {
            addTuneRow(ui, spec, result, img, historyId);
        }
    }

    // Nachträgliches Anpassen: Kante live nachregeln oder die Maske im Fenster
    // „Maske bearbeiten“ nachmalen – beides setzt das gespeicherte Rohergebnis
    // neu zusammen, ohne neue Anfrage.
    function addTuneRow(ui, spec, result, img, historyId) {
        var row = el('div', 'job-tune');

        row.appendChild(el('label', null, 'Kante'));
        var slider = document.createElement('input');
        slider.type = 'range';
        slider.min = '0';
        // Einträge von früher können eine Kante über dem heutigen Maximum haben.
        spec.inpaint.feather = Math.min(spec.inpaint.feather || 0, FEATHER_MAX);
        slider.max = String(FEATHER_MAX);
        slider.value = String(spec.inpaint.feather);
        row.appendChild(slider);
        var out = el('output', null, slider.value);
        row.appendChild(out);

        var busy = false, queued = false;

        function reblend() {
            if (busy) { queued = true; return; }
            busy = true;
            compositeInpaint(result.raw, spec.inpaint).then(function (merged) {
                img.src = merged;
                result.dataUrl = merged;
                if (historyId) updateHistoryRecord(historyId, merged, spec.inpaint);
            }).catch(function (e) {
                console.warn('Neu zusammensetzen fehlgeschlagen:', e);
            }).then(function () {
                busy = false;
                if (queued) { queued = false; reblend(); }
            });
        }

        slider.addEventListener('input', function () {
            out.textContent = slider.value;
            spec.inpaint.feather = parseInt(slider.value, 10) || 0;
            reblend();
        });

        // Für das Fenster „Maske bearbeiten“: liest die Karte, schreibt zurück.
        function cardTarget() {
            return {
                raw: result.raw,
                current: result.dataUrl,
                inpaint: spec.inpaint,
                apply: function (url, overlay, featherValue) {
                    spec.inpaint.overlay = overlay;
                    spec.inpaint.feather = featherValue;
                    result.dataUrl = url;
                    img.src = url;
                    slider.value = String(featherValue);
                    out.textContent = slider.value;
                    if (historyId) updateHistoryRecord(historyId, url, spec.inpaint);
                }
            };
        }
        if (historyId) registerTuneCard(historyId, img, cardTarget);

        var tools = el('div', 'job-tune-btns');
        addAction(tools, 'Maske bearbeiten', function () { openTuneEditor(cardTarget()); });

        ui.card.appendChild(row);
        ui.card.appendChild(tools);
    }

    /* ------------------------------------------------------------------ */
    /* Maske bearbeiten (Fenster)                                          */
    /* ------------------------------------------------------------------ */

    // Die Maske eines fertigen Inpaints direkt auf dem Ergebnis nachmalen.
    // Während gemalt oder radiert wird, ist die Maske sichtbar; beim Loslassen
    // wird sofort neu zusammengesetzt – aus dem gespeicherten Rohergebnis des
    // Modells, ohne neue Anfrage. Die Vorschau rechnet in Bildschirmgrösse,
    // „Fertig“ und „Herunterladen“ in voller Auflösung.
    //
    // Ein Ziel (target) beschreibt, woher die Daten kommen und wohin das
    // Ergebnis geht: { raw, current, inpaint: {base, overlay, w, h, feather},
    // apply(url, overlay, feather) }.

    var tuneModal = $('#tuneModal');
    var tuneStage = $('#tuneStage');
    var tuneView = $('#tuneView');                     // zusammengesetzte Vorschau
    var tuneMaskView = $('#tuneMask');                 // Maske, nur beim Malen sichtbar
    var tuneMask = document.createElement('canvas');   // harte Maske, volle Auflösung
    var tuneBrushSize = $('#tuneBrushSize');
    var tuneFeather = $('#tuneFeather');
    tuneFeather.max = String(FEATHER_MAX);
    var tuneBrushMode = 'brush';
    var tuneSession = null;   // { target, res, base, w, h, version, cache, busy }

    function tuneFeatherValue() { return parseInt(tuneFeather.value, 10) || 0; }

    var tunePainter = createMaskPainter({
        view: tuneMaskView,
        mask: function () { return tuneMask; },
        brush: function () { return parseInt(tuneBrushSize.value, 10); },
        mode: function () { return tuneBrushMode; },
        canPaint: function () { return !!tuneSession && !tuneSession.busy; },
        onStart: function () {
            renderTuneMask();
            tuneStage.classList.add('is-painting');
        },
        onMove: scheduleTuneMask,
        onEnd: function () {
            tuneStage.classList.remove('is-painting');
            tuneChanged();
        }
    });

    var tuneMaskPending = false;
    function scheduleTuneMask() {
        if (tuneMaskPending) return;
        tuneMaskPending = true;
        requestAnimationFrame(function () { tuneMaskPending = false; renderTuneMask(); });
    }

    function renderTuneMask() {
        if (!tuneSession) return;
        var ctx = tuneMaskView.getContext('2d');
        ctx.clearRect(0, 0, tuneMaskView.width, tuneMaskView.height);
        var soft = featheredMask(tuneMask, tuneMaskView.width, tuneMaskView.height, tuneFeatherValue(), 512, 4);
        ctx.drawImage(soft, 0, 0);
        releaseCanvas(soft);
    }

    function renderTuneView() {
        if (!tuneSession) return;
        var t = tuneSession;
        var c = composeInpaint(t.res, t.base, tuneMask, tuneView.width, tuneView.height, tuneFeatherValue(), 512, 4);
        var ctx = tuneView.getContext('2d');
        ctx.clearRect(0, 0, tuneView.width, tuneView.height);
        ctx.drawImage(c, 0, 0);
        releaseCanvas(c);
    }

    function tuneChanged() {
        if (!tuneSession) return;
        tuneSession.version++;
        renderTuneView();
    }

    var tuneViewPending = false;
    tuneFeather.addEventListener('input', function () {
        $('#tuneFeatherOut').textContent = tuneFeather.value;
        if (!tuneSession) return;
        tuneSession.version++;
        if (tuneViewPending) return;
        tuneViewPending = true;
        requestAnimationFrame(function () { tuneViewPending = false; renderTuneView(); });
    });

    tuneBrushSize.addEventListener('input', function () {
        $('#tuneBrushSizeOut').textContent = tuneBrushSize.value;
    });

    function setTuneBrushMode(m) {
        tuneBrushMode = m;
        $('#tuneBrushBtn').classList.toggle('is-active', m === 'brush');
        $('#tuneEraseBtn').classList.toggle('is-active', m === 'erase');
    }

    $('#tuneBrushBtn').addEventListener('click', function () { setTuneBrushMode('brush'); });
    $('#tuneEraseBtn').addEventListener('click', function () { setTuneBrushMode('erase'); });

    $('#tuneUndoBtn').addEventListener('click', function () {
        if (!tuneSession || tuneSession.busy) return;
        if (tunePainter.undo()) tuneChanged();
    });

    $('#tuneClearBtn').addEventListener('click', function () {
        if (!tuneSession || tuneSession.busy) return;
        tunePainter.clear();
        tuneChanged();
    });

    // Das ganze Bild soll auf den Bildschirm passen, Werkzeuge darunter.
    function fitTuneStage() {
        if (!tuneSession) return;
        var t = tuneSession;
        var panel = tuneStage.parentNode;
        var cs = getComputedStyle(panel);
        var avail = panel.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
        var maxH = Math.max(200, window.innerHeight * 0.6);
        var s = Math.min(avail / t.w, maxH / t.h);
        tuneStage.style.width = Math.max(1, Math.floor(t.w * s)) + 'px';
        tuneStage.style.height = Math.max(1, Math.floor(t.h * s)) + 'px';
    }

    var tuneOpening = false;

    function openTuneEditor(target) {
        if (tuneSession || tuneOpening) return Promise.resolve();
        tuneOpening = true;
        return Promise.all([
            needImage(target.raw, 'Das Rohergebnis'),
            needImage(target.inpaint.base, 'Das Basisbild'),
            needImage(target.inpaint.overlay, 'Die Maske')
        ]).then(function (imgs) {
            var w = target.inpaint.w, h = target.inpaint.h;
            tuneSession = { target: target, res: imgs[0], base: imgs[1], w: w, h: h, version: 0, cache: null, busy: false };

            // Die Maske bleibt in ihrer Arbeitsgrösse, das Ergebnis hat volle Grösse.
            var ov = imgs[2];
            tuneMask.width = ov.naturalWidth || ov.width;
            tuneMask.height = ov.naturalHeight || ov.height;
            var mctx = tuneMask.getContext('2d', { willReadFrequently: true });
            mctx.clearRect(0, 0, tuneMask.width, tuneMask.height);
            mctx.drawImage(ov, 0, 0);
            tunePainter.resetUndo();

            var p = Math.min(1, PREVIEW_EDGE / Math.max(w, h));
            tuneView.width = tuneMaskView.width = Math.max(1, Math.round(w * p));
            tuneView.height = tuneMaskView.height = Math.max(1, Math.round(h * p));

            tuneFeather.value = String(Math.min(target.inpaint.feather || 0, FEATHER_MAX));
            $('#tuneFeatherOut').textContent = tuneFeather.value;
            tuneBrushSize.value = brushSize.value;
            $('#tuneBrushSizeOut').textContent = tuneBrushSize.value;
            setTuneBrushMode('brush');

            tuneModal.hidden = false;
            tuneModal.scrollTop = 0;
            document.body.classList.add('is-modal');
            fitTuneStage();
            window.addEventListener('resize', fitTuneStage);
            renderTuneView();
            renderTuneMask();
        }).catch(function (e) {
            closeTuneEditor();
            alert('Maske konnte nicht geladen werden: ' + e.message);
        }).then(function () { tuneOpening = false; });
    }

    function closeTuneEditor() {
        tuneSession = null;
        tuneModal.hidden = true;
        tuneModal.classList.remove('is-busy');
        $('#tuneDone').disabled = false;
        $('#tuneDownload').disabled = false;
        tuneStage.classList.remove('is-painting');
        document.body.classList.remove('is-modal');
        window.removeEventListener('resize', fitTuneStage);
        tunePainter.resetUndo();
        releaseCanvas(tuneMask);
        releaseCanvas(tuneView);
        releaseCanvas(tuneMaskView);
    }

    function setTuneBusy(on) {
        if (!tuneSession) return;
        tuneSession.busy = on;
        tuneModal.classList.toggle('is-busy', on);
        $('#tuneDone').disabled = on;
        $('#tuneDownload').disabled = on;
    }

    // Das Ergebnis in voller Auflösung – für „Fertig“ und „Herunterladen“,
    // einmal gerechnet, solange sich nichts ändert.
    function tuneResult() {
        var t = tuneSession;
        if (t.cache && t.cache.version === t.version) return t.cache.url;
        var url = canvasToPng(composeInpaint(t.res, t.base, tuneMask, t.w, t.h, tuneFeatherValue()));
        t.cache = { version: t.version, url: url };
        return url;
    }

    // Erst den Beschäftigt-Zustand zeichnen lassen, dann rechnen.
    function afterPaint(fn) {
        return new Promise(function (resolve) {
            requestAnimationFrame(function () { setTimeout(resolve, 0); });
        }).then(fn);
    }

    function finishTuneEditor() {
        if (!tuneSession || tuneSession.busy) return;
        if (tuneSession.version === 0) { closeTuneEditor(); return; }
        setTuneBusy(true);
        afterPaint(function () {
            var url = tuneResult();
            tuneSession.target.apply(url, tuneMask.toDataURL('image/png'), tuneFeatherValue());
        }).then(closeTuneEditor, function (e) {
            setTuneBusy(false);
            alert('Die Änderung konnte nicht übernommen werden: ' + e.message);
        });
    }

    function downloadTuneResult() {
        if (!tuneSession || tuneSession.busy) return;
        var name = 'fhnw-imageeditor-' + Date.now() + '.png';
        if (tuneSession.version === 0) { download(tuneSession.target.current, name); return; }
        setTuneBusy(true);
        afterPaint(tuneResult).then(function (url) {
            download(url, name);
        }, function (e) {
            alert('Bild konnte nicht erstellt werden: ' + e.message);
        }).then(function () { setTuneBusy(false); });
    }

    $('#tuneDone').addEventListener('click', finishTuneEditor);
    $('#tuneDownload').addEventListener('click', downloadTuneResult);

    // Ergebniskarten, die noch auf der Seite stehen – damit „Maske bearbeiten“
    // aus dem Verlauf dieselbe Karte mitzieht statt sie zu überholen.
    var tuneCards = {};

    function registerTuneCard(id, img, makeTarget) {
        Object.keys(tuneCards).forEach(function (k) {
            if (!tuneCards[k].img.isConnected) delete tuneCards[k];
        });
        tuneCards[id] = { img: img, make: makeTarget };
    }

    function liveTuneTarget(id) {
        var entry = tuneCards[id];
        if (!entry) return null;
        if (!entry.img.isConnected) { delete tuneCards[id]; return null; }
        return entry.make();
    }

    function historyTuneTarget(id, dataUrl, data) {
        var inpaint = {
            base: data.base,
            overlay: data.overlay,
            w: data.w,
            h: data.h,
            feather: Math.min(data.feather || 0, FEATHER_MAX)
        };
        return {
            raw: data.raw,
            current: dataUrl,
            inpaint: inpaint,
            apply: function (url, overlay, featherValue) {
                inpaint.overlay = overlay;
                inpaint.feather = featherValue;
                updateHistoryRecord(id, url, inpaint);
            }
        };
    }

    // Zustand der Oberfläche einfrieren, damit parallele Jobs sich nicht stören.
    function snapshot(promptText) {
        if (mode === 'tools') return toolSnapshot(promptText);
        var spec = {
            mode: mode,
            prompt: promptText,
            ratio: currentRatio,
            tier: currentTier,
            model: currentModel,
            quality: isNano() ? null : (QUALITY_STEPS[currentQuality] || QUALITY_STEPS[0]),
            transparent: canTransparent(currentModel) && mode === 'edit' && $('#bgTransparent').checked
        };

        if (mode === 'inpaint') {
            if (!baseUrl) throw new Error('Bitte zuerst ein Basisbild wählen.');
            if (maskIsEmpty()) throw new Error('Bitte den zu ändernden Bereich markieren.');
            spec.images = [baseUrl, buildMarkedImage()].concat(refs.map(function (r) { return r.dataUrl; }));
            spec.apiPrompt = inpaintPrompt(promptText, refs.length);
            spec.imageSize = 'auto';
            spec.formatLabel = resultW + ' × ' + resultH + ' px';
            if (isNano()) spec.endpoint = nanoEndpoint(currentModel, false);
            spec.composite = true;
            spec.inpaint = {
                // Zusammengesetzt wird über die verlustfreie Quelle, nicht über
                // das für die API komprimierte Basisbild.
                base: baseSrc,
                overlay: maskCanvas.toDataURL('image/png'),
                w: resultW,
                h: resultH,
                feather: feather()
            };
        } else if (!refs.length) {
            // Kein Eingabebild – dann ist es eine reine Text-zu-Bild-Generierung.
            spec.mode = 'text';
            spec.images = [];
            if (isNano()) {
                spec.endpoint = nanoEndpoint(currentModel, true);
                spec.formatLabel = ratioEntry(currentRatio).label || currentRatio;
                spec.formatLabel += ' · ' + currentTier;
            } else {
                spec.endpoint = TEXT_QUEUE_URL;
                var td = dimsFor(currentRatio, currentTier, true);
                spec.imageSize = td;
                spec.formatLabel = textRatio() + ' · ' + td.width + ' × ' + td.height;
            }
        } else {
            spec.images = refs.map(function (r) { return r.dataUrl; });
            if (isNano()) {
                spec.endpoint = nanoEndpoint(currentModel, false);
                spec.formatLabel = (ratioEntry(currentRatio).label || currentRatio) + ' · ' + currentTier;
            } else {
                var d = dimsFor(currentRatio, currentTier);
                spec.imageSize = d || 'auto';
                spec.formatLabel = d ? (currentRatio + ' · ' + d.width + ' × ' + d.height) : 'AUTO';
            }
        }

        var bytes = spec.images.reduce(function (sum, u) { return sum + approxBytes(u); }, 0);
        if (bytes > MAX_PAYLOAD_MB * 1024 * 1024) {
            throw new Error('Die gewählten Bilder sind zusammen zu gross (' +
                (bytes / 1048576).toFixed(1) + ' MB). Bitte weniger oder kleinere Bilder verwenden.');
        }
        return spec;
    }

    // Derselbe Auftrag mit Nano Banana – für „Mit Nano Banana 2.1 versuchen“,
    // wenn die Inhaltsprüfung bei GPT Image abgelehnt hat. Prompt, Bilder,
    // Maske und Grösse bleiben; nur was Nano Banana anders kennt, wird übersetzt.
    function asNano(spec) {
        var n = {};
        Object.keys(spec).forEach(function (k) { n[k] = spec[k]; });
        n.model = 'nano';
        n.quality = null;
        n.transparent = false;
        delete n.imageSize;
        if (spec.mode === 'inpaint') {
            n.endpoint = NANO_QUEUE_URL;
            n.inpaint = {};
            Object.keys(spec.inpaint).forEach(function (k) { n.inpaint[k] = spec.inpaint[k]; });
            return n;
        }
        // GPT macht aus AUTO ohne Eingabebild 3:2 – dasselbe Format behalten.
        var ratio = spec.mode === 'text' && spec.ratio === 'auto' ? TEXT_FALLBACK_RATIO : spec.ratio;
        n.ratio = nearestRatio(ratio, 'nano');
        n.endpoint = spec.mode === 'text' ? NANO_TEXT_QUEUE_URL : NANO_QUEUE_URL;
        n.formatLabel = (ratioEntry(n.ratio).label || n.ratio) + ' · ' + n.tier;
        return n;
    }

    // Wie lange fal die Anfrage hat warten lassen und wie lange das Modell
    // gebraucht hat. Ohne IN_PROGRESS-Meldung (zu kurz für das Polling) zählt
    // alles bis COMPLETED als Wartezeit plus Generierung zusammen.
    function timingParts(t) {
        var send = (t.accepted - t.submitted) / 1000;
        if (!t.running) return { send: send, queue: null, run: (t.done - t.accepted) / 1000 };
        return { send: send, queue: (t.running - t.accepted) / 1000, run: (t.done - t.running) / 1000 };
    }

    function timingText(t) {
        var p = timingParts(t);
        if (p.queue === null || p.queue < LONG_QUEUE_SECS) {
            return 'Fertig · ' + fmtDuration((t.done - t.submitted) / 1000);
        }
        return 'Fertig · ' + fmtDuration(p.queue) + ' gewartet, ' + fmtDuration(p.run) + ' generiert';
    }

    function timingLog(t) {
        var p = timingParts(t);
        return 'Senden ' + p.send.toFixed(1) + ' s, ' +
            (p.queue === null ? 'Warteschlange + Generierung ' + p.run.toFixed(1) + ' s'
                : 'Warteschlange ' + p.queue.toFixed(1) + ' s, Generierung ' + p.run.toFixed(1) + ' s');
    }

    // Absenden, Status abfragen, Ergebnis holen – für Generierungen und Tools.
    // Zeigt den Stand in der Job-Karte und merkt sich den Handle in
    // state.handle (fürs Abbrechen). Liefert die Antwort von fal.
    function falJob(payload, key, endpoint, ui, state, started, label) {
        // Zeitpunkte: angenommen (Antwort auf das Absenden), läuft (erste
        // Statusmeldung ausser IN_QUEUE), fertig (COMPLETED).
        var timing = { submitted: started, accepted: 0, running: 0, done: 0 };

        return submitWithFallback(payload, key, endpoint).then(function (h) {
            state.handle = h;
            if (state.cancelled) { falCancel(h.cancel_url, key); throw new Error('__cancelled__'); }
            timing.accepted = Date.now();
            ui.setStatus('In der Warteschlange …');
            return falPoll(h.status_url, key, function (s) {
                var now = Date.now();
                var secs = Math.round((now - started) / 1000);
                if (s.status === 'IN_QUEUE') {
                    var waited = (now - timing.accepted) / 1000;
                    if (s.queue_position === 0 && waited >= LONG_QUEUE_SECS) {
                        ui.setStatus('Wartet bei fal auf einen freien Platz · ' + fmtDuration(waited));
                        ui.setHint('fal hat die Anfrage angenommen, aber noch nicht gestartet. Vor ihr ' +
                            'steht nichts mehr: Sie wartet auf einen freien Platz im fal-Konto ' +
                            '(Limit gleichzeitiger Anfragen) oder auf freie Kapazität beim Modell.');
                    } else {
                        var pos = (typeof s.queue_position === 'number') ? ' (Position ' + s.queue_position + ')' : '';
                        ui.setStatus('In der Warteschlange' + pos + ' · ' + secs + ' s');
                    }
                } else {
                    if (!timing.running) { timing.running = now; ui.setHint(null); }
                    ui.setStatus('Wird generiert … ' + secs + ' s');
                }
            }, state);
        }).then(function () {
            timing.done = Date.now();
            ui.setHint(null);
            ui.statusText = timingText(timing);
            console.info('[fal] ' + label + ': ' + timingLog(timing) +
                (state.handle.request_id ? ' · request_id ' + state.handle.request_id : ''));
            ui.setStatus('Ergebnis wird geladen …');
            return falResult(state.handle.response_url, key);
        });
    }

    function runJob(spec, key) {
        if (spec.tool) return runToolJob(spec, key);
        var ui = createJobCard(spec);
        var state = { cancelled: false };
        var started = Date.now();
        var cancelBtn = addAction(ui.actions, 'Abbrechen', function () {
            state.cancelled = true;
            ui.stopBar();
            ui.setHint(null);
            ui.setStatus('Abgebrochen');
            ui.dismissible();
            cancelBtn.remove();
        });

        var payload;
        if (isGoogle(spec.model)) {
            payload = {
                prompt: spec.apiPrompt || spec.prompt,
                // Inpaint: Ausgabe folgt dem Basisbild; ist das Ergebnis grösser
                // als 2K, liefert Nano Banana auch den bearbeiteten Bereich in 4K.
                aspect_ratio: spec.mode === 'inpaint' ? 'auto' : spec.ratio,
                resolution: spec.mode === 'inpaint'
                    ? (Math.max(spec.inpaint.w, spec.inpaint.h) > 2048 ? '4K' : '2K')
                    : spec.tier,
                safety_tolerance: NANO_SAFETY,
                num_images: 1,
                output_format: REQ_FORMAT
            };
            if (spec.model === 'nano3') {
                if (!nano3Safety) delete payload.safety_tolerance;
                // Transparenz braucht PNG – REQ_FORMAT ist 'png'.
                if (spec.transparent) payload.background = 'transparent';
            }
        } else {
            payload = {
                prompt: spec.apiPrompt || spec.prompt,
                image_size: spec.imageSize,
                quality: spec.quality || QUALITY_STEPS[0],
                num_images: 1,
                output_format: REQ_FORMAT
            };
            if (spec.transparent) payload.background = 'transparent';
            if (gptRelaxedScreening) payload.enable_safety_checker = false;
        }
        if (spec.mode !== 'text') payload.image_urls = spec.images;

        falJob(payload, key, spec.endpoint, ui, state, started, modelLabel(spec.model)).then(function (data) {
            var images = (data && data.images) || [];
            if (!images.length || !images[0].url) throw new Error('Die API hat kein Bild zurückgegeben.');
            var remote = images[0].url;
            if (remote.indexOf('data:') === 0) return { dataUrl: remote, remote: null };
            return toDataUrl(remote).then(function (dataUrl) {
                return { dataUrl: dataUrl, remote: remote };
            }).catch(function (e) {
                console.warn('Ergebnis konnte nicht als Datei gelesen werden:', e);
                return { dataUrl: null, remote: remote, loadError: e && e.message };
            });
        }).then(function (out) {
            if (state.cancelled) return;
            cancelBtn.remove();
            out.raw = out.dataUrl;
            if (spec.mode !== 'inpaint') return out;
            // Ohne die Pixel des Ergebnisses lässt sich nichts zusammensetzen –
            // dann lieber abbrechen als das Bild ausserhalb der Maske verändern.
            if (!out.dataUrl) throw new Error('Das Ergebnis liess sich nicht laden und konnte deshalb nicht ' +
                'mit dem Basisbild zusammengesetzt werden' +
                (out.loadError ? ' (' + out.loadError + ')' : '') + '.');
            ui.setStatus('Wird zusammengesetzt …');
            return compositeInpaint(out.dataUrl, spec.inpaint).then(function (merged) {
                out.dataUrl = merged;
                return out;
            });
        }).then(function (out) {
            if (!out || state.cancelled) return;
            var record = {
                id: uid(),
                ts: Date.now(),
                mode: spec.mode,
                prompt: spec.prompt,
                format: spec.formatLabel,
                quality: isGoogle(spec.model) ? spec.model : spec.quality,
                dataUrl: out.dataUrl || out.remote
            };
            showResult(ui, spec, out, record.id);
            // Für nachträgliches Anpassen alles mitspeichern, was dafür nötig ist.
            if (spec.mode === 'inpaint' && out.raw) {
                return boundedBase(spec.inpaint.base).then(function (base) {
                    record.tune = {
                        base: base,
                        overlay: spec.inpaint.overlay,
                        raw: out.raw,
                        w: spec.inpaint.w,
                        h: spec.inpaint.h,
                        feather: spec.inpaint.feather
                    };
                    return addHistory(record);
                });
            }
            return addHistory(record);
        }).catch(function (err) {
            if (state.cancelled || err.message === '__cancelled__') {
                if (state.handle) falCancel(state.handle.cancel_url, key);
                return;
            }
            console.error(err);
            ui.fail(err.message || String(err));
            if (cancelBtn.parentNode) cancelBtn.remove();
            var offerNano = spec.model !== 'nano' && err.contentPolicy;
            if (offerNano) {
                addAction(ui.actions, 'Mit ' + NANO_LABEL + ' versuchen', function () {
                    ui.card.remove();
                    runJob(asNano(spec), getKey());
                }, true);
            }
            addAction(ui.actions, 'Erneut versuchen', function () {
                ui.card.remove();
                runJob(spec, getKey());
            }, !offerNano);
        });
    }

    function generate() {
        var key = requireKey();
        if (!key) return;

        var promptText = $('#prompt').value.trim();
        // Tools brauchen nicht immer einen Prompt (Hochskalieren nie).
        if (!promptText && mode !== 'tools') {
            $('#prompt').focus();
            return;
        }

        var spec;
        try { spec = snapshot(promptText); }
        catch (err) { alert(err.message); return; }

        runJob(spec, key);
        jobsEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }

    $('#genBtn').addEventListener('click', generate);

    document.addEventListener('keydown', function (e) {
        if (tuneSession) {
            if (e.key === 'Escape') { e.preventDefault(); finishTuneEditor(); }
            return;
        }
        if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') { e.preventDefault(); generate(); }
        if (e.key === 'Escape') closeLightbox();
    });

    /* ------------------------------------------------------------------ */
    /* Verlauf (IndexedDB)                                                 */
    /* ------------------------------------------------------------------ */

    // Die Liste liest nur leichte Einträge (Metadaten + Vorschaubild). Das
    // Ergebnisbild und die Daten fürs Nachjustieren liegen in eigenen Stores
    // und werden erst geholt, wenn sie gebraucht werden – immer nur für einen
    // Eintrag. Früher lag alles in einem Datensatz, und jedes Neuzeichnen der
    // Liste hat den gesamten Verlauf samt aller Bilder in den Speicher geladen:
    // nach jedem fertigen Job zweimal hintereinander, schnell mehrere hundert MB.

    var DB_NAME = 'fhnw-imageeditor';
    var DB_VERSION = 2;
    var LEGACY = 'history';   // Version 1: alles in einem Datensatz
    var ENTRIES = 'entries';  // leicht: Metadaten + Vorschaubild
    var IMAGES = 'images';    // schwer: das Ergebnisbild
    var TUNES = 'tunes';      // schwer: Basisbild, Maske, Rohergebnis
    var HISTORY_MAX = 60;
    var TUNE_KEEP = 12;       // so viele Einträge behalten die Daten fürs Nachjustieren
    var THUMB_MAX = 200 * 1024; // ein echtes Vorschaubild hat 20–40 KB
    var dbPromise = null;

    function openDb() {
        if (dbPromise) return dbPromise;
        dbPromise = new Promise(function (resolve, reject) {
            if (!window.indexedDB) { reject(new Error('IndexedDB nicht verfügbar')); return; }
            var req = indexedDB.open(DB_NAME, DB_VERSION);
            req.onupgradeneeded = function () {
                var db = req.result;
                [ENTRIES, IMAGES, TUNES].forEach(function (name) {
                    if (!db.objectStoreNames.contains(name)) db.createObjectStore(name, { keyPath: 'id' });
                });
            };
            req.onsuccess = function () {
                var db = req.result;
                // Eine spätere Version in einem anderen Tab nicht blockieren.
                db.onversionchange = function () { db.close(); dbPromise = null; };
                resolve(db);
            };
            req.onerror = function () { reject(req.error); };
        }).catch(function (e) { dbPromise = null; throw e; });
        return dbPromise;
    }

    // Eine Transaktion über die genannten Stores; `fn` stellt Anfragen und legt
    // ein Ergebnis in out.value ab. Aufgelöst wird erst, wenn alles geschrieben ist.
    function run(names, mode, fn) {
        return openDb().then(function (db) {
            return new Promise(function (resolve, reject) {
                var t = db.transaction(names, mode);
                var out = { value: undefined };
                fn(function (name) { return t.objectStore(name); }, out);
                t.oncomplete = function () { resolve(out.value); };
                t.onerror = function () { reject(t.error); };
                t.onabort = function () { reject(t.error); };
            });
        });
    }

    function entryOf(rec, thumb, dims) {
        return {
            id: rec.id,
            ts: rec.ts,
            mode: rec.mode,
            prompt: rec.prompt,
            format: rec.format,
            quality: rec.quality,
            w: (dims && dims.w) || rec.w || null,
            h: (dims && dims.h) || rec.h || null,
            // Ältere Fassungen haben bei einem Fehler das volle Bild als
            // Vorschau abgelegt – das gehört nicht in den leichten Store.
            thumb: thumb && thumb.length <= THUMB_MAX ? thumb : null,
            hasTune: !!rec.tune,
            svg: !!rec.svg
        };
    }

    function addHistory(rec) {
        var dims = {};
        return thumbnail(rec.thumbSrc || rec.dataUrl, 320, dims).then(function (thumb) {
            return run([ENTRIES, IMAGES, TUNES], 'readwrite', function (store) {
                store(ENTRIES).put(entryOf(rec, thumb, dims));
                store(IMAGES).put({ id: rec.id, dataUrl: rec.dataUrl });
                if (rec.tune) store(TUNES).put({ id: rec.id, tune: rec.tune });
            });
        }).then(prune).then(renderHistory).catch(function (e) {
            console.warn('Verlauf konnte nicht gespeichert werden:', e);
        });
    }

    function allHistory() {
        return run([ENTRIES], 'readonly', function (store, out) {
            var r = store(ENTRIES).getAll();
            r.onsuccess = function () {
                out.value = (r.result || []).sort(function (a, b) { return b.ts - a.ts; });
            };
        }).catch(function () { return []; });
    }

    function loadImageData(id) {
        return run([IMAGES], 'readonly', function (store, out) {
            var r = store(IMAGES).get(id);
            r.onsuccess = function () { out.value = r.result ? r.result.dataUrl : null; };
        });
    }

    function loadTune(id) {
        return run([TUNES], 'readonly', function (store, out) {
            var r = store(TUNES).get(id);
            r.onsuccess = function () { out.value = r.result ? r.result.tune : null; };
        });
    }

    // Ein aktualisiertes Ergebnis (z. B. nach dem Neu-Zusammensetzen) zurückschreiben.
    function updateHistoryRecord(id, dataUrl, inpaint) {
        return thumbnail(dataUrl, 320).then(function (thumb) {
            return run([ENTRIES, IMAGES, TUNES], 'readwrite', function (store) {
                var e = store(ENTRIES).get(id);
                e.onsuccess = function () {
                    if (!e.result) return;
                    if (thumb && thumb.length <= THUMB_MAX) e.result.thumb = thumb;
                    store(ENTRIES).put(e.result);
                    store(IMAGES).put({ id: id, dataUrl: dataUrl });
                    if (!inpaint) return;
                    var t = store(TUNES).get(id);
                    t.onsuccess = function () {
                        if (!t.result) return;
                        t.result.tune.overlay = inpaint.overlay;
                        t.result.tune.feather = inpaint.feather;
                        store(TUNES).put(t.result);
                    };
                };
            });
        }).then(renderHistory).catch(function (e) { console.warn('Verlauf-Update fehlgeschlagen:', e); });
    }

    function deleteEntries(ids) {
        return run([ENTRIES, IMAGES, TUNES], 'readwrite', function (store) {
            ids.forEach(function (id) {
                store(ENTRIES).delete(id);
                store(IMAGES).delete(id);
                store(TUNES).delete(id);
            });
        });
    }

    function prune() {
        return allHistory().then(function (items) {
            var drop = items.slice(HISTORY_MAX);
            // Die Daten fürs Nachjustieren sind gross – nur die neuesten behalten.
            var strip = items.slice(0, HISTORY_MAX).filter(function (i, idx) {
                return i.hasTune && idx >= TUNE_KEEP;
            });
            if (!drop.length && !strip.length) return;
            return run([ENTRIES, IMAGES, TUNES], 'readwrite', function (store) {
                drop.forEach(function (i) {
                    store(ENTRIES).delete(i.id);
                    store(IMAGES).delete(i.id);
                    store(TUNES).delete(i.id);
                });
                strip.forEach(function (i) {
                    store(TUNES).delete(i.id);
                    i.hasTune = false;
                    store(ENTRIES).put(i);
                });
            });
        });
    }

    // Einträge aus Version 1 in die neue Aufteilung übernehmen – einer pro
    // Transaktion, damit nie mehr als ein Eintrag im Speicher liegt und ein
    // Abbruch beim nächsten Laden dort weitermacht, wo er aufgehört hat.
    function migrateLegacy() {
        return openDb().then(function (db) {
            if (!db.objectStoreNames.contains(LEGACY)) return false;
            return run([LEGACY], 'readonly', function (store, out) {
                var r = store(LEGACY).getAllKeys();
                r.onsuccess = function () { out.value = r.result || []; };
            }).then(function (keys) {
                if (!keys.length) return false;
                return keys.reduce(function (chain, key) {
                    return chain.then(function () { return migrateOne(key); });
                }, Promise.resolve()).then(function () { return true; });
            });
        });
    }

    function migrateOne(key) {
        return run([LEGACY, ENTRIES, IMAGES, TUNES], 'readwrite', function (store) {
            var r = store(LEGACY).get(key);
            r.onsuccess = function () {
                var rec = r.result;
                if (rec) {
                    store(ENTRIES).put(entryOf(rec, rec.thumb));
                    if (rec.dataUrl) store(IMAGES).put({ id: rec.id, dataUrl: rec.dataUrl });
                    if (rec.tune) store(TUNES).put({ id: rec.id, tune: rec.tune });
                }
                store(LEGACY).delete(key);
            };
        });
    }

    function copyText(text) {
        if (navigator.clipboard && navigator.clipboard.writeText) {
            return navigator.clipboard.writeText(text).catch(legacyCopy);
        }
        return legacyCopy();

        // Ohne Clipboard-API (oder wenn sie verweigert wird) über ein
        // kurzlebiges Textfeld kopieren.
        function legacyCopy() {
            var ta = document.createElement('textarea');
            ta.value = text;
            ta.setAttribute('readonly', '');
            ta.style.position = 'fixed';
            ta.style.top = '0';
            ta.style.opacity = '0';
            document.body.appendChild(ta);
            ta.select();
            ta.setSelectionRange(0, ta.value.length);
            var done = false;
            try { done = document.execCommand('copy'); } catch (e) { done = false; }
            document.body.removeChild(ta);
            return done ? Promise.resolve() : Promise.reject(new Error('Kopieren nicht möglich.'));
        }
    }

    // Prompt im Verlauf: antippen kopiert ihn.
    function promptLine(text) {
        var line = el('div', 'hist-prompt', text || '—');
        if (!text) return line;
        line.classList.add('is-copyable');
        line.title = 'Prompt kopieren';
        line.setAttribute('role', 'button');
        line.setAttribute('tabindex', '0');

        var timer = null;
        function copy() {
            copyText(text).then(function () {
                clearTimeout(timer);
                line.classList.add('is-copied');
                line.textContent = 'kopiert';
                timer = setTimeout(function () {
                    line.classList.remove('is-copied');
                    line.textContent = text;
                }, 1200);
            }).catch(function (err) { console.warn(err); });
        }

        line.addEventListener('click', copy);
        line.addEventListener('keydown', function (e) {
            if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); copy(); }
        });
        return line;
    }

    // Holt das volle Bild eines Eintrags erst beim Antippen.
    function withImage(item, fn) {
        loadImageData(item.id).then(function (url) {
            if (!url) { alert('Das Bild ist nicht mehr im Verlauf.'); return; }
            fn(url);
        }).catch(function (e) { alert('Bild konnte nicht geladen werden: ' + e.message); });
    }

    function renderHistory() {
        return allHistory().then(function (items) {
            var grid = $('#historyGrid');
            var missing = [];
            grid.innerHTML = '';
            $('#historyCount').textContent = items.length ? items.length + ' Bilder' : 'leer';

            items.forEach(function (item) {
                var box = el('div', 'hist-item');
                var img = el('img');
                img.alt = item.prompt || '';
                img.loading = 'lazy';
                img.setAttribute('data-id', item.id);
                if (item.thumb) img.src = item.thumb;
                // Ältere Einträge kennen ihre Grösse noch nicht – einmal nachmessen.
                if (!item.thumb || (!item.w && !item.noSize)) missing.push({ item: item });
                img.addEventListener('click', function () { withImage(item, openLightbox); });
                box.appendChild(img);

                var meta = el('div', 'hist-meta');
                meta.appendChild(promptLine(item.prompt));
                var line = formatTime(item.ts) + ' · ' + modeLabel(item.mode);
                // Ältere Einträge kennen die Stufe noch nicht.
                if (qualityLabel(item.quality)) line += ' · ' + qualityLabel(item.quality);
                meta.appendChild(el('div', null, line));
                if (item.w && item.h) meta.appendChild(histSize(item));

                var acts = el('div', 'hist-actions');
                // SVG-Einträge: als Rasterbild weiterverwenden geht aus der
                // Job-Karte (über fals Vorschau), nicht aus dem Verlauf.
                if (!item.svg) {
                    var reuse = el('button', null, 'Als Quelle');
                    reuse.type = 'button';
                    reuse.addEventListener('click', function () { withImage(item, useAsSource); });
                    acts.appendChild(reuse);
                }

                if (item.hasTune) {
                    var edit = el('button', null, 'Maske bearbeiten');
                    edit.type = 'button';
                    edit.addEventListener('click', function () {
                        var live = liveTuneTarget(item.id);
                        if (live) { openTuneEditor(live); return; }
                        Promise.all([loadImageData(item.id), loadTune(item.id)]).then(function (got) {
                            if (!got[0] || !got[1]) { alert('Die Daten fürs Nachjustieren sind nicht mehr vorhanden.'); return; }
                            return openTuneEditor(historyTuneTarget(item.id, got[0], got[1]));
                        }).catch(function (e) { alert('Konnte nicht geladen werden: ' + e.message); });
                    });
                    acts.appendChild(edit);
                }

                if (!item.svg) {
                    var inp = el('button', null, 'Inpaint');
                    inp.type = 'button';
                    inp.addEventListener('click', function () { withImage(item, openInInpaint); });
                    acts.appendChild(inp);
                }

                var del = el('button', null, 'Löschen');
                del.type = 'button';
                del.addEventListener('click', function () {
                    deleteEntries([item.id])
                        .then(renderHistory)
                        .catch(function (e) { console.warn(e); });
                });
                acts.appendChild(del);

                meta.appendChild(acts);
                box.appendChild(meta);
                grid.appendChild(box);
            });
            healThumbs(missing);
        });
    }

    function histSize(item) {
        return el('div', 'hist-size', sizeText(item.w, item.h));
    }

    // Fehlende Vorschaubilder und Grössen nachtragen – nacheinander, damit nie
    // mehr als ein volles Bild gleichzeitig im Speicher liegt.
    var healing = {};

    function healThumbs(list) {
        list = list.filter(function (entry) { return !healing[entry.item.id]; });
        list.forEach(function (entry) { healing[entry.item.id] = true; });
        list.reduce(function (chain, entry) {
            return chain.then(function () {
                var item = entry.item, dims = {};
                return loadImageData(item.id).then(function (url) {
                    if (!url) return null;
                    if (!item.thumb) return thumbnail(url, 320, dims);
                    return loadImage(url).then(function (img) {
                        dims.w = img.naturalWidth; dims.h = img.naturalHeight;
                        return null;
                    });
                }).then(function (thumb) {
                    if (thumb && thumb.length > THUMB_MAX) thumb = null;
                    if (thumb) item.thumb = thumb;
                    if (dims.w) { item.w = dims.w; item.h = dims.h; }
                    else item.noSize = true;   // nicht bei jedem Öffnen erneut versuchen
                    // Die Liste kann inzwischen neu gezeichnet worden sein.
                    $$('#historyGrid img').forEach(function (im) {
                        if (im.getAttribute('data-id') !== item.id) return;
                        if (thumb) im.src = thumb;
                        var meta = im.parentNode.querySelector('.hist-meta');
                        if (dims.w && meta && !meta.querySelector('.hist-size')) {
                            meta.insertBefore(histSize(item), meta.querySelector('.hist-actions'));
                        }
                    });
                    return run([ENTRIES], 'readwrite', function (store) { store(ENTRIES).put(item); });
                }).catch(function (e) {
                    console.warn('Vorschaubild fehlt:', e);
                }).then(function () { delete healing[entry.item.id]; });
            });
        }, Promise.resolve());
    }

    $('#historyClear').addEventListener('click', function () {
        if (!confirm('Gesamten Verlauf löschen?')) return;
        openDb().then(function (db) {
            var names = [ENTRIES, IMAGES, TUNES];
            if (db.objectStoreNames.contains(LEGACY)) names.push(LEGACY);
            return run(names, 'readwrite', function (store) {
                names.forEach(function (n) { store(n).clear(); });
            });
        }).then(renderHistory).catch(function (e) { console.warn(e); });
    });

    /* ------------------------------------------------------------------ */
    /* Lightbox                                                            */
    /* ------------------------------------------------------------------ */

    var lightbox = $('#lightbox');
    var lightboxImg = $('#lightboxImg');

    var lightboxSrc = null, lightboxUrl = null;

    function openLightbox(src) {
        lightboxSrc = src;
        // Grosse Bilder über eine Blob-URL zeigen statt über eine riesige
        // Data-URL – so hat Gedrückthalten auf dem Handy eine echte Datei.
        var blob = src.length > 2000000 ? dataUrlToBlob(src) : null;
        lightboxUrl = blob ? URL.createObjectURL(blob) : null;
        lightboxImg.src = lightboxUrl || src;
        lightbox.hidden = false;
    }
    function closeLightbox() {
        lightbox.hidden = true;
        lightboxImg.removeAttribute('src');
        if (lightboxUrl) URL.revokeObjectURL(lightboxUrl);
        lightboxSrc = lightboxUrl = null;
    }
    lightbox.addEventListener('click', closeLightbox);
    $('#lightboxSave').addEventListener('click', function (e) {
        e.stopPropagation();
        if (lightboxSrc) download(lightboxSrc, 'fhnw-imageeditor-' + Date.now() + '.png');
    });

    /* ------------------------------------------------------------------ */
    /* Start                                                               */
    /* ------------------------------------------------------------------ */

    setMode('edit');
    fillRatios();
    updateFormatUI();
    renderPreviews();
    renderHistory()
        .then(migrateLegacy)
        .then(function (moved) { if (moved) return prune().then(renderHistory); })
        .catch(function (e) { console.warn('Verlauf konnte nicht übernommen werden:', e); });

})();
