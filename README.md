# NotesOmega

Szybki notatnik dla Windows na wszystko: tekst, obrazki, filmy, pliki i kod. Autor: [Exoriem](https://github.com/Exoriem).

## Uruchomienie

Pobierz `NotesOmega.exe` z [wydań](https://github.com/Exoriem/NotesOmega/releases/latest) i uruchom. To jeden plik, bez instalacji. Wymaga Windows 10/11 64-bit (.NET Framework 4.8 i WebView2 są zwykle już w systemie).

## Funkcje

- **Karty i układy:** karty jak w przeglądarce, podział okna, zapisywane układy kart
- **Obrazki, filmy i pliki:** leżą swobodnie na stronie, a tekst je omija; przyciąganie do krawędzi, zmiana rozmiaru ramką; film wczytuje się dopiero po kliknięciu
- **Porządek:** notesy, tagi, przypinanie, kosz, wyszukiwarka, przeciąganie wielu notatek naraz
- **Pliki z dysku w notesach:** plik (np. konfigurację) można przypisać do notesu; zostaje na swoim miejscu, a w notesie jest skrót do niego
- **Kod:** rozpoznawanie języka, kolory składni, formatowanie i osobne wcięcia dla każdego języka
- **Cofanie:** Ctrl+Z w notatkach, na liście, w układach i w ustawieniach; do tego historia wersji
- **Zapisz jako (F12):** TXT, BAT, INI i inne formaty tekstowe, także własne; program pokazuje, które pomieszczą zawartość notatki
- **Eksport i import:** PDF, HTML, Markdown, TXT oraz paczki ZIP z notatkami i załącznikami
- **Wygląd:** 10 motywów, własny kolor akcentu i czcionki, polski i angielski

Lista skrótów: **F1**.

## Gdzie są notatki

- Notatki i załączniki: `Dokumenty\NotesOmega` (folder można zmienić w Ustawienia > Dane i kopie).
- Ten sam plik dodany wiele razy jest w danych tylko raz.
- Notatki usunięte na zawsze znikają z dysku przy zamykaniu programu (do tego czasu działa Ctrl+Z).
- Miniatury filmów: `%LOCALAPPDATA%\NotesOmega\thumbs`, można je skasować, program zrobi nowe.
- Położenie okna i pamięć podręczna: `%LOCALAPPDATA%\NotesOmega`.
- Wersja przenośna: utwórz obok EXE pusty folder `NotesOmega-dane`, a wszystko będzie trzymane w nim.

## Budowanie

`build.bat` (potrzebne Node.js i .NET SDK), wynik w `dist\NotesOmega.exe`. Ikona: `npm run icon` w folderze `web`.

- `app\` - część w C#: okno, pliki, schowek, zasobnik (`MainForm.cs`), zapis danych (`Store.cs`), pliki bez powtórek i paczki ZIP (`Transfer.cs`), miniatury filmów (`Thumbs.cs`)
- `web\src\` - interfejs: karty i układy (`main.js`), okno „Zapisz jako” (`saveas.js`), cofanie (`undo.js`), notatki (`rich.js`), swobodne obrazki i pliki (`objects.js`), podgląd dokumentu (`minimap.js`), eksport i import (`transfer.js`), kod (`code.js`), rozpoznawanie języków (`lang.js`), motywy (`themes.js`), teksty PL/EN (`i18n.js`)
