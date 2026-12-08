# nimbar a lumabar: lista funkcji

Status:
- **sprawdzone** – działa i zostało sprawdzone na tym PC (Windows 11, 125% skalowania).
- **zaimplementowane** – kod jest gotowy, ale nikt go jeszcze nie przeklikał w działającej aplikacji.
- **klucz** – prawdziwe wywołanie API Twoim kluczem. Nie było testowane na żywym koncie; do czasu połączenia kafelek pokazuje próbkę.
- **podgląd** – kafelek z danymi przykładowymi i etykietą „podgląd”, tak jak robi to lumabar.
- **n/d** – nie dotyczy prywatnej aplikacji.

## Platforma

| Funkcja lumabar | nimbar |
|---|---|
| Dok zamiast paska zadań; ukrywanie paska Windows; po zamknięciu pasek wraca | **sprawdzone**: zwykłe wyjście, twarde zabicie procesu (3/3 razy) i awaryjny `restore-taskbar.ps1` |
| Zmaksymalizowane okna kończą się nad dokiem | **sprawdzone**: AppBar; obszar roboczy kończy się dokładnie na górnej krawędzi doku, na dole i u góry, w rozmiarach M i L |
| Puste miejsce nad dokiem przepuszcza kliknięcia | **sprawdzone** na prawdziwych zdarzeniach myszy |
| Karty widżetów, wybierak widżetów, ustawienia | **sprawdzone** (każda ze 109 kart renderuje się bez błędów) |
| Dok u góry ekranu, panele otwierają się w dół, krawędź zapamiętana | **sprawdzone** z menu i ustawień; przeciąganie doku myszą: **zaimplementowane** |
| Klawisz Windows i kafelek Start otwierają Start | **zaimplementowane** |
| Dok chowa się, gdy gra lub wideo jest na pełnym ekranie | **zaimplementowane** (wykrywanie pełnego ekranu sprawdzone, samo chowanie nie) |
| Przeciąganie widżetów, by zmienić kolejność | **zaimplementowane** |
| Aplikacja z kilkoma oknami: dwie kreski pod ikoną, klik otwiera podgląd do wyboru okna; okna przyciągnięte obok siebie (snap) mają w podglądzie dodatkową kartę zestawu, która przywraca cały układ | **zaimplementowane** (Windows nie udostępnia grup przyciągania, więc dok odtwarza je z okien na ekranie) |
| Motywy Black, White, Liquid Glass, iOS Glass, Midnight; rozmiar S/M/L; zegar 12h/24h | **sprawdzone**. Rozmiar M ma 48 px, tyle co pasek Windows 11. Liquid Glass i iOS Glass są przezroczyste (bez rozmycia): widać na żywo wszystko za dokiem, także Wallpaper Engine; czytelność zapewnia obwódka tekstu. Ikony aplikacji powiększają się pod kursorem jak w macOS, a przycisk Start ma logo Windows 11 (**sprawdzone**). Przy pierwszym uruchomieniu dok przypina te same aplikacje co pasek Windows (bez aplikacji ze Sklepu). |
| Uruchamianie z Windows | **zaimplementowane** (wpis `nimbar` w kluczu Run; po instalacji wskazuje `nimbar.exe`, a ze źródeł `electron.exe <folder>`) |
| Instalator | **sprawdzone**: ciche instalowanie dla bieżącego użytkownika (bez UAC), skróty, uruchomienie zainstalowanej wersji (dok, pomocnik, ukrywanie paska), czyste zamknięcie, twarde zabicie procesu i odinstalowanie (pliki, skróty i wpis w Aplikacjach znikają). Usuwanie wpisu autostartu przy odinstalowaniu: **zaimplementowane**. Instalator z oknami kreatora nie był przeklikany. |
| Łączenie kont: próbka do czasu połączenia, link „Jak połączyć”, klucz tylko na tym PC | **zaimplementowane**; klucze szyfruje DPAPI, a każdy może trafić tylko do hostów swojej usługi (to jest **sprawdzone** testem) |
| Proaktywne powiadomienia („W tym tempie limit skończy się…”) | Dymek i prognoza limitu: **sprawdzone**. Pozostałe wyzwalacze: **zaimplementowane** (wydarzenie za 15 min, jutrzejsze odnowienie, cel przychodu i tempo, bateria, dysk, RAM, temperatura, deszcz za godzinę, awaria Supabase, saldo DeepSeek, koniec Pomodoro i minutnika). |
| Jeden kalendarz: Google, Outlook, iCloud + odnowienia, wypłaty, resety limitów AI | Parser ICS: **sprawdzone** testami. Reszta: **zaimplementowane**. |
| Feedback z ustawień | **zaimplementowane** (mailto na adres podany w ustawieniach) |
| Automatyczne aktualizacje, licencja, sklep | n/d |
| Wiele monitorów | dok tylko na głównym ekranie; paski na innych ekranach zostają widoczne |

## Widżety: 109, po jednym odpowiedniku dla każdej z 109 pozycji listy lumabar

| Kategoria | Liczba | Uwagi |
|---|---|---|
| AI | 11 | Claude, ChatGPT (Codex CLI), Gemini CLI, OpenCode ×2 czytają dane zapisane na tym PC dopiero po kliknięciu „Zezwól na odczyt” w karcie: **zaimplementowane**. DeepSeek: **klucz**. GLM: nieoficjalny endpoint, **podgląd**. Grok i Cursor: **podgląd**. |
| Produktywność | 10 | Czas ekranowy, Oś dnia, Waluty: **sprawdzone** (źródła danych). Pomodoro, Minutnik, Stoper, Zadania, Notatki, Kalendarz: **zaimplementowane**. WhatsApp: **podgląd** (odczyt powiadomień wymaga spakowania jako MSIX). |
| Finanse | 15 | Stripe, Polar, Lemon Squeezy, Paddle, Gumroad, Shopify, Dodo – każdy jako kafelek i wykres – plus Łączny przychód z celem i przeliczaniem walut: **klucz**. |
| System | 23 | Odczyty (CPU, RAM, top procesów, temperatura, sieć, jasność, motyw, radia, układ klawiatury, bateria, postęp): **sprawdzone**. Zmiany (jasność, motyw, Wi-Fi/Bluetooth, Nie przeszkadzać, skróty klawiszowe): **zaimplementowane**. Zasobnik pokazuje ukryte ikony we własnym szklanym panelu (odczyt ikon przez UI Automation z niewidocznego panelu Windows, kliknięcia przekazywane prawdziwym kliknięciem): **sprawdzone** odczyt ikon i prawy klik, lewy klik **zaimplementowany**. „Nie przeszkadzać” przełącza globalne powiadomienia Windows, bo tryb Focus w Windows 11 nie ma publicznego API. |
| Media i dźwięk | 6 | Odczyt sesji mediów, głośności i mikrofonu: **sprawdzone**. Sterowanie: **zaimplementowane**. |
| Analityka | 4 | Plausible, Dub: **klucz**. DataFast: **klucz**, kształt endpointu niesprawdzony. Search Console: **podgląd** (token OAuth wygasa po godzinie). |
| Deweloper | 3 | Resend, Linear, Supabase: **klucz** |
| Online i poczta | 6 | Galeria tapet: **zaimplementowane**. Gmail (hasło aplikacji + kanał Atom), GitHub ×3, LeetCode: **klucz**. |
| Social | 4 | YouTube, Instagram: **klucz**. X i TikTok wymagają płatnego lub zatwierdzonego API: **podgląd**. |
| Aplikacje i pliki | 7 | Lista okien z ikonami, ostatnie pliki, kosz (odczyt), dysk: **sprawdzone**. Uruchamianie, przypinanie, polecenia, zrzuty: **zaimplementowane**. |
| Pogoda | 6 | **sprawdzone** (Open-Meteo, bez klucza) |
| Giełda | 3 | **sprawdzone** (Yahoo Finance, Binance) |
| Zegary | 11 | **sprawdzone** |
