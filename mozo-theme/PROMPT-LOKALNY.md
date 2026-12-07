# Zadanie: uruchom sklep MOZO STORE na Shopify z gotowym motywem

Działasz na moim komputerze (Windows). Mam gotowy własny motyw Shopify **MOZO** (plik `mozo-theme.zip`, dołączony
albo w repozytorium GitHub `zdanozdano/Jarvis`, gałąź `claude/festive-johnson-l6c0vt`, folder `mozo-theme/`).
Motyw jest sprawdzony: Shopify Theme Check 0 błędów, ścisły parser Liquid 0 błędów, wgrał się już raz do sklepu.
Nie przepisuj go od nowa – skonfiguruj sklep tak, żeby wyglądał i działał jak podgląd motywu.

## Sklep
- Adres: `1ugn6a-y2.myshopify.com` (potwierdź ze mną, zanim zaczniesz – mam kilka sklepów).
- Sklep jest nowy, chroniony hasłem (bez planu). To normalne.
- Mam aplikację w dev.shopify.com („claude projekt”) z uprawnieniami: write_products, write_inventory,
  write_content, write_online_store_navigation, write_legal_policies, write_themes (+ read_*).

## Jak masz pracować
1. **Motyw:** zainstaluj Shopify CLI (`npm i -g @shopify/cli`), zaloguj się przez przeglądarkę i wgraj motyw:
   `shopify theme push --path mozo-theme --store 1ugn6a-y2.myshopify.com --unpublished`.
   Przed `--publish` / opublikowaniem zapytaj mnie.
2. **Dane sklepu (produkty, strony, menu, regulaminy):** użyj Admin GraphQL API (wersja 2026-10).
   Token wygeneruj z Client ID i Client Secret mojej aplikacji (client credentials grant):
   `POST https://1ugn6a-y2.myshopify.com/admin/oauth/access_token` z
   `grant_type=client_credentials&client_id=…&client_secret=…`.
   Klucze i token trzymaj tylko w zmiennych środowiskowych / pliku `.env` dodanym do `.gitignore`.
   **Nigdy nie wypisuj ich w odpowiedziach, logach ani commitach.** Klucze wpiszę sam, gdy o nie poprosisz.
3. Przed każdą zmianą, której nie da się łatwo cofnąć (usuwanie, publikacja motywu, zmiana regulaminów), zapytaj.

## Co skonfigurować
1. **Produkty** – zapytaj mnie o listę (nazwa, cena, rozmiary, skład, ilość sztuk) i zdjęcia (pliki z mojego dysku).
   Dla każdego: opis po polsku (skład, gramatura, krój), opcja **Rozmiar** z wariantami, stan magazynowy > 0
   ze śledzeniem ilości, status Aktywny, kanał Sklep online, min. 2–3 zdjęcia (pierwsze główne).
   Tytuł SEO i meta opis z fraz z `mozo-theme/README.md` (sekcja SEO). Bez upychania słów kluczowych.
2. **Kolekcja** „Nowy drop” (ręczna lub automatyczna) z produktami dropu.
3. **Strony** (Sklep online → Strony) z przypisanym szablonem motywu:
   `faq` → `page.faq`, `kontakt` → `page.contact`, `odstapienie-od-umowy` → `page.odstapienie`,
   `reklamacje` → `page.reklamacja`, `polityka-cookies` → `page`, `tabela-rozmiarow` → `page`.
   Treści weź ze szkiców w `docs/legal/`.
4. **Menu główne** (`main-menu`): Nowy drop, Bluzy, Longsleeve, Spodnie, FAQ – linki do kolekcji/stron, które istnieją.
5. **Regulaminy** (Ustawienia → Zasady): wstaw szkice z `docs/legal/` (regulamin, prywatność, zwroty, wysyłka).
   **Nie wymyślaj danych firmy** (nazwa, adres, NIP, REGON, e-mail) – zapytaj mnie. Pola `[UZUPEŁNIJ]`,
   których nie znam, zostaw i wypisz mi je na końcu. To szkice – nie deklaruj zgodności prawnej.
6. **Ustawienia motywu** (plik `config/settings_data.json` w motywie lub edytor): dane firmy, e-mail, Instagram,
   próg darmowej dostawy (taki sam jak w Ustawienia → Wysyłka), na stronie głównej data dropu w sekcji
   „Odliczanie do dropu” (format `2026-12-20T20:00:00+01:00`) i zdjęcia w sekcji Hero.
7. **Wysyłka i płatności** – tych nie konfigurujesz przez API. Podaj mi krótką instrukcję kliknięć
   (stawki InPost/kurier dla Polski, operator płatności z BLIK, tryb testowy płatności).

## Zasady
- Nie twórz fałszywych opinii, liczników „ktoś właśnie kupił” ani nieprawdziwych obietnic (np. darmowej dostawy, której nie ma w ustawieniach).
- Intro motywu zostaw (raz na wizytę, tylko strona główna). Nie zmieniaj kodu motywu bez potrzeby;
  jeśli zmieniasz, przepuść go przez `shopify theme check` i nie zostawiaj błędów.

## Na koniec
1. Sprawdź w przeglądarce (podgląd motywu) stronę główną, produkt, koszyk i stopkę.
2. Daj mi raport:
   - co zrobione,
   - czego nie dało się zrobić i dlaczego,
   - listę danych, które muszę uzupełnić,
   - listę testów do kliknięcia ręcznie: zamówienie testowe, rejestracja, formularze, baner cookies.
