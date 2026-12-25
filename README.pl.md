<p align="center">
  <img src="docs/images/icon.png" alt="Ikona programu Mockup Director: pudełko na produkt, którego przód jest klapsem filmowym" width="128">
</p>

<h1 align="center">Mockup Director</h1>

<p align="center">
  <b>Twoja grafika jako prawdziwy produkt.</b><br>
  Fotorealistyczne mockupy 3D pudełek, opakowań na płyty, książek, druków i urządzeń, tworzone na Twoim komputerze.
</p>

<p align="center">
  <a href="https://github.com/Infinitinker/Mockup-Director/releases/latest"><img src="https://img.shields.io/github/v/release/Infinitinker/Mockup-Director" alt="Najnowsze wydanie"></a>
  <a href="https://github.com/Infinitinker/Mockup-Director/actions/workflows/checks.yml"><img src="https://img.shields.io/github/actions/workflow/status/Infinitinker/Mockup-Director/checks.yml?branch=main&label=checks" alt="Testy gałęzi main"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-GPL--3.0--or--later-blue" alt="Licencja: GPL-3.0-or-later"></a>
  <img src="https://img.shields.io/badge/platform-Windows%20%7C%20macOS%20%7C%20Linux-555" alt="Platforma: Windows, macOS i Linux">
  <img src="https://img.shields.io/badge/works-offline-2ea44f" alt="Działa bez internetu">
</p>

[English](README.md) · Polski

Mockup Director zamienia płaską grafikę w obraz gotowego produktu, czyli mockup. Upuść grafikę na pudełko, opakowanie DVD, okładkę książki, wizytówkę albo ekran laptopa, ustaw światło i wyrenderuj fotorealistyczny obraz, animację obracającego się produktu albo od razu całą serię. Program jest darmowy, ma otwarty kod źródłowy, działa w systemach Windows, macOS i Linux i nie potrzebuje internetu. Jego interfejs jest po angielsku, dlatego nazwy przycisków i kart podajemy tu tak, jak je widać w programie.

<p align="center">
  <a href="https://github.com/Infinitinker/Mockup-Director/releases/latest"><b>⬇️ Pobierz Mockup Director dla systemów Windows, macOS i Linux</b></a>
</p>

## Co potrafi

- 📦 **Pokazuje Twoją grafikę na 28 modelach**: pudełkach, opakowaniach na płyty i płytach, książkach i notesach, drukach i urządzeniach, każdym o rzeczywistych wymiarach w milimetrach. Zobacz [Modele](#modele).
- 📐 **Daje szablony do druku**: plik PNG 300 dpi dla każdego miejsca na grafikę w modelu do druku, z dokładnym wymiarem, spadem i liniami pomocniczymi. Na takim szablonie przygotujesz swój projekt graficzny.
- 💡 **Oświetla scenę jak w studiu**: gotowe ustawienia światła, miękki cień, odbicie na podłożu oraz tło przezroczyste, jednolite lub gradientowe.
- 🖼️ **Renderuje obrazy do 4000 × 4000 px**: PNG z przezroczystością, JPEG lub WebP, gotowe do sklepu, na stronę internetową albo do próbnego wydruku.
- 🎞️ **Tworzy animacje**: produkt obraca się o pełne 360° albo kołysze w obie strony, a wynik to GIF, animowany WebP lub MP4.
- 🗂️ **Renderuje seryjnie**: wiele plików z grafiką, ujęć lub projektów w jednym pliku ZIP.
- 🔒 **Nie wysyła niczego z Twojego komputera**: bez konta, bez przesyłania plików, bez śledzenia. Twoje projekty i grafika zostają u Ciebie.

## Pierwsze kroki

1. **Pobierz i zainstaluj** Mockup Director dla swojego systemu, jak opisuje [Instalacja](#instalacja).
2. **Wybierz model** w galerii po lewej stronie.
3. **Dodaj grafikę** na karcie **Artwork** (grafika): upuść pliki na jedno z pól albo na podgląd.
4. **Dopasuj model** na karcie **Model** i **ustaw scenę** na karcie **Scene** (scena).
5. **Wyrenderuj** obraz, animację albo serię na karcie **Render**.

Przeciągnij myszą po podglądzie, aby obrócić kamerę, a z klawiszem Shift, aby ją przesunąć. Kółko myszy lub gest szczypania przybliża i oddala, a dwukrotne kliknięcie przywraca widok początkowy.

<table>
  <tr>
    <td><img src="docs/images/artwork.png" alt="Karta Artwork: zielone pudełko herbaty z grafiką na przodzie, tyle, bokach, wierzchu i spodzie oraz osobne pole dla każdego z tych miejsc"></td>
    <td><img src="docs/images/scene.png" alt="Karta Scene: książka w twardej oprawie oraz ustawienia kamery i światła"></td>
  </tr>
  <tr>
    <td align="center">Grafika na każdej ściance pudełka</td>
    <td align="center">Kamera i światło dla książki</td>
  </tr>
  <tr>
    <td><img src="docs/images/model.png" alt="Karta Model: laptop z aplikacją pogodową na ekranie oraz parametry rozmiaru, kąta otwarcia, koloru i ekranu"></td>
    <td><img src="docs/images/render.png" alt="Karta Render: przód i tył wizytówki oraz rozmiar, format i tło obrazu"></td>
  </tr>
  <tr>
    <td align="center">Laptop i jego parametry</td>
    <td align="center">Renderowanie wizytówki z przodu i z tyłu</td>
  </tr>
</table>

## Instalacja

Każde [wydanie](https://github.com/Infinitinker/Mockup-Director/releases/latest) ma plik dla każdego systemu; `x.y.z` oznacza poniżej numer wersji.

### Windows

Pobierz `MockupDirector-x.y.z-windows-x64-setup.exe` i uruchom go. Mockup Director zainstaluje się tylko dla Ciebie, więc nie potrzebuje uprawnień administratora; jeśli je masz, możesz zamiast tego wybrać instalację dla wszystkich użytkowników. Potrzebny jest Windows 10 lub 11 (64-bitowy) ze składnikiem Microsoft Edge WebView2, który jest częścią systemu; jeśli go brakuje, instalator go pobierze.

Wolisz niczego nie instalować? Pobierz `MockupDirector-x.y.z-windows-x64.zip`, rozpakuj go w dowolnym miejscu i uruchom **mockup-director.exe** z rozpakowanego folderu. Ta wersja trzyma swoje dane w tym samym miejscu co zainstalowany program.

Mockup Director nie ma podpisu cyfrowego, więc przy pierwszym uruchomieniu Windows ostrzega, że nie zna tego programu: zobacz [Windows wyświetla „System Windows ochronił ten komputer”](#pytania).

### macOS

Pobierz `MockupDirector-x.y.z-macos-universal.dmg`, otwórz go i przeciągnij **Mockup Director** do folderu **Aplikacje**. Program działa na komputerach Mac z procesorem Apple i Intel, z systemem macOS 12 (Monterey) lub nowszym.

Mockup Director nie jest podpisany certyfikatem Apple, więc przy pierwszym otwarciu macOS prosi o jednorazową zgodę: zobacz [macOS nie chce otworzyć programu, bo Apple nie może go zweryfikować](#pytania).

### Linux

Mockup Director potrzebuje 64-bitowego Linuksa (x86_64) z biblioteką glibc 2.35 lub nowszą: Ubuntu 22.04+, Debian 12+, Linux Mint 21+, Fedora 36+, openSUSE Tumbleweed / Leap 16 i podobne. Pobierz jeden z poniższych plików, a potem otwórz go w menedżerze plików albo uruchom podane polecenie w folderze, do którego został pobrany:

- **AppImage**, dla każdej dystrybucji, bez instalowania:

  ```bash
  chmod +x ./MockupDirector-*-linux-x86_64.AppImage && ./MockupDirector-*-linux-x86_64.AppImage
  ```

  Bez terminala: pobrany plik traci uprawnienie do uruchamiania jako program, więc dwukrotne kliknięcie jeszcze go nie uruchomi. W menedżerze plików kliknij plik prawym przyciskiem myszy, wybierz **Właściwości** i włącz **Plik wykonywalny jako program** (w starszym GNOME i w Linux Mint: karta **Uprawnienia**, **Zezwolenie na wykonywanie pliku jako programu**; w KDE na karcie **Uprawnienia** zaznacz, że plik jest wykonywalny). Potem kliknij go dwukrotnie. Program uruchomiony w ten sposób nie pokazuje błędów: jeśli nic się nie dzieje, uruchom powyższe polecenie w terminalu, a zobaczysz przyczynę. Często brakuje FUSE (zobacz [Pytania](#pytania)). AppImage nie dodaje programu do menu aplikacji i nie otwiera plików `.mdproj` po dwukrotnym kliknięciu.

- **`.deb`**, dla dystrybucji Debian, Ubuntu i Mint:

  ```bash
  sudo apt install ./MockupDirector-*-linux-x86_64.deb
  ```

- **`.rpm`**, dla dystrybucji Fedora. Na razie pominięty: narzędzie, które buduje program, nie umie jeszcze zapakować wersji beta jako `.rpm`, więc dopóki nie pojawi się on w wydaniu, używaj AppImage. Gdy wróci:

  ```bash
  sudo dnf install ./MockupDirector-*-linux-x86_64.rpm
  ```

  a w openSUSE (pakiet nie jest podpisany, więc bez tej opcji zypper by o to zapytał):

  ```bash
  sudo zypper install --allow-unsigned-rpm ./MockupDirector-*-linux-x86_64.rpm
  ```

Dwukrotne kliknięcie pakietu `.deb` lub `.rpm` otwiera systemowy instalator oprogramowania, który pyta o hasło i instaluje pakiet. Jeśli odrzuci pakiet albo zgłosi błąd (na przykład App Center w Ubuntu przy pobranym pliku `.deb` albo instalator graficzny przy niepodpisanym `.rpm`), użyj powyższego polecenia albo AppImage.

Pakiety `.deb` i `.rpm` instalują systemowy WebKitGTK i dodają Mockup Director do menu aplikacji; AppImage ma własną kopię tej biblioteki.

Przy pierwszym uruchomieniu Windows lub macOS może ostrzec przed programem, a niektóre systemy Linux potrzebują FUSE do uruchomienia AppImage: zobacz [Pytania](#pytania).

Aby się upewnić, że pobrany plik jest kompletny i niezmieniony, sprawdź go tak, jak opisuje odpowiedź „Jak sprawdzić pobrany plik?” w części [Pytania](#pytania).

## Modele

- **Pudełka:** pudełko na produkt o dowolnych wymiarach w milimetrach, płaskie pudełko z wieczkiem, pudełko z jednej siatki, czyli z całą grafiką w jednym pliku, oraz pudełko z płytą.
- **Płyty i opakowania na płyty:** pudełka na DVD i Blu-ray, pudełka na CD typu jewel case, płyty CD / DVD / BD oraz każde opakowanie pokazane razem z płytą.
- **Książki i notesy:** książka w twardej oprawie (z prostym lub zaokrąglonym grzbietem), w miękkiej oprawie oraz notesy na spirali (podwójnej lub pojedynczej, z boku lub u góry).
- **Druki:** wizytówki (90 × 50, 85 × 55, 89 × 51 mm lub własny rozmiar, także w stosie albo przodem i tyłem), ulotki (A6–A4, DL), pocztówki, karty plastikowe, broszury zszywane, ulotki składane na trzy części (do środka lub w harmonijkę), kartki okolicznościowe i teczki.
- **Urządzenia i ekrany:** telefon, tablet, laptop (z regulowanym kątem otwarcia), monitory 24–34″ (także zakrzywione ultrapanoramiczne), płaski lub zakrzywiony zrzut ekranu oraz okno przeglądarki. Urządzenia są neutralne: nie mają logo ani kształtów konkretnych marek.

## Grafika

Każde miejsce na grafikę w modelu ma własne pole na karcie **Artwork**: upuść plik na to pole lub na podgląd albo wybierz go z dysku. Obsługiwane formaty to PNG, JPEG, WebP, GIF, SVG i AVIF. Plik może mieć do 100 MB i 100 megapikseli, co wystarcza na plakat A1 przy 300 dpi. Gdy proporcje grafiki nie pasują do miejsca, pole pokazuje ostrzeżenie, a na modelu widać środek grafiki, przycięty do wymiaru i nigdy nierozciągnięty; na ekranach decyduje o tym parametr **Artwork fit** (dopasowanie grafiki).

W modelach do druku (pudełka, opakowania, płyty, książki i druki) każde pole ma przycisk **Template…** (szablon). Renderuje on plik PNG 300 dpi z dokładnym wymiarem, spadem i liniami pomocniczymi. Grafika przygotowana na takim szablonie dokładnie pasuje do modelu. Telefony i tablety mają szablon ekranu bez spadu, a laptopy, monitory, zrzuty ekranu i okna przeglądarki nie mają szablonu.

## Scena i jej wygląd

Karta **Scene** ustawia kamerę (perspektywiczną lub ortograficzną), gotowe światło z jego kierunkiem i kolorem, miękki cień, odbicie na podłożu oraz tło: przezroczyste, jednolite lub gradientowe. Przyciski u dołu podglądu albo klawisze 1–6 pokazują model z przodu, w ujęciu 3/4 z lewej, 3/4 z prawej, z boku, z góry i z tyłu.

Karta **Looks** (wyglądy) ma kilka wbudowanych wyglądów, czyli nazwanych ustawień sceny: światła, cienia, odbicia, tła i opcjonalnie kamery. Zapisuje też Twoje własne, aby można było ich użyć w innych projektach. **Save to file…** zapisuje Twoje wyglądy do pliku, a **Load from file…** dodaje je na innym komputerze.

## Renderowanie

Na karcie **Render** powstają:

- **obraz:** PNG (z przezroczystością), JPEG lub WebP, do 4000 × 4000 px, kwadratowy lub w innych proporcjach (4:5, 3:2, 16:9, 9:16 albo własnych), z marginesem. PNG i JPEG zapisują w pliku także rozdzielczość druku (DPI).
- **animacja:** produkt obraca się o pełne 360° albo kołysze w obie strony; plik GIF, animowany WebP lub MP4 (H.264) trwa 1–20 sekund. Animacja zaczyna się od bieżącego widoku i zachowuje światło, cień i odbicie, a stały kadr sprawia, że nic nie jest ucięte. Widać postęp i można ją przerwać.
- **seria:** wiele mockupów w jednym pliku ZIP: wiele plików z grafiką w jednym miejscu modelu, kilka ujęć bieżącego projektu albo wiele plików projektów naraz.

Niektóre formaty zależą od silnika przeglądarki w systemie: obrazy WebP powstają tam, gdzie silnik umie je zapisać (Windows), a MP4 wymaga WebCodecs (Windows albo macOS 13.3 i nowszy; w systemie Linux zależy to od wersji WebKitGTK). Formaty, których Twój system nie umie utworzyć, są wyszarzone, a uwaga obok wyjaśnia dlaczego.

## Projekty i karty

- **Projekty** zapisują się jako pliki `.mdproj`, które zawierają model, Twoją grafikę, scenę i ustawienia renderowania. **Save** zapisuje projekt w jego pliku; przy nowym projekcie za pierwszym razem pyta, gdzie go zapisać. **Save as…** zapisuje projekt w nowym pliku i od tej pory **Save** zapisuje właśnie w nim. Projekt może mieć do 400 MB, licząc grafikę każdego użytego w nim modelu (grafika przeniesiona przy zmianie modelu liczy się ponownie). Plik, który przekroczyłby ten limit, zostanie odrzucony, a grafika nie przejdzie wtedy na inny model, więc usuń część grafiki albo użyj mniejszych plików. Dwukrotne kliknięcie pliku projektu otwiera go w programie Mockup Director (ten typ plików rejestrują instalator i pakiety dla systemu Linux; w wersji AppImage użyj przycisku **Open…** w programie).
- **Karty:** każdy otwarty projekt to osobna karta nad podglądem 3D, z własną historią cofania. **New** otwiera nową kartę; **Open…** otwiera każdy projekt na osobnej karcie i zajmuje miejsce nowej, nietkniętej karty. Projekt kliknięty dwukrotnie, gdy program już działa, pojawia się jako nowa karta w tym samym oknie (w trakcie renderowania otworzy się po jego zakończeniu). Znak • oznacza kartę z niezapisanymi zmianami; przy jej zamykaniu program pyta, czy je zapisać. Plik projektu jest otwarty najwyżej na jednej karcie: ponowne otwarcie przełącza na nią, a zapisanie w pliku otwartym na innej karcie nie jest możliwe.
- **Otwarte karty zapisują się same**, razem z niezapisanymi zmianami, chwilę po każdej zmianie i przy zamykaniu okna, i wracają przy następnym uruchomieniu. Dlatego zamknięcie okna o nic nie pyta. W systemie macOS zakończenie programu (⌘Q, **Zakończ** w Docku, wylogowanie) pomija ten ostatni zapis, więc może zabraknąć zmian z ostatniej sekundy lub dwóch: najpierw zamknij okno albo zapisz projekt.
- **Projekty, których nie da się ponownie otworzyć, nigdy nie przepadają.** Jeśli otwarty wcześniej projekt pochodzi z nowszej wersji programu Mockup Director albo jego przechowywana kopia jest uszkodzona, okno przy starcie go pokaże: możesz zapisać go do pliku, usunąć albo zostawić do następnego uruchomienia. Nowsza wersja sama otworzy projekty, które z niej pochodzą. Jeśli Mockup Director zamknął się podczas ponownego otwierania projektów (na przykład dlatego, że ich grafika zajęła więcej pamięci, niż ma komputer, albo program lub komputer został w tym czasie wyłączony), przy następnym uruchomieniu nie próbuje ich znowu otworzyć, tylko pokazuje je w tym samym oknie: możesz tam otworzyć projekt ponownie albo zapisać go do pliku.

## Skróty klawiszowe

W systemie macOS używaj ⌘ zamiast Ctrl. Wyjątkiem jest przełączanie kart (Ctrl+Tab / Ctrl+Shift+Tab i Ctrl+PageDown / Ctrl+PageUp), które w każdym systemie używa Ctrl.

| Skrót | Polecenie |
| --- | --- |
| Ctrl+N lub Ctrl+T | Nowy projekt na nowej karcie |
| Ctrl+O | Otwarcie projektów, każdego na osobnej karcie |
| Ctrl+S | Zapisanie projektu z aktywnej karty w jego pliku (przy nowym projekcie program pyta gdzie) |
| Ctrl+Shift+S | Zapisanie projektu z aktywnej karty w nowym pliku |
| Ctrl+W | Zamknięcie aktywnej karty |
| Ctrl+Tab / Ctrl+Shift+Tab (także Ctrl+PageDown / Ctrl+PageUp) | Następna / poprzednia karta (w systemie macOS także ⇧⌘] / ⇧⌘[) |
| Ctrl+E | Renderowanie obrazu |
| Ctrl+Z | Cofnięcie |
| Ctrl+Shift+Z (lub Ctrl+Y w systemach Windows i Linux) | Ponowienie |
| 1–6 | Ujęcia kamery (z przodu, 3/4 z lewej, 3/4 z prawej, z boku, z góry, z tyłu) |

## Pytania

<!-- shared-start [unsigned]: the text up to shared-end is the same in every project; change it only where all projects change together. -->

**Dlaczego Mockup Director nie ma podpisu cyfrowego?**
Mockup Director jest za darmo, a certyfikaty, którym ufa system, kosztują co roku. Dlatego system ostrzega przy pierwszym uruchomieniu, a odpowiedzi poniżej mówią, co wtedy zrobić. Aby mieć pewność, że pobrany plik jest prawdziwy, sprawdź go tak, jak opisuje odpowiedź „Jak sprawdzić pobrany plik?”.

<!-- shared-end -->
<!-- shared-start [windows, unsigned]: the text up to shared-end is the same in every project; change it only where all projects change together. -->

**Windows wyświetla „System Windows ochronił ten komputer”.**
Filtr SmartScreen nie zna jeszcze programu Mockup Director, więc ostrzega przed pierwszym uruchomieniem. Wybierz **Więcej informacji**, a potem **Uruchom mimo to**.

**Inteligentna kontrola aplikacji zablokowała Mockup Director.**
Inteligentna kontrola aplikacji (Smart App Control), włączona na niektórych komputerach z Windows 11, uruchamia tylko programy podpisane albo znane firmie Microsoft jako bezpieczne. Nie ma przycisku **Uruchom mimo to** ani wyjątku dla jednego programu, więc Mockup Director nie uruchomi się, dopóki jest włączona. Można ją wyłączyć w programie **Zabezpieczenia Windows**: otwórz **Kontrola aplikacji i przeglądarki**, a potem ustawienia inteligentnej kontroli aplikacji. Najnowsze aktualizacje systemu Windows pozwalają włączyć ją później z powrotem bez ponownej instalacji systemu. W starszym systemie Windows albo gdy system nie wysyła opcjonalnych danych diagnostycznych, ponowne włączenie wymaga zresetowania lub ponownej instalacji systemu, więc najpierw go zaktualizuj.

<!-- shared-end -->

**macOS nie chce otworzyć programu, bo Apple nie może go zweryfikować.**
Mac blokuje przy pierwszym otwarciu programy bez podpisu Apple Developer ID. Otwórz Mockup Director i zamknij komunikat, a potem otwórz **Ustawienia systemowe → Prywatność i ochrona**, przewiń w dół i obok informacji o programie Mockup Director kliknij **Otwórz mimo to**; potwierdź hasłem lub przez Touch ID. W systemie macOS 15 i nowszym nie działa już dawny sposób z poleceniem **Otwórz** z menu pod prawym przyciskiem myszy. Możesz też wpisać w Terminalu:

```bash
xattr -dr com.apple.quarantine "/Applications/Mockup Director.app"
```

<!-- shared-start [github, release]: the text up to shared-end is the same in every project; change it only where all projects change together. -->

**Jak sprawdzić pobrany plik?**
Opis każdego [wydania](https://github.com/Infinitinker/Mockup-Director/releases) zawiera sumę kontrolną SHA-256 każdego pliku. Aby się upewnić, że plik jest kompletny i niezmieniony, wyświetl jego sumę kontrolną i porównaj ją z tą listą. Sumę kontrolną pliku wyświetla polecenie:

<!-- shared-end -->
<!-- shared-start [windows, release]: the text up to shared-end is the same in every project; change it only where all projects change together. -->
- w systemie Windows, w programie PowerShell: `Get-FileHash <plik>`
<!-- shared-end -->
<!-- shared-start [macos, release]: the text up to shared-end is the same in every project; change it only where all projects change together. -->
- w systemie macOS, w Terminalu: `shasum -a 256 <plik>`
<!-- shared-end -->
<!-- shared-start [linux, release]: the text up to shared-end is the same in every project; change it only where all projects change together. -->
- w systemie Linux, w terminalu: `sha256sum <plik>`
<!-- shared-end -->
<!-- shared-start [github, release]: the text up to shared-end is the same in every project; change it only where all projects change together. -->

W [GitHub CLI](https://cli.github.com/) polecenie `gh attestation verify <plik> --repo Infinitinker/Mockup-Director` pokazuje też, że plik zbudował proces Release tego repozytorium.

<!-- shared-end -->

**Linux: AppImage się nie uruchamia albo wyświetla „No suitable fusermount binary found”.**
Brakuje FUSE: zainstaluj pakiet `fuse3` albo uruchom AppImage z opcją `--appimage-extract-and-run`.

**Linux: okno jest puste lub białe albo brakuje podglądu 3D.**
Na wielu systemach powoduje to sposób wyświetlania DMA-BUF w WebKitGTK, najczęściej z kartą NVIDIA i Waylandem, więc Mockup Director sam go wyłącza. Zostawia go włączony tylko wtedy, gdy w Twoim środowisku jest już ustawiona zmienna `WEBKIT_DISABLE_DMABUF_RENDERER`: jeśli ma wartość `0`, usuń ją. Jeśli okno nadal jest puste, zaktualizuj sterowniki karty graficznej.

**Program wyświetla „The 3D preview is not available: WebGL does not work on this computer”.**
Podgląd 3D nie działa, bo na tym komputerze nie działa WebGL. Zaktualizuj sterowniki karty graficznej i uruchom Mockup Director ponownie; na maszynie wirtualnej włącz akcelerację 3D.

**Format WebP lub MP4 jest wyszarzony.**
Silnik przeglądarki w Twoim systemie nie umie zapisać tego formatu: przeczytaj uwagę pod wyborem formatu i wybierz inny.

**Czy Mockup Director łączy się z internetem?**
Nie. Nie nawiązuje żadnych połączeń: nie ma kont, telemetrii ani sprawdzania aktualizacji, a Twoje projekty i grafika nigdy nie opuszczają Twojego komputera.

**Czy mogę używać mockupów komercyjnie?**
Tak. Wyrenderowane obrazy i animacje należą do Ciebie, a program nie zawiera cudzych szablonów, grafiki ani logo. Jeśli Twoja grafika potrzebuje logo, na przykład DVD Video, Blu-ray Disc lub Apple, dodaj je do niej samodzielnie, na warunkach właściciela.

**Gdzie są moje ustawienia i otwarte karty?**
Twoje wyglądy, otwarte karty i kilka ustawień interfejsu są w folderze `webview` w folderze danych programu o nazwie `Mockup Director`: w systemie Windows w `%LOCALAPPDATA%`, w systemie Linux w `~/.local/share`. macOS trzyma je w folderze nazwanym od identyfikatora programu, `~/Library/WebKit/io.github.infinitinker.mockupdirector`. Projekty są tam, gdzie zostały zapisane ich pliki `.mdproj`.

**Coś poszło nie tak. Czy jest dziennik?**
Tak: `mockup-director.log`, w systemie Windows w `%LOCALAPPDATA%\Mockup Director\logs`, w systemie macOS w `~/Library/Logs/Mockup Director`, w systemie Linux w `~/.local/state/Mockup Director/log`. Zapisuje błędy, a nigdy Twoją grafikę ani zawartość plików, ale mogą się w nim znaleźć nazwy Twoich plików i folderów: przeczytaj go, zanim dołączysz go do zgłoszenia błędu. Zajmuje najwyżej około 3 MB, a najstarsze wpisy są usuwane.

**Jak zaktualizować lub usunąć program?**
Aby zaktualizować, zainstaluj nowszą wersję na starej: w systemie Windows uruchom nowy instalator, w systemie macOS przeciągnij nowy program do folderu **Aplikacje**, w systemie Linux zainstaluj nowy pakiet albo podmień AppImage, a w wersji ZIP podmień jej folder. Twoje wyglądy i otwarte karty zostaną. Aby usunąć, odinstaluj Mockup Director jak każdy inny program (w systemie Windows w Ustawienia → Aplikacje). Folder danych i folder dziennika opisane powyżej wtedy zostają: aby usunąć wszystko, usuń je samodzielnie. Jeśli w systemie Windows program był zainstalowany tylko dla Ciebie, deinstalator zapyta, czy usunąć także te foldery.

**Którą mam wersję?**
Zatrzymaj wskaźnik myszy na napisie **Mockup Director** po lewej stronie paska narzędzi.

## Współtworzenie

Nowe modele, poprawki i pomysły są mile widziane: zobacz [CONTRIBUTING.md](CONTRIBUTING.md) (po angielsku).

<!-- shared-start [public]: the text up to shared-end is the same in every project; change it only where all projects change together. -->

Problem z bezpieczeństwem? Zgłoś go prywatnie, jak opisuje [SECURITY.md](SECURITY.md) (po angielsku).

Pozostała dokumentacja (po angielsku):

<!-- shared-end -->

- [docs/development.md](docs/development.md): budowanie i uruchamianie z kodu źródłowego, testy, gałęzie
- [docs/architecture.md](docs/architecture.md): jak program jest zbudowany i gdzie jest jego kod
- [docs/terms.md](docs/terms.md): jedna nazwa dla każdego pojęcia
- [docs/interface-texts.md](docs/interface-texts.md): jak pisane są teksty interfejsu
- [docs/first-model.md](docs/first-model.md): Twój pierwszy model krok po kroku, bez doświadczenia w programowaniu
- [docs/models.md](docs/models.md): dodawanie nowego modelu 3D, pełny opis
- [docs/releasing.md](docs/releasing.md): wersje, wydania i podpisywanie kodu
- [docs/licenses.md](docs/licenses.md): zasady dotyczące licencji zależności i informacje o licencjach innych twórców

## Wsparcie

Mockup Director jest darmowy, bez reklam i bez śledzenia. Jeśli oszczędza Ci czas, możesz postawić mi kawę:

<!-- shared-start [public]: the text up to shared-end is the same in every project; change it only where all projects change together. -->

<p>
  <a href="https://ko-fi.com/infinitinker"><img src="https://img.shields.io/badge/Ko--fi-support-FF5E5B?logo=kofi&logoColor=white" alt="Wsparcie na Ko-fi"></a>
  <a href="https://buycoffee.to/infinitinker"><img src="https://img.shields.io/badge/buycoffee.to-support-FFB400" alt="Wsparcie na buycoffee.to"></a>
</p>

Ko-fi przyjmuje karty i PayPal, a buycoffee.to BLIK i polskie przelewy.

<!-- shared-end -->

## Licencja

Copyright (c) 2026 Infinitinker. Mockup Director jest wolnym oprogramowaniem na licencji GNU General Public License w wersji 3 lub dowolnej nowszej (GPL-3.0-or-later): zobacz [LICENSE](LICENSE) (po angielsku). Wersja 0.1.0-beta.1 i wcześniejsze zostały wydane na licencji MIT i na niej pozostają. Zależności programu mają licencje z nią zgodne (MIT, Apache-2.0, BSD, ISC, Zlib, Unicode, MPL-2.0, LGPL); ich teksty są w pliku [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md) (po angielsku), dołączonym też do programu jako `THIRD-PARTY-NOTICES.txt` (zobacz [docs/licenses.md](docs/licenses.md), po angielsku). Każde wydanie udostępnia kod źródłowy programu oraz bibliotek na licencjach MPL, LGPL lub GPL jako `MockupDirector-<wersja>-sources.zip`. AppImage dla systemu Linux zawiera też biblioteki systemowe na licencji LGPL (GTK, WebKitGTK i ich zależności).

Mockup Director nie jest powiązany z producentami wyrobów ani z twórcami formatów, które przypominają jego modele; wszystkie znaki towarowe należą do ich właścicieli.
