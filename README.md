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

## Rozszerzony indeks i testy PR #1

Wymagane są Python 3.12, Pillow 11.3.0 i Node 22. Przed lokalnym startem wykonaj poniższe polecenia w katalogu repozytorium. GitHub Pages wykonuje budowę samodzielnie.

```sh
python scripts/build_stash_index.py --extended
python scripts/pack_index.py --extended
node tests/library.cjs
python tests/screens.py
python -m http.server 8000
```

Dwa pliki w archive zawierają oryginalne GIF-y z [bazy Mytherin/Tibialyzer](https://github.com/Mytherin/Tibialyzer/blob/53e655c5b773824398e425811b2608f422581024/Tibialyzer/Database/database.db). Grafiki należą do CipSoft, licencja kodu Tibialyzer ich nie obejmuje. SHA-256 źródłowej bazy to `5b662909baf36bbf1cdd9811456fdf3488dde427a1df5faf2bc3c6f1dab809c3`. W sources.json klucz to dokładny tytuł, a tablica zawiera wspólne ID przedmiotu w Wiki i Tibialyzer, wynik porównania SHA-1 z plikiem Wiki i SHA-256 kopii. 103 dopasowania są zgodne bajtowo z metadanymi Wiki. Dla 1221 kolejnych potwierdzono nazwę i ID, ale aktualny wygląd może się różnić. Historia nie nadpisuje działających grafik. Wersja podstawowa pozostaje awaryjnym indeksem dla klientów bez DecompressionStream. Pliki data/historical i stash-full.json są generowane lokalnie.

Z 16 braków bazowych sześć obsługują aliasy Bone Teethpick, Wolf Teeth Chain, Wimp Teeth Chain, Dark Mushrooms, Lavafungi Ring i Sabreteeth Fur. Dark Mushrooms ma prostokątną grafikę 64×32. Nothing jest pustą grafiką. Axe Weapons, Bows, Crossbows, Currency, Distance Weapons, Health Potions, Mana Potions, Spellbooks i Sword Weapons to nazwy grup. Nie przypisujemy im arbitralnych ikon. Pokrycie liczymy jako 2763/4572 unikalnych kluczy katalogowych, w tym pozycje zbiorcze. Zbiór zawiera 2655 różnych skrótów plików i 5323 warianty po deduplikacji klatek w ramach nazwy. White Pearl i Orichalcum Pearl mają osiem par identycznych klatek.

### Własne zrzuty

Uruchom `python tests/screens.py ścieżka/do/katalogu`. Pliki PNG, JPEG i WebP pozostają na komputerze. Opcjonalny plik o tej samej nazwie z końcówką .json zawiera oczekiwane pary wierszami od lewej do prawej, np. `[["Acorn","3"],["Gold Coin","150"]]`. Pusty ciąg oznacza brak napisu. Bez etykiet otrzymasz propozycje, bez procentów. Gdy liczba wykrytych slotów jest inna niż oczekiwana, test nie przypisuje etykiet do przesuniętych slotów. Bez argumentów powstaje 12 syntetycznych obrazów z dziesięcioma slotami każdy. Używają szablonów cyfr aplikacji. Test nie jest niezależnym pomiarem na kliencie gry.

### Supabase

W panelu właściciela otwórz SQL Editor, utwórz nowe zapytanie, wklej cały scripts/supabase_report.sql i wykonaj je w odpowiednim projekcie. Raport działa w transakcji tylko do odczytu. Do oceny zachowaj wyniki dla obu tabel, w tym rowsecurity, role, widoczność aktywnych wzorców i liczbę konfliktów. Nie przesyłaj kluczy, tokenów ani treści wzorców. Jeśli panel pokazuje tylko ostatni wynik, wykonaj poszczególne SELECT osobno. Nie uruchamiaj migracji na produkcji bez sprawdzenia wersji i uprawnień. scripts/correction_quality.sql zawiera opcjonalny CHECK dla nowych wpisów formatu TB3. `npm install --no-save --ignore-scripts @electric-sql/pglite@0.6.3` i `node tests/corrections.cjs` uruchamiają test na tabelach tymczasowej instancji w pamięci. Wynik nie potwierdza RLS ani moderacji produkcyjnej.


## Podstawowy indeks zapasowy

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
