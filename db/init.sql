-- Схема базы данных интернет-магазина автозапчастей для грузовых автомобилей.
-- Скрипт идемпотентный: повторный запуск ничего не ломает и не дублирует данные.

-- Справочник марок грузовиков
CREATE TABLE IF NOT EXISTS make (
    id   SMALLSERIAL PRIMARY KEY,
    name TEXT NOT NULL UNIQUE
);

-- Код изготовителя (WMI) - первые три символа VIN
CREATE TABLE IF NOT EXISTS wmi (
    code    CHAR(3) PRIMARY KEY,
    make_id SMALLINT NOT NULL REFERENCES make(id) ON DELETE RESTRICT
);

-- Модельный ряд
CREATE TABLE IF NOT EXISTS model (
    id      SERIAL PRIMARY KEY,
    make_id SMALLINT NOT NULL REFERENCES make(id) ON DELETE RESTRICT,
    name    TEXT NOT NULL,
    UNIQUE (make_id, name)
);

CREATE TABLE IF NOT EXISTS category (
    id   SMALLSERIAL PRIMARY KEY,
    name TEXT NOT NULL UNIQUE
);

-- Каталог запчастей
CREATE TABLE IF NOT EXISTS part (
    id          SERIAL PRIMARY KEY,
    sku         TEXT NOT NULL UNIQUE,
    name        TEXT NOT NULL,
    category_id SMALLINT NOT NULL REFERENCES category(id) ON DELETE RESTRICT,
    brand       TEXT NOT NULL,
    oem_number  TEXT,
    price       NUMERIC(10, 2) NOT NULL CHECK (price > 0),
    is_active   BOOLEAN NOT NULL DEFAULT TRUE
);

-- Применимость: какая запчасть подходит к какой модели и в каких годах выпуска
CREATE TABLE IF NOT EXISTS fitment (
    part_id   INT NOT NULL REFERENCES part(id) ON DELETE CASCADE,
    model_id  INT NOT NULL REFERENCES model(id) ON DELETE RESTRICT,
    year_from SMALLINT,
    year_to   SMALLINT,
    PRIMARY KEY (part_id, model_id),
    CHECK (year_from IS NULL OR year_to IS NULL OR year_to >= year_from)
);

-- Складской остаток
CREATE TABLE IF NOT EXISTS stock (
    part_id   INT PRIMARY KEY REFERENCES part(id) ON DELETE CASCADE,
    qty       INT NOT NULL DEFAULT 0 CHECK (qty >= 0),
    min_qty   INT NOT NULL DEFAULT 2 CHECK (min_qty >= 0)
);

CREATE TABLE IF NOT EXISTS customer (
    id    SERIAL PRIMARY KEY,
    name  TEXT NOT NULL,
    phone TEXT NOT NULL,
    email TEXT,
    UNIQUE (phone)
);

-- Заказ; статусы: new -> confirmed -> shipped -> completed, отмена до отгрузки
CREATE TABLE IF NOT EXISTS orders (
    id          SERIAL PRIMARY KEY,
    customer_id INT NOT NULL REFERENCES customer(id) ON DELETE RESTRICT,
    status      TEXT NOT NULL DEFAULT 'new'
                CHECK (status IN ('new', 'confirmed', 'shipped', 'completed', 'cancelled')),
    vin         CHAR(17),
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS order_item (
    order_id INT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
    part_id  INT NOT NULL REFERENCES part(id) ON DELETE RESTRICT,
    qty      INT NOT NULL CHECK (qty > 0),
    price    NUMERIC(10, 2) NOT NULL CHECK (price > 0),
    PRIMARY KEY (order_id, part_id)
);

-- Журнал движения товара: каждое изменение остатка оставляет запись
CREATE TABLE IF NOT EXISTS stock_movement (
    id         BIGSERIAL PRIMARY KEY,
    part_id    INT NOT NULL REFERENCES part(id) ON DELETE CASCADE,
    delta      INT NOT NULL CHECK (delta <> 0),
    reason     TEXT NOT NULL CHECK (reason IN ('receipt', 'order', 'cancel', 'adjust')),
    order_id   INT REFERENCES orders(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Строки прайс-листа поставщика, не прошедшие проверку, - с причиной отклонения
CREATE TABLE IF NOT EXISTS import_rejected (
    id          BIGSERIAL PRIMARY KEY,
    source_file TEXT NOT NULL,
    line_no     INT NOT NULL,
    raw         TEXT NOT NULL,
    reason      TEXT NOT NULL,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Синхронизация с 1С. sync_hash - хеш карточки товара на момент последнего согласования с 1С:
-- если текущая карточка даёт другой хеш, товар изменён на сайте и ждёт отправки в 1С.
ALTER TABLE part ADD COLUMN IF NOT EXISTS sync_hash TEXT;

-- Состояние обмена: когда 1С последний раз выходила на связь и какие ошибки вернул последний обмен
CREATE TABLE IF NOT EXISTS onec_state (
    id           SMALLINT PRIMARY KEY CHECK (id = 1),
    last_seen_at TIMESTAMPTZ,
    last_errors  JSONB NOT NULL DEFAULT '[]'
);

-- Журнал обмена с 1С: что и в какую сторону передано
CREATE TABLE IF NOT EXISTS onec_log (
    id         BIGSERIAL PRIMARY KEY,
    sku        TEXT NOT NULL,
    direction  TEXT NOT NULL CHECK (direction IN ('from1c', 'to1c')),
    action     TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Имя, телефон и почта покупателя на момент оформления хранятся в самом заказе: новый заказ
-- с тем же телефоном не меняет данные прежних заказов. Заказам, оформленным до появления
-- этих столбцов, данные один раз переносятся из карточки покупателя.
ALTER TABLE orders ADD COLUMN IF NOT EXISTS customer_name TEXT;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS customer_phone TEXT;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS customer_email TEXT;
UPDATE orders o
SET customer_name = c.name, customer_phone = c.phone, customer_email = c.email
FROM customer c
WHERE c.id = o.customer_id AND o.customer_name IS NULL;
ALTER TABLE orders ALTER COLUMN customer_name SET NOT NULL;
ALTER TABLE orders ALTER COLUMN customer_phone SET NOT NULL;

-- Код доступа к заказу: покупатель получает его при оформлении и предъявляет при просмотре заказа.
-- Хранится только SHA-256 кода. У заказов, оформленных до появления кодов, значение NULL:
-- такие заказы покупателю не показываются, их видит только администратор.
ALTER TABLE orders ADD COLUMN IF NOT EXISTS access_hash TEXT CHECK (access_hash ~ '^[0-9a-f]{64}$');

CREATE INDEX IF NOT EXISTS ix_part_category ON part (category_id) WHERE is_active;
CREATE INDEX IF NOT EXISTS ix_part_name ON part (lower(name));
CREATE INDEX IF NOT EXISTS ix_fitment_model ON fitment (model_id);
CREATE INDEX IF NOT EXISTS ix_orders_status ON orders (status, created_at DESC);
CREATE INDEX IF NOT EXISTS ix_movement_part ON stock_movement (part_id, created_at DESC);
CREATE INDEX IF NOT EXISTS ix_onec_log_time ON onec_log (created_at DESC);

-- Отчёт: продажи по категориям (только выполненные и отгруженные заказы)
CREATE OR REPLACE VIEW v_sales_by_category AS
SELECT c.name AS category,
       COUNT(DISTINCT o.id) AS orders,
       COALESCE(SUM(oi.qty), 0) AS units,
       COALESCE(SUM(oi.qty * oi.price), 0)::NUMERIC(12, 2) AS revenue
FROM category c
LEFT JOIN part p ON p.category_id = c.id
LEFT JOIN (
    SELECT oi.*
    FROM order_item oi JOIN orders o ON o.id = oi.order_id
    WHERE o.status IN ('shipped', 'completed')
) sold ON sold.part_id = p.id
LEFT JOIN orders o ON o.id = sold.order_id
LEFT JOIN order_item oi ON oi.order_id = sold.order_id AND oi.part_id = sold.part_id
GROUP BY c.name;

-- Отчёт: позиции с остатком ниже минимального
CREATE OR REPLACE VIEW v_low_stock AS
SELECT p.sku, p.name, s.qty, s.min_qty
FROM part p JOIN stock s ON s.part_id = p.id
WHERE p.is_active AND s.qty < s.min_qty;
