# nimbar – inteligentny dok dla Windows 11

Dok zamiast paska zadań, z 109 widżetami na żywo: limity AI, przychody, GitHub, pogoda, czas przed ekranem, media, system i zegary. Sam podpowiada, zanim musisz coś sprawdzić, np. że w tym tempie limit AI skończy się przed resetem albo że za 15 minut masz spotkanie.

Pełne porównanie z lumabar: [FEATURES.md](FEATURES.md).

## Wymagania
- Windows 10/11 x64
- Node.js 20+ (testowane na 24)
- .NET SDK 10 (do zbudowania pomocnika systemowego)

## Instalator
`npm run dist` tworzy `dist\nimbar Setup 1.0.0.exe` (ok. 160 MB). Na docelowym komputerze nie trzeba Node.js ani .NET, bo pomocnik jest spakowany razem ze swoim środowiskiem .NET. Domyślna instalacja (tylko dla Ciebie) nie wymaga uprawnień administratora, trafia do `%LOCALAPPDATA%\Programs\nimbar` i dodaje skróty w menu Start i na pulpicie. Opcja „dla wszystkich użytkowników” poprosi o uprawnienia administratora.
- Instalator nie jest podpisany, więc SmartScreen pokaże ostrzeżenie. Wybierz „Więcej informacji” → „Uruchom mimo to”.
- Odinstalowanie przez Ustawienia → Aplikacje usuwa program i skróty. Usuwa też wpis autostartu, ale tego kroku nie testowałem. Dane i klucze w `%APPDATA%\nimbar` zostają.
- Awaryjny skrypt przywracający pasek jest w folderze instalacji: `resources\restore-taskbar.ps1`.
- Budowanie wymaga .NET SDK 10 i trwa około minuty. Długie ścieżki folderów są obsługiwane w `scripts/dist.ps1`.

## Uruchomienie ze źródeł
```powershell
npm install
npm run build:helper
npm start
```
- `npm run dev` uruchamia dok **bez** ukrywania paska zadań Windows. Ten tryb jest wygodny przy zmianach w kodzie.
- `npm test` uruchamia testy logiki (ICS, serie dzienne, czas ekranowy, wiązanie kluczy z hostami).
- `npm run preview` serwuje sam interfejs na http://localhost:5179 z danymi testowymi, bez Electrona.
- Jeśli pasek zadań nie wróci po twardym zabiciu procesu, uruchom `powershell -File restore-taskbar.ps1`.

## Obsługa
- **Prawy klik na doku** otwiera menu: Widżety…, Ustawienia, przeniesienie doku na górę lub dół, zamknięcie.
- **Widżety…**: kategorie i wyszukiwarka. Kliknięcie kafelka dodaje widżet, ponowne kliknięcie albo znaczek − na doku go usuwa.
- **Przeciągnij widżet**, żeby zmienić kolejność. **Przeciągnij dok za puste miejsce** do górnej połowy ekranu, a przyklei się u góry.
- **Kliknij widżet**, żeby otworzyć jego kartę ze szczegółami i ustawieniami. Widżety kont mają tam pole „Połącz konto” i link „Jak połączyć”.
- Pomarańczowa kropka oznacza dane przykładowe (konto niepołączone). Czerwona kropka oznacza błąd pobierania; najedź na nią, żeby zobaczyć treść błędu.

## Prywatność
- Bez kont, serwera i telemetrii. Każdy widżet łączy się bezpośrednio ze swoją usługą.
- Klucze są szyfrowane przez Windows (DPAPI) w `%APPDATA%\nimbar\secrets.json`. Proces główny wstawia je do zapytań tylko dla hostów danej usługi, a interfejs nigdy ich nie widzi.
- Widżety Claude, ChatGPT, Gemini i OpenCode pokazują próbkę, dopóki nie klikniesz w ich karcie „Zezwól na odczyt”. Potem czytają, tylko do odczytu:
  - token Claude Code z `~/.claude/.credentials.json`, wysyłany wyłącznie do `api.anthropic.com` (nieudokumentowany endpoint użycia), oraz statystyki modeli z `~/.claude/projects`;
  - limity z sesji Codex CLI w `~/.codex/sessions` (offline);
  - logi Gemini CLI w `~/.gemini/tmp` (offline);
  - historię OpenCode (offline).

## Budowa
- `main.js`: okno doku (przezroczyste, zawsze na wierzchu, przepuszcza kliknięcia poza dokiem), magazyn danych (zapis atomowy), sekrety, proxy HTTP, czas ekranowy.
- `helper/`: pomocnik w C# (.NET 10 + WinRT). Ukrywa i przywraca pasek zadań, obsługuje AppBar, listę okien, media, głośność, mikrofon, jasność, motyw, radia, kosz, tapetę, układ klawiatury i wykrywanie pełnego ekranu.
- `renderer/core.js`: dok, rejestr widżetów, karty, wybierak, ustawienia, powiadomienia.
- `renderer/widgets/*.js`: widżety. Jeden widżet to jedno wywołanie `def({...})`.
