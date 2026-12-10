# COMPLETED — журнал выполненного

**Что это.** Журнал выполненного: закрытые хвосты раундов — что было сделано, чем закрыто,
где лежит доказательство. Потолок — **300 КБ** (решение владельца 30.11, D-265); раскладка
«индекс + куски» (ADR-0013 §1, §4) держит сам файл на уровне индекса — тела записей — в
`completed/`.

**Открытые хвосты** — в [`PENDING_FOLLOWUPS.md`](PENDING_FOLLOWUPS.md) (индекс; тела — в
`pending/`).

**Правило:** запись переезжает сюда, когда хвост закрыт; из `PENDING_FOLLOWUPS.md` она не
выпиливается — там остаётся строка индекса со ссылкой сюда.

## Закрытые хвосты (63)

- [x] **Чтение опубликованного с пределом `0` возвращало предел Payload по умолчанию (10): проверка предела была сделана на истинность, а не на «задан ли» (2026-12-09, раунд #1459, находка при разведке).** — закрыто 10.12 → [completed/limit-zero-v-chitke-opublikovannogo-otvergaetsya.md](completed/limit-zero-v-chitke-opublikovannogo-otvergaetsya.md)

- [x] **Grant id=16 (ESA_CLIENT_SECRET_KAZANSKAYA) — ACCEPT исполнен 09.10; env-шаг ждёт формы чтения значения (2026-10-04).** — закрыто 09.12 → [completed/grant-id-16-esa-client-secret-kazanskaya-accept.md](completed/grant-id-16-esa-client-secret-kazanskaya-accept.md)
- [x] **Security-обновление по итогам аудита: `next` 16.3.5 → 16.4.1+, `sharp` → 0.35.5 (2026-11-06).** — закрыто 09.12 → [completed/security-obnovlenie-po-itogam-audita-next-16-3-5-16.md](completed/security-obnovlenie-po-itogam-audita-next-16-3-5-16.md)
- [x] **Три строки без ответа (эскалация 05.11) (2026-11-06).** — закрыто 09.12 → [completed/tri-stroki-bez-otveta-eskalaciya-05-11.md](completed/tri-stroki-bez-otveta-eskalaciya-05-11.md)

- [x] **Правило разбора даты было одно — а карта сайта разбирала даты ПО-СВОЕМУ; и форма события афиши была объявлена в ТРЁХ модулях (2026-12-06, раунд #1411).** — закрыто 06.12 → [completed/pravilo-razbora-daty-bylo-odno-a-karta-sayta.md](completed/pravilo-razbora-daty-bylo-odno-a-karta-sayta.md)
- [x] **Ещё один разбор даты мимо общего правила: `lib/seo.ts` → `nextDay` (2026-12-06, раунд #1411, находка при замере).** — закрыто 06.12 → [completed/esche-odin-razbor-daty-mimo-obschego-pravila-lib.md](completed/esche-odin-razbor-daty-mimo-obschego-pravila-lib.md)
- [x] **Правило «принимаемая дата — это календарная дата» стояло ТОЛЬКО на одной форме записи, а разбор JavaScript умеет ПЕРЕКАТЫВАТЬ дату через конец месяца (2026-12-05, раунд #1397).** — закрыто 05.12 → [completed/pravilo-prinimaemaya-data-eto-kalendarnaya-data.md](completed/pravilo-prinimaemaya-data-eto-kalendarnaya-data.md)
- [x] **Правило «у правила — один путь импорта» проверялось на две формы переэкспорта из трёх, а у половины владельцев сторожа не было вовсе (2026-12-05, раунд #1385).** — закрыто 05.12 → [completed/pravilo-u-pravila-odin-put-importa-proveryalos-na.md](completed/pravilo-u-pravila-odin-put-importa-proveryalos-na.md)
- [x] **Правило «в коллекции поле не объявляется руками» было написано шестью копиями, и каждая знала одну форму — ложный зелёный (2026-12-05, раунд #1357).** — закрыто 05.12 → [completed/pravilo-v-kollekcii-pole-ne-obyavlyaetsya-rukami.md](completed/pravilo-v-kollekcii-pole-ne-obyavlyaetsya-rukami.md)
- [x] **У правила проверки было НЕСКОЛЬКО форм, а сторож знал одну — ложный зелёный (2026-12-05, раунд #1334).** — закрыто 05.12 → [completed/u-pravila-proverki-bylo-neskolko-form-a-storozh.md](completed/u-pravila-proverki-bylo-neskolko-form-a-storozh.md)
- [x] **Правило «опубликован» жило в трёх формах, а сторож знал одну — зелёный отчёт при красном факте (2026-12-05, раунд #1307).** — закрыто 05.12 → [completed/pravilo-opublikovan-zhilo-v-treh-formah-a-storozh.md](completed/pravilo-opublikovan-zhilo-v-treh-formah-a-storozh.md)
- [x] **Сторож ловил не факт, а одно написание — три дыры (2026-12-05, раунд #1292).** → [completed/storozh-lovil-ne-fakt-a-odno-napisanie-tri-dyry.md](completed/storozh-lovil-ne-fakt-a-odno-napisanie-tri-dyry.md)
- [x] **Правило «как адресоваться материалу» было написано дважды, и копии разошлись (2026-12-05, раунд #1279).** — закрыто 05.12 → [completed/pravilo-kak-adresovatsya-materialu-bylo-napisano.md](completed/pravilo-kak-adresovatsya-materialu-bylo-napisano.md)
- [x] **Ключ идемпотентности приёмника (`posts.source.vkPostId`) и ссылка на оригинал (`posts.source.sourceUrl`) — имена полей по-прежнему написаны руками (2026-12-04, раунд #1232).** — закрыто 05.12 → [completed/klyuch-idempotentnosti-priemnika-posts-source.md](completed/klyuch-idempotentnosti-priemnika-posts-source.md)
- [x] **Имена остальных серверных полей `visitor-facts` — тот же класс, что закрыт для идентификатора ЕСА, но с общим модулем (2026-12-04, раунд #1211).** — закрыто 04.12 → [completed/imena-ostalnyh-servernyh-poley-visitor-facts-tot.md](completed/imena-ostalnyh-servernyh-poley-visitor-facts-tot.md)
- [x] **HTTPS решён** → [completed/https-reshen.md](completed/https-reshen.md)
- [x] **[x] TLS (Let's Encrypt) — выпущен 2026-07-12 (certbot --nginx, авто-продление стандартным…** → [completed/x-tls-let-s-encrypt-vypuschen-2026-07-12-certbot.md](completed/x-tls-let-s-encrypt-vypuschen-2026-07-12-certbot.md)
- [x] **[x] KARMAN-зеркало (ADR-0006) — комната `kazanskayamalmyzh` (id=11), rw-токен, 6…** → [completed/x-karman-zerkalo-adr-0006-komnata-kazanskayamalmyzh.md](completed/x-karman-zerkalo-adr-0006-komnata-kazanskayamalmyzh.md)
- [x] **[x] Первый админ Payload создан (креды в KARMAN: PAYLOAD_ADMIN_EMAIL/PASSWORD).** → [completed/x-pervyy-admin-payload-sozdan-kredy-v-karman.md](completed/x-pervyy-admin-payload-sozdan-kredy-v-karman.md)
- [x] **[x] Праздничное оформление (PR #9): орнаментальные шрифты, фото-шапки, 8 свободных фото…** → [completed/x-prazdnichnoe-oformlenie-pr-9-ornamentalnye.md](completed/x-prazdnichnoe-oformlenie-pr-9-ornamentalnye.md)
- [x] **[x] ВК-харвест через SARAFAN — ключ работает, фото заменены фотоархивом владельца (PR…** → [completed/x-vk-harvest-cherez-sarafan-klyuch-rabotaet-foto.md](completed/x-vk-harvest-cherez-sarafan-klyuch-rabotaet-foto.md)
- [x] **[x] Логотип праздника — официальный PNG от владельца в шапке/подвале/favicon (PR #12).** → [completed/x-logotip-prazdnika-oficialnyy-png-ot-vladelca-v.md](completed/x-logotip-prazdnika-oficialnyy-png-ot-vladelca-v.md)
- [x] **Афиша-2026 занесена в Events** → [completed/afisha-2026-zanesena-v-events.md](completed/afisha-2026-zanesena-v-events.md)
- [x] **[x] Темы карнавала 2022–2024 добавлены в YEAR_THEMES (харвест ВК через SARAFAN,…** → [completed/x-temy-karnavala-2022-2024-dobavleny-v-year-themes.md](completed/x-temy-karnavala-2022-2024-dobavleny-v-year-themes.md)
- [x] **[x] /llms.txt (route), Яндекс.Метрика-заготовка (`NEXT_PUBLIC_YM_ID`, компонент Metrika)…** → [completed/x-llms-txt-route-yandeks-metrika-zagotovka-next.md](completed/x-llms-txt-route-yandeks-metrika-zagotovka-next.md)
- [x] **[x] Capacity-probe #061 (2026-07-16): 493/1536 МБ занято, 1042 МБ доступно, оба юнита…** → [completed/x-capacity-probe-061-2026-07-16-493-1536-mb-zanyato.md](completed/x-capacity-probe-061-2026-07-16-493-1536-mb-zanyato.md)
- [x] **[x] pageDecor R7 — афиша-постер на /program с атрибуцией (PR #18, 2026-07-16).** → [completed/x-pagedecor-r7-afisha-poster-na-program-s.md](completed/x-pagedecor-r7-afisha-poster-na-program-s.md)
- [x] **[x] M3-минимум: live-режим /program (баннер «Сейчас идёт/Далее», окно ±36 ч; PR #19,…** → [completed/x-m3-minimum-live-rezhim-program-banner-seychas.md](completed/x-m3-minimum-live-rezhim-program-banner-seychas.md)
- [x] **[x] Летопись /years: карточки + 13 страниц годов с фото из ВК-харвеста (PR #20,…** → [completed/x-letopis-years-kartochki-13-stranic-godov-s-foto.md](completed/x-letopis-years-kartochki-13-stranic-godov-s-foto.md)
- [x] **Счётчик Метрики** → [completed/schetchik-metriki.md](completed/schetchik-metriki.md)
- [x] **Счётчик LiveInternet** → [completed/schetchik-liveinternet.md](completed/schetchik-liveinternet.md)
- [x] **Страница `/privacy`** → [completed/stranica-privacy.md](completed/stranica-privacy.md)
- [x] **Красный прогон шага «On failure — состояние юнита»** → [completed/krasnyy-progon-shaga-on-failure-sostoyanie-yunita.md](completed/krasnyy-progon-shaga-on-failure-sostoyanie-yunita.md)
- [x] **Payload 3.90.1 и колонка `reset_password_requested_at`** → [completed/payload-3-90-1-i-kolonka-reset-password-requested-at.md](completed/payload-3-90-1-i-kolonka-reset-password-requested-at.md)
- [x] **Пять строк D-096 и три строки D-097** → [completed/pyat-strok-d-096-i-tri-stroki-d-097.md](completed/pyat-strok-d-096-i-tri-stroki-d-097.md)
- [x] **Строка «комната КАРМАНа» в каноне (D-102)** → [completed/stroka-komnata-karmana-v-kanone-d-102.md](completed/stroka-komnata-karmana-v-kanone-d-102.md)
- [x] **G231 сравнивал сырой slug — причина ложного срабатывания найдена и исправлена (PR #127)** → [completed/g231-sravnival-syroy-slug-prichina-lozhnogo.md](completed/g231-sravnival-syroy-slug-prichina-lozhnogo.md)
- [x] **Схема коллекции `visitor-facts` на проде: миграция применена, G231 зелёный** → [completed/shema-kollekcii-visitor-facts-na-prode-migraciya.md](completed/shema-kollekcii-visitor-facts-na-prode-migraciya.md)
- [x] **Приёмка пилота D-178 — только за владельцем** — закрыто 07.11 → [completed/priemka-pilota-d-178-tolko-za-vladelcem.md](completed/priemka-pilota-d-178-tolko-za-vladelcem.md)
- [x] **Локальный PostgreSQL для смоука: роль и база `kazanskaya` заведены** → [completed/lokalnyy-postgresql-dlya-smouka-rol-i-baza.md](completed/lokalnyy-postgresql-dlya-smouka-rol-i-baza.md)
- [x] **Bind порта приложения на loopback — проверить нечем без бокса** — закрыто 07.11 → [completed/bind-porta-prilozheniya-na-loopback-proverit-nechem.md](completed/bind-porta-prilozheniya-na-loopback-proverit-nechem.md)
- [x] **Идемпотентность grant'а в деплое не обеспечена** — закрыто 07.11 → [completed/idempotentnost-grant-a-v-deploe-ne-obespechena.md](completed/idempotentnost-grant-a-v-deploe-ne-obespechena.md)
- [x] **Две строки Сарафану** → [completed/dve-stroki-sarafanu.md](completed/dve-stroki-sarafanu.md)
- [x] **Страница «О нас / Контакты» с фактами в тексте** → [completed/stranica-o-nas-kontakty-s-faktami-v-tekste.md](completed/stranica-o-nas-kontakty-s-faktami-v-tekste.md)
- [x] **Восстановление пароля по почте работает** → [completed/vosstanovlenie-parolya-po-pochte-rabotaet.md](completed/vosstanovlenie-parolya-po-pochte-rabotaet.md)
- [x] **Карта праздника без схемы оргкомитета** → [completed/karta-prazdnika-bez-shemy-orgkomiteta.md](completed/karta-prazdnika-bez-shemy-orgkomiteta.md)
- [x] **[x] SEO/GEO-пакет #051 — ревизия после афиши сделана (2026-07-17, PR #24): общий билдер…** → [completed/x-seo-geo-paket-051-reviziya-posle-afishi-sdelana.md](completed/x-seo-geo-paket-051-reviziya-posle-afishi-sdelana.md)
- [x] **Редизайн — тема «Ярмарочный лубок»** → [completed/redizayn-tema-yarmarochnyy-lubok.md](completed/redizayn-tema-yarmarochnyy-lubok.md)
- [x] **Re-probe бокса с ТРЕМЯ жильцами** → [completed/re-probe-boksa-s-tremya-zhilcami.md](completed/re-probe-boksa-s-tremya-zhilcami.md)
- [x] **Праздник 25.07.2026 отменён** → [completed/prazdnik-25-07-2026-otmenen.md](completed/prazdnik-25-07-2026-otmenen.md)
- [x] **Вернуть праздник, когда назовут новую дату** → [completed/vernut-prazdnik-kogda-nazovut-novuyu-datu.md](completed/vernut-prazdnik-kogda-nazovut-novuyu-datu.md)
- [x] **Пустой пререндер G203** → [completed/pustoy-prerender-g203.md](completed/pustoy-prerender-g203.md)
- [x] **Ревизия гейтов #104** → [completed/reviziya-geytov-104.md](completed/reviziya-geytov-104.md)
- [x] **Required status checks на `main` включены** → [completed/required-status-checks-na-main-vklyucheny.md](completed/required-status-checks-na-main-vklyucheny.md)
- [x] **Красный прогон для `pnpm build` и Assemble bundle** → [completed/krasnyy-progon-dlya-pnpm-build-i-assemble-bundle.md](completed/krasnyy-progon-dlya-pnpm-build-i-assemble-bundle.md)
- [x] **Тесты, скан секретов и проверка CSS заведены** → [completed/testy-skan-sekretov-i-proverka-css-zavedeny.md](completed/testy-skan-sekretov-i-proverka-css-zavedeny.md)
- [x] **Пиктограммы площадок + галерея историями** → [completed/piktogrammy-ploschadok-galereya-istoriyami.md](completed/piktogrammy-ploschadok-galereya-istoriyami.md)
- [x] **Порядок событий внутри площадки** → [completed/poryadok-sobytiy-vnutri-ploschadki.md](completed/poryadok-sobytiy-vnutri-ploschadki.md)
- [x] **G231 — дрейф-проба схемы блокировок** → [completed/g231-dreyf-proba-shemy-blokirovok.md](completed/g231-dreyf-proba-shemy-blokirovok.md)
- [x] **Сессионная cookie переведена на `__Host-`** → [completed/sessionnaya-cookie-perevedena-na-host.md](completed/sessionnaya-cookie-perevedena-na-host.md)
- [x] **`pipefail` + `grep -q` врал в обоих гейтах деплоя** → [completed/pipefail-grep-q-vral-v-oboih-geytah-deploya.md](completed/pipefail-grep-q-vral-v-oboih-geytah-deploya.md)
- [x] **Три долга CI и приёмника закрыты** → [completed/tri-dolga-ci-i-priemnika-zakryty.md](completed/tri-dolga-ci-i-priemnika-zakryty.md)
- [x] **Диета файлов памяти — потолки от владельца (30.11), файлы не переложены** → [completed/dieta-faylov-pamyati-potolki-ot-vladelca-30-11.md](completed/dieta-faylov-pamyati-potolki-ot-vladelca-30-11.md)
