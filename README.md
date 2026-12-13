# ТракДеталь — веб-сервис интернет-магазина автозапчастей для грузовых автомобилей

Учебная практика по МДК «Инструментальные средства разработки программного обеспечения», тема 26.
Автор: Хакана Александр Андреевич, группа ИСП41.

Сервис позволяет искать запчасти по названию, артикулу и OEM-номеру, подбирать их по марке, модели,
году выпуска и VIN-коду грузовика, вести каталог, контролировать складские остатки и оформлять заказы.

## Слои проекта

| Слой | Что в проекте | Где в коде |
|---|---|---|
| Вход | запросы покупателя (поиск, VIN, заказ), прайс-лист поставщика CSV (файл или HTTP) | `server/src/api/app.ts`, `server/src/supplierClient.ts`, `exchange/price_list.csv` |
| Проверка | формат и контрольная цифра VIN, данные заказа, строки прайс-листа | `server/src/domain/*.ts` (чистые функции) |
| Расчёт и правила | подбор по применимости, сумма заказа, переходы статусов, списание «всё или ничего» | `domain/order.ts`, `service/orders.ts` |
| Хранение | PostgreSQL 16: каталог, применимость, остатки, заказы, журнал движения, отклонённые строки | `db/init.sql`, `db/seed.sql` |
| Отчёт | продажи по категориям, остаток ниже минимума, популярные позиции, отклонённые строки; выгрузка сводки остатков в CSV | `repository/reports.ts`, `domain/summary.ts`, вкладка «Отчёты» |
| Тесты | 119 тестов сервера на трёх уровнях (ядро, адаптеры, реальная база) и 7 тестов фронтенда | `server/tests`, `web/src/*.test.ts` |

## Что нужно установить

- Docker Desktop (на Mac с Apple Silicon и Intel работает одинаково);
- для разработки без Docker — Node.js 22 и VS Code (рекомендуемые расширения VS Code предложит сам).

## Запуск

```bash
cp .env.example .env          # при желании поменяйте пароль и токен администратора
docker compose up --build -d  # первый запуск несколько минут
```

Откройте http://localhost:8080. Раздел «Управление» просит токен — значение `ADMIN_TOKEN` из `.env`.

Схема и начальные данные создаются автоматически. Демонстрационный сценарий:

```bash
docker compose run --rm --no-deps api node dist/cli.js import /srv/exchange/price_list.csv   # 6 принято, 8 отклонено
docker compose run --rm --no-deps api node dist/cli.js simulate --count 40 --seed 42         # заказы покупателей
docker compose run --rm --no-deps api node dist/cli.js report                                # отчёт в консоль
docker compose run --rm --no-deps api node dist/cli.js export /srv/exchange/svodka_ostatkov.csv  # выгрузка сводки

# загрузка прайс-листа по сети с HTTP-сервиса поставщика (заглушка на nginx)
docker compose --profile supplier up -d supplier
docker compose run --rm --no-deps api node dist/cli.js import --url http://supplier/price_list.csv
```

Остановка: `docker compose down` (данные сохраняются), `docker compose down -v` (база удаляется).

## Тесты и линтер

```bash
docker compose --profile test run --rm --build test   # все 119 тестов сервера, включая работу с PostgreSQL
npm --prefix server ci && npm --prefix server run test:unit   # без Docker, только ядро
npm --prefix web ci && npm --prefix web test
npm --prefix server run lint && npm --prefix web run lint
```

`--build` обязателен: `run` не пересобирает образ сам, и без ключа тесты пойдут на старом коде.

Интеграционные тесты пересоздают схему, поэтому запускаются только на базе `autoparts_test`
(она создаётся скриптом `db/test_db.sql`); рабочая база `autoparts` не затрагивается.

На GitHub те же проверки выполняет GitHub Actions (`.github/workflows/ci.yml`) при каждом push в main и в
pull request: lint → тесты (юнит и интеграционные с сервисом PostgreSQL) → сборка интерфейса.

### Уровни тестов

| Уровень | Что проверяет | Чем подменяются внешние части | Файлы |
|---|---|---|---|
| 1. Ядро | правила VIN, заказа, прайс-листа, сводки; сервис загрузки | `InMemoryPriceStore`, время — параметр `now` | `tests/unit/vin, order, priceList, card, summary, importService` |
| 2. Адаптеры | HTTP API, клиент поставщика | заглушка пула соединений, заглушки `fetch` и `sleep` | `tests/unit/apiAdapter, supplierClient` |
| 3. Настоящие системы | SQL, транзакции, блокировки | ничем — база `autoparts_test` | `tests/integration/api.test.ts` |

## Библиотеки

| Библиотека | Версия | Зачем | Где подключена |
|---|---|---|---|
| express | 4.21.2 | HTTP API | только `src/api/app.ts` |
| pg | 8.13.1 | драйвер PostgreSQL | `src/db.ts`, `src/repository/*` |
| react, react-dom | 18.3.1 | интерфейс | `web/src` |
| react-router-dom | 6.28.0 | маршруты страниц | `web/src/main.tsx` |
| styled-components | 6.1.13 | стили и тема | `web/src` |
| vite | 5.4.11 | сборка интерфейса | `web/vite.config.ts` |
| vitest, supertest | 2.1.8, 7.0.0 | тесты | `tests/` |
| eslint, typescript-eslint | 9.15.0, 8.15.0 | линтер | `eslint.config.js` |

HTTP-клиент поставщика использует встроенный в Node.js `fetch` (сторонняя библиотека не нужна).

## Резервное копирование

```bash
docker compose exec -T db pg_dump -U autoparts -Fc autoparts > autoparts.dump
# восстановление в чистую базу:
docker compose exec -T db createdb -U autoparts autoparts_restore
docker compose exec -T db pg_restore -U autoparts -d autoparts_restore < autoparts.dump
```

## Структура проекта

```
db/            init.sql (схема, идемпотентная), seed.sql (справочники и каталог), test_db.sql
server/        API на Node.js + TypeScript + Express
  src/domain/      ядро: vin.ts, order.ts, priceList.ts, card.ts, oneC.ts - без базы и сети
  src/repository/  SQL-запросы (драйвер pg, только параметры $1, $2...)
  src/service/     сценарии: заказ в транзакции, импорт прайс-листа, синхронизация с 1С
  src/api/app.ts   HTTP-маршруты
  src/cli.ts       команды init, import, simulate, report
  tests/           unit/ и integration/
web/           SPA на React 18 + TypeScript + Vite + styled-components, отдаётся nginx
exchange/      файлы обмена: прайс-лист поставщика
1c/            обработка 1С для синхронизации каталога: модуль, готовый .epf, скрипт сборки
.github/       CI (workflows/ci.yml), шаблоны pull request и задачи
.vscode/       задачи и рекомендуемые расширения
```

## Обмен с поставщиком

Файлы лежат в `exchange/` (папка подключена к контейнеру `api` как том). Кодировка UTF-8, разделитель `;`, первая строка — заголовок, ключ обмена — артикул.

### Прайс-лист (загрузка)

CSV в UTF-8, разделитель `;`, первая строка — заголовок:

```
sku;name;category;brand;oem;price;qty;fits
FLT-DF-007;Фильтр масляный;Фильтры;Mann-Filter;1643070;1580;25;DAF XF 2013-|DAF CF 2013-
```

`fits` — применимость через `|`: «Марка Модель ГодС-ГодПо», любой год можно опустить.
Строка отклоняется, если артикул не по формату, цена не больше нуля, остаток отрицательный,
категория, марка или модель не найдены в справочнике, диапазон лет перевёрнут или артикул повторяется.
Отклонённые строки сохраняются в таблице `import_rejected` с причиной и видны на вкладке «Отчёты».
Повторная загрузка того же файла не создаёт дублей: товар обновляется по артикулу.

### Сводка остатков (выгрузка)

```
Артикул;Наименование;Категория;Остаток;Минимум;Продано;К закупке
BOD-VF-001;Зеркало заднего вида основное;Кузов и кабина;0;2;4;2
```

«Продано» — по отгруженным и выполненным заказам (позиция без продаж — с нулём), «К закупке» = max(Минимум − Остаток, 0). Файл `exchange/svodka_ostatkov.csv` создаётся заново при каждой выгрузке и не хранится в Git.

## Синхронизация с 1С

Каталог можно вести и в админке сайта, и в 1С:Розница: обработка `1c/SyncTrakdetal.epf` раз в 5 секунд
обменивается с сайтом изменёнными товарами в обе стороны. Ключ товара — артикул. Если товар правили с обеих сторон, остаётся версия сайта.
Остаток ведёт только сайт. Состояние обмена, очередь отправки в 1С и журнал видны в админке на вкладке «Обмен с 1С».
Как включить обмен, завести товар и цену в 1С, соответствие полей и частые ошибки — в [1c/README.md](1c/README.md).

## Доступ к заказу и персональные данные

В заказе есть персональные данные покупателя (имя, телефон, почта), поэтому открыть его может только сам
покупатель или администратор:

- при оформлении (`POST /api/orders`) сервер выдаёт **код доступа**: 16 символов группами по 4, например
  `7KQ2-M9XD-4TPA-HB3N` (алфавит Crockford Base32 без похожих I, L, O, U; генератор `crypto.randomInt`, 80 бит случайности);
- интерфейс показывает код сразу после оформления, страница «Мой заказ» открывает заказ по номеру и коду;
- `GET /api/orders/:id` принимает код в заголовке `X-Order-Code`, а не в адресе: адреса попадают в журналы nginx и
  историю браузера. Регистр, пробелы и дефисы в коде не важны;
- без кода, с чужим кодом и для несуществующего номера ответ одинаковый —
  `404 {"errors":["заказ не найден или код доступа неверный"]}`, поэтому перебором номеров нельзя узнать даже то,
  что заказ существует (OWASP API Security Top 10 2023, API1 — Broken Object Level Authorization);
- в базе хранится только SHA-256 кода (`orders.access_hash`), хеши сравниваются за постоянное время; заказы,
  оформленные до появления кодов, покупателю не показываются;
- администратор с токеном `X-Admin-Token` по-прежнему видит все заказы: список `GET /api/admin/orders`, заказ
  целиком `GET /api/admin/orders/:id`, смена статуса `PATCH /api/admin/orders/:id`. Код покупателя токен не заменяет;
- имя, телефон и почта сохраняются в самом заказе на момент оформления: новый заказ с тем же телефоном не меняет
  данные прежних заказов и карточку покупателя.

```bash
curl -s -X POST localhost:8080/api/orders -H 'content-type: application/json' \
  -d '{"customer":{"name":"Иван Петров","phone":"+79001234567"},"items":[{"partId":1,"qty":1}]}'
# {"id":1,"total":9800,"accessCode":"7KQ2-M9XD-4TPA-HB3N"}
curl -s localhost:8080/api/orders/1                                         # 404, данных покупателя нет
curl -s localhost:8080/api/orders/1 -H 'X-Order-Code: 7KQ2-M9XD-4TPA-HB3N'  # 200, заказ целиком
```

## Таблицы базы

`make`, `wmi`, `model`, `category` — справочники; `part`, `fitment`, `stock` — каталог, применимость
и остаток; `customer`, `orders`, `order_item` — заказы (в `orders` — имя, телефон и почта покупателя на момент
оформления и `access_hash`, SHA-256 кода доступа); `stock_movement` — журнал движения товара;
`import_rejected` — отклонённые строки; `onec_state`, `onec_log` — состояние и журнал обмена с 1С
(в `part.sync_hash` — хеш карточки при последнем согласовании с 1С).

## API

| Метод | Путь | Назначение |
|---|---|---|
| GET | `/api/parts?q=&makeId=&modelId=&year=&categoryId=&inStock=1` | поиск и подбор |
| GET | `/api/vin/:vin` | проверка и расшифровка VIN |
| POST | `/api/orders` | оформление заказа; в ответе номер, сумма и код доступа `accessCode` |
| GET | `/api/orders/:id`, заголовок `X-Order-Code` | заказ покупателя — только с кодом доступа |
| GET/PATCH | `/api/admin/orders[/:id]` | список заказов, любой заказ целиком, смена статуса (токен) |
| GET/PATCH | `/api/admin/parts[/:id]`, POST `/api/admin/parts/:id/stock` | каталог и остатки (токен) |
| POST/PUT | `/api/admin/parts`, `/api/admin/parts/:id` | создание и правка карточки товара (токен) |
| GET | `/api/admin/1c` | состояние обмена с 1С (токен) |
| POST | `/api/1c/sync`, `/api/1c/ack` | обмен с обработкой 1С (токен) |
| POST | `/api/admin/import?name=` | импорт прайс-листа (токен) |
| GET | `/api/admin/reports` | отчёты (токен) |
| GET | `/api/admin/export` | сводка остатков CSV (токен) |
