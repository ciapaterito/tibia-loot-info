# Tibia Loot Info – instrukcja uruchomienia

## Wersja „klik i gotowe" (zalecana)

1. **Rozpakuj** cały zip do zwykłego folderu (np. `Dokumenty\tibia-loot-info`). Nie uruchamiaj skryptu z wnętrza zipa.
2. Załóż darmowe konto na https://github.com, jeśli jeszcze go nie masz.
3. **Windows:** kliknij dwukrotnie `START.bat`.
   **Mac / Linux:** otwórz terminal w tym folderze i wpisz `./setup.sh`.
4. Skrypt sam: doinstaluje potrzebne programy (Git, GitHub CLI), otworzy przeglądarkę do zalogowania, założy publiczne repozytorium `tibia-loot-info`, wyśle pliki, włączy GitHub Pages i uruchomi pierwsze generowanie danych.
   - Gdy poprosi o logowanie: w przeglądarce zatwierdź i wpisz pokazany w oknie kod.
   - Jeśli po instalacji programów napisze, żeby uruchomić jeszcze raz – zamknij okno i kliknij `START.bat` ponownie. To normalne.
5. Na końcu dostaniesz dwa linki: do postępu (zakładka Actions) i do gotowej strony `https://TWOJ-LOGIN.github.io/tibia-loot-info/`.
6. Pierwszy przebieg trwa długo (szacunkowo kilkadziesiąt minut). Zielony „ptaszek" w Actions = strona gotowa. Później aktualizuje się sama co poniedziałek.

Inna nazwa repozytorium: `START.bat` → w PowerShellu `.\setup.ps1 -Repo moja-nazwa`, na Macu `./setup.sh moja-nazwa`.

## Boosted creature i boss

Na górze strony są dwa kafelki. Są pobierane na żywo z TibiaData przy każdym otwarciu strony, więc zawsze są aktualne (zmieniają się po server save). Kliknięcie w boosted creature dodaje ją do listy mobów. Jeśli API nie odpowie, kafelek pokazuje „niedostępne" (dla creature strona próbuje jeszcze danych lokalnych).

## Ręcznie, bez skryptu (gdyby skrypt nie działał)

1. Na github.com: **New repository** → nazwa `tibia-loot-info` → **Public** → Create.
2. Kliknij **uploading an existing file** i przeciągnij **wszystkie pliki z folderu, razem z ukrytym katalogiem `.github`** (w Eksploratorze Windows włącz Widok → Pokaż → Ukryte elementy). Jeśli przeglądarka nie przyjmie folderu `.github`, użyj GitHub Desktop.
3. **Settings → Pages → Build and deployment → Source: GitHub Actions.**
4. Zakładka **Actions** → „Dane i GitHub Pages" → **Run workflow**.

## Gdy coś nie działa

- **Strona pokazuje 404 zaraz po zakończeniu** – odczekaj kilka minut i odśwież (Ctrl+F5).
- **W Actions czerwony krzyżyk na kroku „Generuj dane"** – kliknij w niego i zajrzyj do logu; 403 z wiki oznacza, że Fandom blokuje serwery GitHuba. Strona i tak działa, a brakujące dane pobiera z API w przeglądarce.
- **Czerwony krzyżyk na „configure-pages"** – Pages nie jest włączone: Settings → Pages → Source: GitHub Actions, potem Run workflow.
- **Prywatne repozytorium** – Pages w planie Free działa tylko w publicznych.

## Rozwój i weryfikacja

Serwuj katalog repozytorium poleceniem `python -m http.server 8000`. Aplikacja używa klasycznych skryptów w kolejności z index.html. Moduły catalog, grid i recognition obsługują dane, wykrywanie slotów i dopasowanie. Pozostałe widoki i stan są w js/app.js.

Z katalogu głównego uruchom na Pythonie 3.12 i Node 22

```sh
python -m pip install Pillow==11.3.0 beautifulsoup4
python scripts/build_stash_index.py
python scripts/pack_index.py
node tests/regression.cjs
```

Porównanie z wersją bazową przyjmuje drugi argument polecenia Node, ścieżkę do index.html z rewizji 77de1b8. Test sprawdza każdą klatkę, sześć skal siatki, duplikaty wzorców i wynik 40 syntetycznych próbek. Remisy wymagają sprawdzenia w interfejsie. Test nie mierzy jakości OCR na zrzutach z gry.

### Dane i źródła

- [TibiaWiki](https://tibia.fandom.com/wiki/Main_Page) i [TibiaData](https://api.tibiadata.com/) są źródłami statystyk. Dane Wiki na licencji [CC BY-SA](https://creativecommons.org/licenses/by-sa/3.0/). Grafiki Tibii należą do CipSoft. Pole source w combat.json jest identyfikatorem rewizji Wiki. Progi i punkty według [Bestiary Table](https://tibia.fandom.com/wiki/Template:Bestiary_Table). Puste pola oznaczają brak potwierdzenia. Import obejmuje szablony Ability, Melee, Healing i Loot Item. Nie każdy niestandardowy zapis jest obsługiwany.
- `python scripts/build_combat.py` odświeża osobny zestaw z sieci. Przed zapisem sprawdza kompletność poprzednich nazw. Zweryfikuj różnice przy zmianie szablonów źródłowych. Nomad odnosi się do wariantu Basic. Pozostałe warianty mają osobne wpisy.
- wiki-items.json zawiera adresy z kategorii Creature Products, Quest Items, Valuables, Food, Weapons, Body Equipment i Item Containers. Sprawdzono Infobox Object, pominięto pickupable=no i grafikę None. Adres nie potwierdza dostępności pliku. `python scripts/mirror_wiki.py` uzupełnia katalog data/wiki przed budową indeksu. Przy odmowie CDN zachowuje poprzednie kopie. legacy-items.json zachowuje dawne wpisy i aliasy. Nie należy dodawać liczby aliasów do liczby przedmiotów.
- stash-index.json pozostaje wersją zapasową. Pages buduje stash-v2.bin z tego samego pliku. Wersja transportowa zawiera maskę, kolory oraz deskryptor klatki. Klient odtwarza kolejność pikseli z wersji pierwszej.

### Supabase

Klient odczytuje aktywne wzorce w wersji 1 i wysyła poprawki do oddzielnej kolejki. Odrzuca uszkodzone maski i sprzeczne nazwy dla identycznego ładunku. Nie zastępuje to moderacji serwerowej. Repozytorium nie zawiera definicji wdrożonych polityk. Raport scripts/supabase_report.sql jest przeznaczony dla właściciela bazy i zwraca metadane oraz agregaty. Weryfikacja powinna objąć RLS obu tabel, odczyt wyłącznie zatwierdzonych wzorców, możliwość dodania tylko oczekującej poprawki oraz oddzielenie ról moderacji. Raport nie modyfikuje danych.
