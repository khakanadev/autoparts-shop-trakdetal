# ТракДеталь — веб-сервис интернет-магазина автозапчастей для грузовых автомобилей

Учебная практика по МДК «Инструментальные средства разработки программного обеспечения», тема 26.
Автор: Хакана Александр Андреевич, группа ИСП41.

Сервис позволяет искать запчасти по названию, артикулу и OEM-номеру, подбирать их по марке, модели,
году выпуска и VIN-коду грузовика, вести каталог, контролировать складские остатки и оформлять заказы.

## Слои проекта

| Слой | Что в проекте | Где в коде |
|---|---|---|
| Вход | запросы покупателя (поиск, VIN, заказ), прайс-лист поставщика CSV | `server/src/api/app.ts`, `exchange/price_list.csv` |
| Проверка | формат и контрольная цифра VIN, данные заказа, строки прайс-листа | `server/src/domain/*.ts` (чистые функции) |
| Расчёт и правила | подбор по применимости, сумма заказа, переходы статусов, списание «всё или ничего» | `domain/order.ts`, `service/orders.ts` |
| Хранение | PostgreSQL 16: каталог, применимость, остатки, заказы, журнал движения, отклонённые строки | `db/init.sql`, `db/seed.sql` |
| Отчёт | продажи по категориям, остаток ниже минимума, популярные позиции, отклонённые строки | `repository/reports.ts`, вкладка «Отчёты» |
| Тесты | 69 юнит-тестов ядра, 11 интеграционных на реальной базе, 7 тестов фронтенда | `server/tests`, `web/src/*.test.ts` |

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
```

Остановка: `docker compose down` (данные сохраняются), `docker compose down -v` (база удаляется).

## Тесты и линтер

```bash
docker compose --profile test run --rm test     # все 80 тестов сервера, включая работу с PostgreSQL
npm --prefix server ci && npm --prefix server run test:unit   # без Docker, только ядро
npm --prefix web ci && npm --prefix web test
npm --prefix server run lint && npm --prefix web run lint
```

Интеграционные тесты пересоздают схему, поэтому запускаются только на базе `autoparts_test`
(она создаётся скриптом `db/test_db.sql`); рабочая база `autoparts` не затрагивается.

В GitLab те же проверки выполняет `.gitlab-ci.yml`: этапы lint → test (юнит и интеграционные с сервисом
PostgreSQL) → build.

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
  src/domain/      ядро: vin.ts, order.ts, priceList.ts - без базы и сети
  src/repository/  SQL-запросы (драйвер pg, только параметры $1, $2...)
  src/service/     сценарии: заказ в транзакции, импорт прайс-листа
  src/api/app.ts   HTTP-маршруты
  src/cli.ts       команды init, import, simulate, report
  tests/           unit/ и integration/
web/           SPA на React 18 + TypeScript + Vite + styled-components, отдаётся nginx
exchange/      файлы обмена: прайс-лист поставщика
docs/          диаграммы PlantUML и скриншоты
.gitlab/       шаблоны merge request и задачи
.vscode/       задачи и рекомендуемые расширения
```

## Формат прайс-листа

CSV в UTF-8, разделитель `;`, первая строка — заголовок:

```
sku;name;category;brand;oem;price;qty;fits
FLT-DF-007;Фильтр масляный;Фильтры;Mann-Filter;1643070;1580;25;DAF XF 2013-|DAF CF 2013-
```

`fits` — применимость через `|`: «Марка Модель ГодС-ГодПо», любой год можно опустить.
Строка отклоняется, если артикул не по формату, цена не больше нуля, остаток отрицательный,
категория, марка или модель не найдены в справочнике, диапазон лет перевёрнут или артикул повторяется.
Отклонённые строки сохраняются в таблице `import_rejected` с причиной и видны на вкладке «Отчёты».

## Таблицы базы

`make`, `wmi`, `model`, `category` — справочники; `part`, `fitment`, `stock` — каталог, применимость
и остаток; `customer`, `orders`, `order_item` — заказы; `stock_movement` — журнал движения товара;
`import_rejected` — отклонённые строки. ER-диаграмма: `docs/diagrams/09_er.png`.

## API

| Метод | Путь | Назначение |
|---|---|---|
| GET | `/api/parts?q=&makeId=&modelId=&year=&categoryId=&inStock=1` | поиск и подбор |
| GET | `/api/vin/:vin` | проверка и расшифровка VIN |
| POST | `/api/orders` | оформление заказа |
| GET/PATCH | `/api/admin/orders[/:id]` | заказы и смена статуса (токен) |
| GET/PATCH | `/api/admin/parts[/:id]`, POST `/api/admin/parts/:id/stock` | каталог и остатки (токен) |
| POST | `/api/admin/import?name=` | импорт прайс-листа (токен) |
| GET | `/api/admin/reports` | отчёты (токен) |
