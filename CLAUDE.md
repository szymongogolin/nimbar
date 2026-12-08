# nimbar – notatki dla Claude

Dok zastępujący pasek zadań Windows 11: Electron (UI + proces główny) i pomocnik w C# (.NET 10, WinAPI/WinRT).
Ogólny opis i obsługę zawiera README.md, a listę funkcji FEATURES.md. Tutaj są rzeczy, których nie widać od razu z kodu.

## Współpraca z użytkownikiem
- **Odpowiadaj po polsku, w stylu przyjaznym ADHD:** krótko, nagłówki/pogrubienia, listy, na końcu „co teraz zrobić”.
- Napisy w UI są po polsku.
- Po zmianie: zbuduj, zamknij nimbar (`scripts/close-nimbar.ps1`), zainstaluj i uruchom go przez Explorer (patrz „MSIX” niżej).
- Testy na ekranie ograniczaj do minimum. Nie zmieniaj tapety ani ustawień Windows do testów. Nie włączaj autostartu bez prośby.
- Nie zostawiaj otwartego `--remote-debugging-port`.
- Nie czytaj ani nie wypisuj zawartości `~/.claude/.credentials.json` i `~/.codex/*` (tokeny). Kod może je czytać, Ty nie.
- Komendy helpera, które coś zmieniają w systemie (kosz, tapeta, radia, motyw…), uruchamiaj tylko za zgodą.

## Architektura
- `main.js`: okna doku i IPC.
  - **Jedno okno na monitor** (`docks`: id ekranu → okno; `syncDocks` przy podłączaniu i odłączaniu monitorów). Każde okno to osobny renderer (+35–40 MB RAM na każdy dodatkowy monitor).
    - Okno na głównym monitorze dostaje `?primary=1` (`IS_PRIMARY` w `core.js`) i tylko ono uruchamia `runInsights`.
    - `store:set` rozsyła zmianę do pozostałych okien (zdarzenie `store`, `takeStore` w `core.js`). Bez tego nieaktualna kopia `S` w drugim oknie nadpisałaby zmianę.
    - IPC `dock` i `pick` działają na oknie nadawcy (`BrowserWindow.fromWebContents`).
    - Pełny ekran chowa dok tylko na swoim monitorze (helper podaje `fsRect`).
    - Helper ukrywa wszystkie paski (`Shell_TrayWnd` i `Shell_SecondaryTrayWnd`) i trzyma AppBar osobno dla każdego okna.
    - PC autora ma teraz dwa monitory o różnej skali (Odyssey G60SF główny, EK251Q P6). Na obu na żywo sprawdzono tylko przepuszczanie kliknięć i magnify (12.2026).
  - Okno jest przezroczyste, zawsze na wierzchu i **przepuszcza kliknięcia** (pomysł z Lucent, bez `forward`):
    - renderer (`sendHit`/`wireHit` w `core.js`) wysyła do main prostokąty, w których da się klikać: `#dock`, widoczny `#panel` i `#menu`, toasty, plus flagę `capture` (od `pointerdown`/`dragstart` do `pointerup`/`pointercancel`/`dragend`/blur);
    - main (`pollCursor`) co 15 ms (kursor w ruchu do 160 px od klikalnych prostokątów, `hit.near`), 31 ms (gdzie indziej nad oknem albo kursor stoi) albo 100 ms (poza oknem) sprawdza `screen.getCursorScreenPoint()` i przełącza `setIgnoreMouseEvents(bool)`; gdy wszystkie doki schowane przez pełny ekran, pętla stoi. `w.interactive` czyta `trimNow`;
    - przy wyjściu z prostokątów main wysyła `hover:false`, a renderer odpala na `document` sztuczne `mouseleave` (zwija magnify, zamyka podgląd okien). Bez tego okno przestaje dostawać zdarzenia myszy i stan hover zostaje;
    - **nie wracaj do `forward: true`**: instaluje w main globalny hak `WH_MOUSE_LL`, więc zablokowany main (np. `readSync` transkryptów) przycinał mysz w całym Windows. Teraz zablokowany main tylko spóźnia przełączenie (dok chwilę nie reaguje albo pas nad nim chwilę łapie kliknięcia);
    - powiększone ikony (magnify, skala do 1,95) wystają z `#dock`, dlatego przy klasie `#items.magnify` prostokąt doku rośnie o jego wysokość. Menu, panel i toasty mają margines 12 px, żeby przejście z doku nie trafiało w szczelinę;
    - zmiana układu bez zmiany klasy/stylu/rozmiaru (animacje, `transform`) dociera przez zapasowy interwał 250 ms.
  - Wysokość okna to `dockH + PANEL_SPACE` (600 px), przyklejone do dolnej albo górnej krawędzi. **Menu i karty muszą się zmieścić w tych ~600 px** (dlatego `#menu.winx` jest zagęszczone).
  - Uruchamia helpera i rozmawia z nim przez stdin/stdout (`hcall`, timeout 12 s).
  - `ipcMain.handle('helper')` blokuje z renderera komendy `taskbar` i `appbar`.
  - Kanał IPC `open`:
    - URI (`ms-settings:`, `https:` …) otwiera przez `shell.openExternal`;
    - ścieżki `C:\…` otwiera przez `shell.openPath`;
    - `*.msc` otwiera przez `openPath` z System32 (ShellExecute, żeby zadziałało UAC);
    - resztę uruchamia przez `spawn(cmd, args)`; polecenia z argumentami mają ukryte okno konsoli.
  - Ikony: `app.getFileIcon`. Exe bez własnej ikony (np. Menedżer zadań) dostają ikonę ogólną. Wykrywamy to przez porównanie z ikoną pustego tymczasowego `.exe` i wtedy zwracamy `null`, a renderer bierze ikonę okna z helpera (`appIcon`, WM_GETICON).
  - Oszczędzanie RAM: `app.disableHardwareAcceleration()`, `in-process-gpu`, `enable-features=NetworkServiceInProcess2` (tylko 2 procesy nimbar), `disable-features=…`, `spellcheck:false`.
- `preload.js`: `window.api`. Zdarzenia z main: `tick`, `blur`, `windows`, `saver`.
- `lib/ai-local.js`: limity AI z lokalnych CLI.
  - Claude: endpoint `api.anthropic.com/api/oauth/usage` z tokenem z `.credentials.json` i nagłówkiem User-Agent `claude-cli/…`.
  - Transkrypty `~/.claude/projects` czyta **przyrostowo** (cache rozmiaru per plik), `readSync` do jednego bufora; na string zamienia tylko linie z `"usage"`.
- `lib/secrets.js` (DPAPI) i `lib/screentime.js`.
- `renderer/`: zwykłe skrypty (bez modułów) ładowane po kolei w `index.html`: `mock.js`, `lib/*`, `core.js`, `widgets/*.js`.
- `helper/Program.cs`: protokół JSON-lines, jedno żądanie na linię: `{id, cmd, args}` → `{id, ok, result|error}`.
  - Komendy: ping, taskbar, appbar, appbarRemove, workarea, windows, appIcon, thumbs, activate, closeWindow, procs, temp, net, media, mediaCmd, volume, mic, audio, saver, start, brightness, theme, radios, keys, layout, recycle, emptyRecycle, wallpaper, dnd, trayItems, trayClick, trimProcs.
  - `TrimLoop`: co 3 min GC i `SetProcessWorkingSetSize`.
  - `trimProcs` (tylko z main, zablokowane dla renderera): `EmptyWorkingSet` na procesach Electrona z `app.getAppMetrics()`. Main woła je 15 s po starcie i co 5 min, ale nie, gdy kursor jest na widocznym doku (`w.interactive`). Nie po każdym zamknięciu menu: aktywny użytkownik przycinałby co kilka sekund i strony wracałyby z pliku stronicowania. Pomysł z Lucent. Obniża zestaw roboczy (Menedżer zadań), nie `PrivateMemorySize64`.
  - `media` przyjmuje `have` (klucz okładki, który dok już ma) i wtedy nie odsyła base64 okładki (`kept: true`). Każdy dok wysyła własny `have`. Wcześniej ~190 KB base64 szło przez stdout → main → renderer co ~1,3 s, gdy tylko istniała sesja multimediów (wystarczy otwarta karta z wideo).
  - W `Helper.csproj`: `ConserveMemory=7`, bez ConcurrentGC i TieredPGO.

## ⚠️ Pułapki (każda już raz coś zepsuła)
- **Wspólny globalny zakres renderera:** wszystkie pliki `renderer/**/*.js` dzielą jeden zakres. Zdublowany `const` na najwyższym poziomie (np. `seen` w core.js i apps.js) wywala **cały** plik i dok jest pusty. Przed dodaniem globalnej nazwy zrób grep po `renderer/`.
- **MSIX / wirtualizacja AppData:** nimbar uruchomiony z powłoki Claude zapisuje ustawienia do prywatnej kopii AppData. **Nie uruchamiaj `nimbar.exe` bezpośrednio.** Uruchamiaj go przez `explorer.exe "$env:LOCALAPPDATA\Programs\nimbar\nimbar.exe"`: start przejmuje wtedy Explorer z DCOM (`explorer /factory … -Embedding`), poza piaskownicą, tak jak z menu Start. Sprawdzone: zapis trafia do prawdziwego `store.json`, a kopia w `Packages\Claude_*` nie powstaje.
- **Gdzie jest konfiguracja:** `%APPDATA%\nimbar\store.json` (układ doku, widżety, ustawienia) i `secrets.json` (klucze, DPAPI). Reinstalacja ich nie rusza. Powłoka Claude widzi AppData przez wirtualizację MSIX: kopia w `%LOCALAPPDATA%\Packages\Claude_*\LocalCache\Roaming\nimbar` **przesłania** prawdziwy plik. Żeby zobaczyć aktualną konfigurację użytkownika, odsuń tę kopię na bok. Kopia zapasowa konfiguracji leży w `config/` (poza gitem).
- **Zamykanie:** `scripts/close-nimbar.ps1`. Wysyła `WM_CLOSE` do wszystkich okien doku (także tych zgłaszanych jako niewidoczne), a nimbar sam wychodzi po zamknięciu ostatniego i przywraca pasek. Skrypt czeka, aż znikną `nimbar` i `nimbar-helper`. `taskkill` bez `/f` z powłoki Claude jest odrzucany („only forcefully”). `Stop-Process -Force` na nimbar zamroził kiedyś pasek. Twarde zabicie helpera pomija przywracanie paska zadań. Ratunek: `restore-taskbar.ps1`.
- **Menu Win+X:** nie da się go przesunąć nad logo w doku. Jest przypięte do przycisku Start ukrytego paska, a Explorer przez ok. 1,1 s po otwarciu cofa każdą zmianę pozycji, co daje miganie. Dlatego prawy klik na logo Start rysuje **własne menu** z pozycjami Win+X (`apps.js`, hak `menu`).
- **PowerShell przy edycji JS:** `"…${x}…"` w podwójnych cudzysłowach zjada interpolację JS. Do edycji używaj narzędzia Edit. Pliki mają mieszane końce linii (CRLF/LF).
- **`data-change="X"`** wywołuje `act[X]`. Nazwy akcji nie mogą się kłócić (checkbox „desk” odpalał kiedyś Win+D, stąd `deskOpt`).
- **RAM w procesie głównym (zmierzone):**
  - Node `fetch` ładuje undici: +38 MB. Używaj `net.fetch` z Electrona.
  - `readline`/`fs.promises` na ~150 MB transkryptów zostawiały +100/+34 MB. `fs.readSync` zostawia ~0.
- **CPU helpera (zmierzone):**
  - `MMDevice.FriendlyName` z NAudio kosztuje ~190 ms na odczyt (mikser woła co 4 s): nazwy są w cache (`DevName`).
  - `Process.GetProcessById(...).ProcessName` robi migawkę wszystkich procesów: używaj `ExePath`.
- **Helper bez `EnableCompressionInSingleFile`:** skompresowany exe rozpakowuje biblioteki do RAM (39 MB zamiast 14 MB). `TieredCompilation=false` daje −1,5 MB. ReadyToRun, osobne DLL, HeapCompact i rozmiar gen0 nic nie dają.
- **Ikony aplikacji** renderer trzyma w `localStorage['nimbar-icons']` (7 dni). Pierwsze pytanie o ikonę ładuje na stałe kod powłoki do procesu głównego i WinRT do helpera (~4 MB każde).
- **Ukryty dok (pełny ekran)** nie odpytuje widżetów (`fsHidden` w `core.js`) ani nie dostaje `tick`. Po powrocie odświeża tylko widżety, którym minął termin (`it.at`), więc minutnik/pomodoro powiadamia wtedy, a widżety API (10 min) nie pobierają danych przy każdym przełączeniu filmu na pełny ekran.
- **Uchwyt do `EmptyWorkingSet`:** `PROCESS_SET_QUOTA` to `0x0100` (nie `0x0200`, to `SET_INFORMATION`). Ze złą stałą zwraca kod 5. Powłoka Claude nie może przycinać żadnego procesu (nawet siebie), więc test tylko przez działający nimbar.
- **Renderer oddaje pamięć** przez `api.purge()` (`webFrame.clearCache()`): 3 s po zamknięciu panelu lub menu i co 2 min. Bez tego rośnie ~1 MB/min (zegar co sekundę).
- **Czas ekranu** zapisuje `store.json` najwyżej co 30 s (`saveScreen`), nie przy każdym ticku.
- **Sprawdzone i bezużyteczne przełączniki Chromium:** `single-process` (crash), `num-raster-threads`, `enable-low-end-device-mode`, flagi V8 (`lite-mode`, `jitless`, `optimize-for-size`, `max-semi-space-size`, `single-threaded-gc`). Niższe okno daje netto ~3 MB, ale wymaga zmiany rozmiaru przy panelach.
- **Klatki = odświeżanie monitora:** renderer programowy rysuje animacje CSS z częstotliwością ekranu (główny monitor ma 500 Hz, czyli 500 kl./s całego okna). Przejścia `transform`/`margin` przy magnify kosztowały ok. 0,35 rdzenia podczas ruchu kursora. Dlatego magnify dociąga ikony w JS (`magApply`/`magTick` w `apps.js`, ok. 120 kroków/s, TAU 40 ms), bez przejść CSS. Ciągłe animacje zależne od kursora rób tak samo. Animacja startu aplikacji też (`launchTick`, ustawienie `launchAnim`: podskok/iOS/brak): faza liczona od czasu kliknięcia, więc przebudowa paska jej nie restartuje. Przełącznika Chromium, który ogranicza liczbę klatek, nie ma (`disable-gpu-vsync`, `max-gum-fps` nic nie dają).
- **Timery w procesie głównym tykają co 15,6 ms** (zmierzone): `setTimeout(16)` daje 31 ms, `33` daje 47 ms, a każde `n` < 15,6 daje 15,6 ms. Dlatego `pollCursor` używa 15 i 31. W rendererze `setTimeout(8)` daje ok. 8,5 ms.
- **Podgląd okien:** miniatury (`thumbsFor`) są pobierane po 100 ms spoczynku kursora na ikonie, a podgląd otwiera się po 280 ms z gotowymi miniaturami. Jedno pobranie na najechanie, ważne 1,5 s. `PrintWindow` trwa 20–80 ms na okno.
- **Battery API:** `dischargingTime` przez kilka minut po odłączeniu zasilacza ma wartość `Infinity` (Windows jeszcze szacuje). UI pokazuje wtedy „Szacuję czas pracy…”.
- **Token Claude Code** w `.credentials.json` odświeża tylko CLI `claude`. Aplikacja desktopowa Claude go nie odświeża, więc widżet pokazuje „Token wygasł”. Obejście: uruchomić `claude` w terminalu. Trwałe rozwiązanie (nimbar sam odświeża token albo `claude setup-token`) czeka na decyzję użytkownika.

- **Aktualizacje** (`update:check` / `update:install` w `main.js`, sekcja w Ustawieniach):
  - biorą najnowszy release z GitHuba (`szymongogolin/nimbar`); działa tylko przy **publicznym** repo (prywatne daje 404);
  - plik `.exe` z release'u jest sprawdzany sumą `sha256` z API GitHuba;
  - instalator NSIS przy aktualizacji zabija wszystkie procesy z folderu instalacji, także helpera (pasek zostałby ukryty). Dlatego ukryty PowerShell czeka, aż nimbar i helper same się zamkną, i dopiero wtedy uruchamia `/S --updated --force-run`;
  - wydanie: podbij `version` w `package.json`, `npm run dist`, potem `gh release create vX.Y.Z` z plikiem `nimbar-Setup-X.Y.Z.exe` (bez spacji w nazwie).
- **Instalator** (`build/installer.nsh`): strona z checkboxem autostartu. Wybór trafia do `$INSTDIRutostart-choice`, `main.js` przy pierwszym starcie przenosi go do `settings.login`.
- **GC w procesie głównym:** po odczycie transkryptów AI zostaje ~9 MB śmieci V8; `gcSoon()` (wymuszony GC 2 s później, `--expose-gc`) zbija main z ~42 do ~34 MB.

## Widżety
Jeden widżet to `def({...})` w `renderer/widgets/*.js`. Pola:
- `id`, `cat`, `name`, `desc`, `w`: szerokość w kafelkach;
- `every`: odświeżanie w ms;
- `data(ctx)` → dane, `sample`: dane przykładowe;
- `tile(d, ctx)` i `card(d, ctx)` → HTML;
- `act: { nazwa(ctx, el, e) }`, wywoływane przez `data-act` / `data-change` / `data-enter`; suwak z `data-live` działa na żywo;
- `click`, `menu(ctx, e)`: zwraca dodatkowe pozycje menu albo `null`, gdy widżet sam obsłużył prawy klik;
- `insight(d)` → powiadomienie, `defaults`, `conn`, `preview`, `hidden`.

`ctx` ma: `cfg`, `save()`, `refresh()`, `render()`, `data`, `el`.
Pomocnicze funkcje z `core.js`: `fmt.*`, `ui.ring/spark/bars/kv/stack…`, `icon()`, `showMenu(x, y, items, cls)`, `notify()`, `esc()`, `$()`.

Widżet aplikacji (`apps.js`):
- przeciąganie oparte na pointer events z animacją FLIP; kolejność zapisuje się w `cfg.order`, przypięte i uruchomione aplikacje mają wspólną kolejność;
- aplikacja z kilkoma oknami ma klasę `multi` (dwie kreski pod ikoną), a klik w nią otwiera podgląd okien (`showPeek`) do wyboru;
- zestawy przyciągniętych okien (snap groups): Windows nie ma na nie API. Helper w `windows` podaje `snap: {g, r}` dla okien z `IsWindowArranged`, niezminimalizowanych i nienachodzących na wyższe w kolejności Z (`g` = monitor, `r` = położenie 0..1 w obszarze roboczym). `noteSnaps` w `apps.js` składa zestawy (≥2 okna na monitorze) i pamięta je, gdy okna są zminimalizowane; podgląd każdej aplikacji z zestawu ma kartę, która aktywuje wszystkie jego okna;
- przycisk „Pokaż pulpit”: `cfg.desk`.

## Praca: budowanie, instalacja, test
- **Podgląd UI bez Electrona:** `.claude/launch.json` → konfiguracja `preview` (`node scripts/preview.js`, port 5179, dane z `mock.js`).
  - Widżet dodasz w konsoli przez `addWidget('battery')`.
  - Stan jest w `localStorage['nimbar']`.
  - Battery API w przeglądarce podaje prawdziwą baterię laptopa.
- **Testy:** `npm test` (node --test, `test/unit.test.js`).
- **Instalacja nowej wersji:**
  ```powershell
  npm run dist      # helper jako jeden plik exe w bin/helper-dist, potem instalator NSIS przez junction w %TEMP% (ścieżki >260 znaków)
  .\scripts\close-nimbar.ps1   # łagodnie, czeka aż znikną nimbar i nimbar-helper
  Start-Process -Wait "dist\nimbar Setup <wersja>.exe" -ArgumentList '/S'
  ```
  - Weryfikacja: poszukaj charakterystycznego fragmentu nowego kodu w tekście `%LOCALAPPDATA%\Programs\nimbar\resources\app.asar`.
  - Błąd „Lock file is already being held” przy budowie: po prostu ponów.
- **Test pojedynczej komendy helpera:** uruchom `%LOCALAPPDATA%\Programs\nimbar\resources\helper\nimbar-helper.exe` z przekierowanym stdin/stdout, wyślij linię JSON i przeczytaj odpowiedź. Używaj tylko komend tylko do odczytu, a przed testem upewnij się, że nimbar nie działa.
- **Pomiar RAM:** suma `PrivateMemorySize64` procesów `nimbar` + `nimbar-helper` (Menedżer zadań pokazuje mniej: prywatny zestaw roboczy). Historia: ok. 320 → 184 → 109,7 MB (12.2026, Menedżer zadań 79,7 MB). Po zmianach z Lucent (12.2026, świeża instancja): Priv 141,5 MB (bez zmiany, to nie był cel), prywatny zestaw roboczy 47–75 MB (wcześniej 117 MB), bezpośrednio po przycięciu WS procesów Electrona 361 → 55 MB.
  - Stanowisko bez uruchamiania nimbar: osobne Electron ładujące `renderer/` z prawdziwym `preload.js` i atrapami `ipcMain`, mierzone przez `app.getAppMetrics()`. Helper osobno ze skryptem wysyłającym komendy na stdin.
