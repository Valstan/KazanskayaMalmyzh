# SESSION_LOG — летопись прошлых сессий

История проекта по сессиям. Основной рабочий файл — [`SESSION_HANDOFF.md`](SESSION_HANDOFF.md):
там состояние проды, следующий шаг и блокеры. Этот файл — **только архив**, его читают
по необходимости, а не на каждом старте.

Файл разделён 30.09 по решению владельца D-097 (ADR-0013: локальный реестр больше 50 КБ
раскладывается на «индекс + файл на запись»). До этого `SESSION_HANDOFF.md` весил 58.7 КБ,
из них **80% — эта история**, а живой части было 11.5 КБ. Читать 47 КБ прошедшего на каждом
старте было бессмысленно дорого: агент грузил в контекст то, что уже не влияет на решение.

## Порядок и что где искать

- **Состояние проды, следующий шаг, блокеры, последняя сессия** → `SESSION_HANDOFF.md`.
- **Как что делалось раньше** → здесь, по номеру сессии.
- **Отложенные хвосты** → [`PENDING_FOLLOWUPS.md`](PENDING_FOLLOWUPS.md).
- **Процедуры доступа к боксу и проверки прода** → [`BOX_ACCESS.md`](BOX_ACCESS.md).

---

> **Это индекс** (ADR-0013 §1): одна строка на запись, тело — в куске. Файл разложен
> 07.12 по решению владельца D-265 (потолки файлов памяти): тела записей — в `session-log/`.

## Сессии — индекс (тела в кусках `session-log/`)

- **Сессия 76 (2026-12-10) — промт КАРМАНА #0: безопасное обслуживание — «задано ли значение» проверялось не по факту: предел `0` терялся при чтении опубликованного, пустой адрес источника считался адресом, а правило безопасности URL было применено к одной ссылке из двух** → [session-log/session-76.md](session-log/session-76.md)
- **Сессия 75 (2026-12-10) — промт КАРМАНА #0: безопасное обслуживание — источник фотографии: форма, подпись и показ в разных местах, а сторож знал одну форму (две живые копии прошли молча)** → [session-log/session-75.md](session-log/session-75.md)
- **Сессия 74 (2026-12-09) — промт КАРМАНА #1459: безопасное обслуживание — три границы, где правило проверяли не полностью (освобождение соединения у клиента ЕСА, вложенный снимок в тексте, откат строки подписчика)** → [session-log/session-74.md](session-log/session-74.md)
- **Сессия 73 (2026-12-09) — нить раунда #1448, сверка состояния и находка раунда, которая осталась незаписанной** → [session-log/session-73.md](session-log/session-73.md)
- **Сессия 72 (2026-12-09) — промт КАРМАНА #1448** → [session-log/session-72.md](session-log/session-72.md)
- **Сессия 71 (2026-12-09) — нить раунда #1432, поправка находки и закрытие** → [session-log/session-71.md](session-log/session-71.md)
- **Сессия 70 (2026-12-09) — нить раунда #1414, продолжение и закрытие** → [session-log/session-70.md](session-log/session-70.md)
- **Сессия 69 (2026-12-08) — промт КАРМАНА #1414** → [session-log/session-69.md](session-log/session-69.md)
- **Сессия 68 (2026-12-07) — промт КАРМАНА #1479** → [session-log/session-68.md](session-log/session-68.md)
- **Сессия 67 (2026-12-07) — промт КАРМАНА #1459** → [session-log/session-67.md](session-log/session-67.md)
- **Сессия 66 (2026-12-07) — промт КАРМАНА #1454** → [session-log/session-66.md](session-log/session-66.md)
- **Сессия 65 (2026-12-07) — промт КАРМАНА #1448** → [session-log/session-65.md](session-log/session-65.md)
- **Сессия 64 (2026-12-07) — промт КАРМАНА #1432** → [session-log/session-64.md](session-log/session-64.md)
- **Сессия 63 (2026-12-07) — промт КАРМАНА #1419** → [session-log/session-63.md](session-log/session-63.md)
- **Сессия 62 (2026-12-06) — промт КАРМАНА #1419** → [session-log/session-62.md](session-log/session-62.md)
- **Сессия 61 (2026-12-06) — промт КАРМАНА #1411** → [session-log/session-61.md](session-log/session-61.md)
- **Сессия 60 (2026-12-05) — промт КАРМАНА #1397** → [session-log/session-60.md](session-log/session-60.md)
- **Сессия 59 (2026-12-05) — промт КАРМАНА #1385** → [session-log/session-59.md](session-log/session-59.md)
- **Сессия 58 (2026-12-05) — промт КАРМАНА #1372** → [session-log/session-58.md](session-log/session-58.md)
- **Сессия 57 (2026-12-05) — промт КАРМАНА #1357** → [session-log/session-57.md](session-log/session-57.md)
- **Сессия 56 (2026-12-05) — промт КАРМАНА #1334** → [session-log/session-56.md](session-log/session-56.md)
- **Сессия 55 (2026-12-05) — промт КАРМАНА #1307** → [session-log/session-55.md](session-log/session-55.md)
- **Сессия 54 (2026-12-05) — промт КАРМАНА #1292** → [session-log/session-54.md](session-log/session-54.md)
- **Сессия 53 (2026-12-05) — промт КАРМАНА #1279** → [session-log/session-53.md](session-log/session-53.md)
- **Сессия 52 (2026-12-05) — промт КАРМАНА #1239** → [session-log/session-52.md](session-log/session-52.md)
- **Сессия 51 (2026-12-04) — промт КАРМАНА #1232** → [session-log/session-51.md](session-log/session-51.md)
- **Сессия 50 (2026-12-04)** → [session-log/session-50.md](session-log/session-50.md)
- **Сессия 49 (2026-12-04) — промт КАРМАНА #1211** → [session-log/session-49.md](session-log/session-49.md)
- **Сессия 48 (2026-12-04) — промт КАРМАНА #1188** → [session-log/session-48.md](session-log/session-48.md)
- **Сессия 47 (2026-12-04) — промт КАРМАНА #1173** → [session-log/session-47.md](session-log/session-47.md)
- **Сессия 46 (2026-12-04) — промт КАРМАНА #1161** → [session-log/session-46.md](session-log/session-46.md)
- **Сессия 45 (2026-12-04) — промт КАРМАНА #1145** → [session-log/session-45.md](session-log/session-45.md)
- **Сессия 44 (2026-12-04) — промт КАРМАНА #1129** → [session-log/session-44.md](session-log/session-44.md)
- **Сессия 43 (2026-12-03) — промт КАРМАНА #1111** → [session-log/session-43.md](session-log/session-43.md)
- **Сессия 42 (2026-12-03) — промт КАРМАНА #1081** → [session-log/session-42.md](session-log/session-42.md)
- **Сессия 41 (2026-12-03) — промт КАРМАНА #1036** → [session-log/session-41.md](session-log/session-41.md)
- **Сессия 41 — подробнее (промт КАРМАНА #1036)** → [session-log/session-41-2.md](session-log/session-41-2.md)
- **Сессия 40 (2026-12-03) — промт КАРМАНА #979** → [session-log/session-40.md](session-log/session-40.md)
- **Сессия 40 — подробнее (промт КАРМАНА #979)** → [session-log/session-40-2.md](session-log/session-40-2.md)
- **Сессия 39 (2026-12-03) — промт КАРМАНА #935** → [session-log/session-39.md](session-log/session-39.md)
- **Сессия 39 — подробнее (промт КАРМАНА #935)** → [session-log/session-39-2.md](session-log/session-39-2.md)
- **Сессия 38 (2026-12-03) — промт КАРМАНА #920** → [session-log/session-38.md](session-log/session-38.md)
- **Сессия 38 — подробнее (промт КАРМАНА #920)** → [session-log/session-38-2.md](session-log/session-38-2.md)
- **Сессия 37 (2026-12-02) — промт КАРМАНА #905** → [session-log/session-37.md](session-log/session-37.md)
- **Сессия 37 — подробнее (промт КАРМАНА #905)** → [session-log/session-37-2.md](session-log/session-37-2.md)
- **Сессия 36 (2026-12-02) — промт КАРМАНА #887** → [session-log/session-36.md](session-log/session-36.md)
- **Сессия 36 — подробнее (промт КАРМАНА #887)** → [session-log/session-36-2.md](session-log/session-36-2.md)
- **Сессия 35 (2026-12-02) — промт КАРМАНА #832** → [session-log/session-35.md](session-log/session-35.md)
- **Сессия 35 — подробнее (промт КАРМАНА #832)** → [session-log/session-35-2.md](session-log/session-35-2.md)
- **Сессия 34 (2026-12-02) — промт КАРМАНА #549** → [session-log/session-34.md](session-log/session-34.md)
- **Сессия 34 — подробнее (промт КАРМАНА #549)** → [session-log/session-34-2.md](session-log/session-34-2.md)
- **Сессия 33 (2026-12-02) — промт КАРМАНА #538** → [session-log/session-33.md](session-log/session-33.md)
- **Сессия 33 — подробнее (промт КАРМАНА #538)** → [session-log/session-33-2.md](session-log/session-33-2.md)
- **Сессия 32 (2026-12-01) — промт КАРМАНА #524** → [session-log/session-32.md](session-log/session-32.md)
- **Сессия 32 — подробнее (промт КАРМАНА #524)** → [session-log/session-32-2.md](session-log/session-32-2.md)
- **Сессия 31 (2026-12-01) — промт КАРМАНА #507** → [session-log/session-31.md](session-log/session-31.md)
- **Сессия 31 — подробнее (промт КАРМАНА #507)** → [session-log/session-31-2.md](session-log/session-31-2.md)
- **Сессия 30 — подробнее (промт КАРМАНА #498)** → [session-log/session-30.md](session-log/session-30.md)
- **🧠 Сессия 30 (2026-12-01): безопасное обслуживание (промт КАРМАНА #498)** → [session-log/session-30-2.md](session-log/session-30-2.md)
- **🧠 Сессия 29 (2026-12-01): безопасное обслуживание (промт КАРМАНА #480)** → [session-log/session-29.md](session-log/session-29.md)
- **Сессия 28 (2026-12-01) — промт КАРМАНА #462** → [session-log/session-28.md](session-log/session-28.md)
- **🧠 Сессия 28 (2026-12-01): безопасное обслуживание (промт КАРМАНА #462)** → [session-log/session-28-2.md](session-log/session-28-2.md)
- **Сессия 27 — подробнее (промт КАРМАНА #425)** → [session-log/session-27.md](session-log/session-27.md)
- **🧠 Сессия 27 (2026-12-01): безопасное обслуживание (промт КАРМАНА #425)** → [session-log/session-27-2.md](session-log/session-27-2.md)
- **🧠 Сессия 26 (2026-12-01): безопасное обслуживание (промт КАРМАНА #338)** → [session-log/session-26.md](session-log/session-26.md)
- **🧠 Сессия 25 (2026-11-30): система мозга проекта — заведена** → [session-log/session-25.md](session-log/session-25.md)
- **Сделано в сессии 24 (2026-11-06)** → [session-log/session-24.md](session-log/session-24.md)
- **Сделано в сессии 22 (2026-10-09, продолжение)** → [session-log/session-22.md](session-log/session-22.md)
- **Сделано в сессии 21 (2026-10-09)** → [session-log/session-21.md](session-log/session-21.md)
- **Сделано в сессии 20 (2026-10-08)** → [session-log/session-20.md](session-log/session-20.md)
- **Сделано в сессии 19 (2026-10-08)** → [session-log/session-19.md](session-log/session-19.md)
- **Сделано в сессии 18 (2026-10-07)** → [session-log/session-18.md](session-log/session-18.md)
- **Сделано в сессии 17 (2026-10-04)** → [session-log/session-17.md](session-log/session-17.md)
- **Сделано в сессии 16 (2026-09-30)** → [session-log/session-16.md](session-log/session-16.md)
- **Ноу-хау сессии 16** → [session-log/session-16-2.md](session-log/session-16-2.md)
- **Сделано в сессии 15 (2026-09-15, PR #69–#86)** → [session-log/session-15.md](session-log/session-15.md)
- **Ноу-хау сессии 15** → [session-log/session-15-2.md](session-log/session-15-2.md)
- **Сделано в сессии 14 (2026-09-04, PR #67, кода сайта не трогали)** → [session-log/session-14.md](session-log/session-14.md)
- **Ноу-хау сессии 14** → [session-log/session-14-2.md](session-log/session-14-2.md)
- **Сделано в сессии 13 (2026-09-03, PR #57 и #58, деплой зелёный)** → [session-log/session-13.md](session-log/session-13.md)
- **Ноу-хау сессии 13** → [session-log/session-13-2.md](session-log/session-13-2.md)
- **Сделано в сессии 12, часть вторая (2026-09-02, PR #53 и #54, деплои зелёные, смоук с бокса пройден)** → [session-log/session-12.md](session-log/session-12.md)
- **Ноу-хау сессии 12, часть вторая** → [session-log/session-12-2.md](session-log/session-12-2.md)
- **Сделано в сессии 12 (2026-09-02, PR #51, деплой зелёный, смоук с бокса пройден)** → [session-log/session-12-3.md](session-log/session-12-3.md)
- **Ноу-хау сессии 12** → [session-log/session-12-4.md](session-log/session-12-4.md)
- **Состояние на момент сессии 11 (описано здесь для истории; актуальное — в SESSION_HANDOFF)** → [session-log/session-11.md](session-log/session-11.md)
- **Сделано в сессии 11 (2026-08-03)** → [session-log/session-11-2.md](session-log/session-11-2.md)
- **Сделано в сессии 10 (2026-08-03)** → [session-log/session-10.md](session-log/session-10.md)
- **Сделано в сессии 9 (2026-07-30, PR #44)** → [session-log/session-09.md](session-log/session-09.md)
- **Сделано в сессии 9, часть вторая (PR #45 + настройки репо)** → [session-log/session-09-2.md](session-log/session-09-2.md)
- **Ноу-хау сессии 9** → [session-log/session-09-3.md](session-log/session-09-3.md)
- **Сделано в сессии 8 (25.07.2026)** → [session-log/session-08.md](session-log/session-08.md)
- **Ноу-хау сессии 8** → [session-log/session-08-2.md](session-log/session-08-2.md)
- **Сделано в сессии 7 (PR #37, деплой зелёный)** → [session-log/session-07.md](session-log/session-07.md)
- **Сделано в сессии 6 (PR смержен, деплой зелёный, smoke пройден)** → [session-log/session-06.md](session-log/session-06.md)
- **Сделано в сессии 5 (PR смержен, деплой зелёный, смоук пройден)** → [session-log/session-05.md](session-log/session-05.md)
- **Сделано в сессии 4 (все PR смержены, деплои зелёные, смоук с бокса пройден)** → [session-log/session-04.md](session-log/session-04.md)

## Темы и разделы (тела в кусках `session-log/`)

- **Ноу-хау сессии** → [session-log/tema-nou-hau-sessii.md](session-log/tema-nou-hau-sessii.md)
- **⚠️ Праздник 25.07.2026 ОТМЕНЁН** → [session-log/tema-prazdnik-25-07-2026-otmenen.md](session-log/tema-prazdnik-25-07-2026-otmenen.md)
- **🤖 Пилот единого профиля жителя — ПРИНЯТ (приёмка пройдена 07.11)** → [session-log/tema-pilot-edinogo-profilya-zhitelya-prinyat-priemka.md](session-log/tema-pilot-edinogo-profilya-zhitelya-prinyat-priemka.md)
- **✅ Блокер снят 06.11: доступ по SSH к боксу работает** → [session-log/tema-bloker-snyat-06-11-dostup-po-ssh-k-boksu-rabotaet.md](session-log/tema-bloker-snyat-06-11-dostup-po-ssh-k-boksu-rabotaet.md)
- **Прод (выкат 01.12 после промта КАРМАНА #338 — прогон `deploy-prod.yml` зелёный; ручной смоук — за владельцем)** → [session-log/tema-prod-vykat-01-12-posle-promta-karmana-338-progon.md](session-log/tema-prod-vykat-01-12-posle-promta-karmana-338-progon.md)
- **Сроки, названные в письмах (правило #152)** → [session-log/tema-sroki-nazvannye-v-pismah-pravilo-152.md](session-log/tema-sroki-nazvannye-v-pismah-pravilo-152.md)
- **Что в очереди** → [session-log/tema-chto-v-ocheredi.md](session-log/tema-chto-v-ocheredi.md)
- **Правила работы, которые легко нарушить** → [session-log/tema-pravila-raboty-kotorye-legko-narushit.md](session-log/tema-pravila-raboty-kotorye-legko-narushit.md)
- **Блокеры (owner)** → [session-log/tema-blokery-owner.md](session-log/tema-blokery-owner.md)
