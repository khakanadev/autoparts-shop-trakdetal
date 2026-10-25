-- Начальные данные. Идемпотентно: ON CONFLICT DO NOTHING.
-- Артикулы и OEM-номера условные, цены приведены для демонстрации.

INSERT INTO make (name) VALUES
    ('Volvo'), ('Scania'), ('MAN'), ('Mercedes-Benz'), ('DAF'), ('KAMAZ'), ('Iveco')
ON CONFLICT (name) DO NOTHING;

INSERT INTO wmi (code, make_id)
SELECT v.code, m.id FROM (VALUES
    ('YV2', 'Volvo'), ('YB3', 'Volvo'),
    ('YS2', 'Scania'), ('XLE', 'Scania'),
    ('WMA', 'MAN'),
    ('WDB', 'Mercedes-Benz'), ('WDF', 'Mercedes-Benz'),
    ('XLR', 'DAF'),
    ('XTC', 'KAMAZ'), ('X89', 'KAMAZ'),
    ('ZCF', 'Iveco')
) AS v(code, make) JOIN make m ON m.name = v.make
ON CONFLICT (code) DO NOTHING;

INSERT INTO model (make_id, name)
SELECT m.id, v.model FROM (VALUES
    ('Volvo', 'FH'), ('Volvo', 'FM'), ('Volvo', 'FMX'),
    ('Scania', 'R'), ('Scania', 'S'), ('Scania', 'G'),
    ('MAN', 'TGX'), ('MAN', 'TGS'),
    ('Mercedes-Benz', 'Actros'), ('Mercedes-Benz', 'Axor'),
    ('DAF', 'XF'), ('DAF', 'CF'),
    ('KAMAZ', '5490'), ('KAMAZ', '65115'),
    ('Iveco', 'Stralis'), ('Iveco', 'S-Way')
) AS v(make, model) JOIN make m ON m.name = v.make
ON CONFLICT (make_id, name) DO NOTHING;

INSERT INTO category (name) VALUES
    ('Тормозная система'), ('Фильтры'), ('Двигатель'), ('Подвеска'),
    ('Электрика и свет'), ('Трансмиссия'), ('Кузов и кабина')
ON CONFLICT (name) DO NOTHING;

-- Запчасти: артикул, наименование, категория, производитель, OEM, цена, остаток, минимум
DROP TABLE IF EXISTS seed_part;
CREATE TEMP TABLE seed_part (
    sku TEXT, name TEXT, category TEXT, brand TEXT, oem TEXT, price NUMERIC, qty INT, min_qty INT
);

INSERT INTO seed_part VALUES
    ('BRK-VF-001', 'Колодки тормозные дисковые передние', 'Тормозная система', 'Textar', '85126133', 9800, 24, 6),
    ('BRK-VF-002', 'Диск тормозной вентилируемый 430 мм', 'Тормозная система', 'Brembo', '85110325', 21500, 8, 2),
    ('BRK-SC-003', 'Колодки тормозные дисковые задние', 'Тормозная система', 'Knorr-Bremse', '2433908', 8900, 16, 4),
    ('BRK-MN-004', 'Камера тормозная энергоаккумулятор 24/30', 'Тормозная система', 'Wabco', '81.50410.6286', 12400, 5, 2),
    ('BRK-UN-005', 'Осушитель воздуха с картриджем', 'Тормозная система', 'Wabco', '4324101020', 18700, 3, 2),
    ('FLT-VF-001', 'Фильтр масляный', 'Фильтры', 'Mann-Filter', '21707132', 1650, 60, 15),
    ('FLT-VF-002', 'Фильтр топливный тонкой очистки', 'Фильтры', 'Mann-Filter', '21380488', 2100, 45, 10),
    ('FLT-SC-003', 'Фильтр воздушный', 'Фильтры', 'Donaldson', '1869993', 5400, 12, 4),
    ('FLT-MN-004', 'Фильтр масляный', 'Фильтры', 'Hengst', '51.05504.0107', 1450, 40, 10),
    ('FLT-MB-005', 'Фильтр топливный сепаратор', 'Фильтры', 'Mann-Filter', 'A0004771302', 3900, 1, 4),
    ('FLT-KZ-006', 'Фильтр масляный', 'Фильтры', 'Цитрон', '740.1012040', 690, 80, 20),
    ('ENG-VF-001', 'Ремень поликлиновой привода генератора', 'Двигатель', 'Gates', '20531889', 3200, 14, 4),
    ('ENG-SC-002', 'Помпа водяная', 'Двигатель', 'Febi', '1508535', 16900, 4, 2),
    ('ENG-MN-003', 'Термостат 83 °C', 'Двигатель', 'Behr', '51.06402.0047', 4300, 9, 3),
    ('ENG-MB-004', 'Турбокомпрессор', 'Двигатель', 'Holset', 'A0090966899', 118000, 1, 1),
    ('ENG-KZ-005', 'Прокладка ГБЦ', 'Двигатель', 'КАМАЗ', '740.1003213', 950, 30, 10),
    ('SUS-VF-001', 'Амортизатор передний', 'Подвеска', 'Sachs', '20374413', 11200, 10, 4),
    ('SUS-SC-002', 'Пневмоподушка задней подвески', 'Подвеска', 'Contitech', '1440479', 13800, 6, 4),
    ('SUS-MN-003', 'Сайлентблок рессоры', 'Подвеска', 'Lemförder', '81.43722.6045', 2700, 0, 4),
    ('SUS-DF-004', 'Стабилизатор передний тяга', 'Подвеска', 'Febi', '1660832', 4100, 7, 2),
    ('ELC-VF-001', 'Фара головного света левая', 'Электрика и свет', 'Hella', '82114441', 46500, 2, 1),
    ('ELC-SC-002', 'Фонарь задний правый', 'Электрика и свет', 'Hella', '1756502', 7900, 5, 2),
    ('ELC-UN-003', 'Аккумулятор 225 Ач', 'Электрика и свет', 'Varta', '725103115', 39900, 6, 2),
    ('ELC-MN-004', 'Датчик ABS', 'Электрика и свет', 'Wabco', '4410328080', 3600, 18, 5),
    ('TRN-VF-001', 'Комплект сцепления', 'Трансмиссия', 'Sachs', '85000470', 89000, 2, 1),
    ('TRN-SC-002', 'Крестовина карданного вала', 'Трансмиссия', 'GKN', '1765383', 6800, 9, 3),
    ('TRN-DF-003', 'Подшипник выжимной', 'Трансмиссия', 'Sachs', '1655093', 14200, 3, 2),
    ('BOD-VF-001', 'Зеркало заднего вида основное', 'Кузов и кабина', 'Mekra', '82113577', 15800, 4, 2),
    ('BOD-SC-002', 'Щётка стеклоочистителя 600 мм', 'Кузов и кабина', 'Bosch', '1886620', 1100, 50, 10),
    ('BOD-IV-003', 'Амортизатор кабины задний', 'Кузов и кабина', 'Sachs', '504115389', 7600, 5, 2);

INSERT INTO part (sku, name, category_id, brand, oem_number, price)
SELECT s.sku, s.name, c.id, s.brand, s.oem, s.price
FROM seed_part s JOIN category c ON c.name = s.category
ON CONFLICT (sku) DO NOTHING;

INSERT INTO stock (part_id, qty, min_qty)
SELECT p.id, s.qty, s.min_qty FROM seed_part s JOIN part p ON p.sku = s.sku
ON CONFLICT (part_id) DO NOTHING;

-- Применимость: артикул, марка, модель, год с, год по (NULL - без ограничения)
DROP TABLE IF EXISTS seed_fit;
CREATE TEMP TABLE seed_fit (sku TEXT, make TEXT, model TEXT, y1 SMALLINT, y2 SMALLINT);

INSERT INTO seed_fit VALUES
    ('BRK-VF-001', 'Volvo', 'FH', 2012, NULL), ('BRK-VF-001', 'Volvo', 'FM', 2013, NULL),
    ('BRK-VF-002', 'Volvo', 'FH', 2012, NULL), ('BRK-VF-002', 'Volvo', 'FMX', 2013, NULL),
    ('BRK-SC-003', 'Scania', 'R', 2009, NULL), ('BRK-SC-003', 'Scania', 'S', 2016, NULL), ('BRK-SC-003', 'Scania', 'G', 2009, NULL),
    ('BRK-MN-004', 'MAN', 'TGX', 2007, NULL), ('BRK-MN-004', 'MAN', 'TGS', 2007, NULL),
    ('BRK-UN-005', 'MAN', 'TGX', 2007, NULL), ('BRK-UN-005', 'DAF', 'XF', 2006, NULL), ('BRK-UN-005', 'Iveco', 'Stralis', 2007, 2019),
    ('FLT-VF-001', 'Volvo', 'FH', 2005, NULL), ('FLT-VF-001', 'Volvo', 'FM', 2005, NULL), ('FLT-VF-001', 'Volvo', 'FMX', 2010, NULL),
    ('FLT-VF-002', 'Volvo', 'FH', 2012, NULL), ('FLT-VF-002', 'Volvo', 'FM', 2013, NULL),
    ('FLT-SC-003', 'Scania', 'R', 2004, NULL), ('FLT-SC-003', 'Scania', 'G', 2004, NULL), ('FLT-SC-003', 'Scania', 'S', 2016, NULL),
    ('FLT-MN-004', 'MAN', 'TGX', 2007, NULL), ('FLT-MN-004', 'MAN', 'TGS', 2007, NULL),
    ('FLT-MB-005', 'Mercedes-Benz', 'Actros', 2011, NULL), ('FLT-MB-005', 'Mercedes-Benz', 'Axor', 2004, 2015),
    ('FLT-KZ-006', 'KAMAZ', '65115', 2003, NULL),
    ('ENG-VF-001', 'Volvo', 'FH', 2012, NULL),
    ('ENG-SC-002', 'Scania', 'R', 2009, 2016), ('ENG-SC-002', 'Scania', 'G', 2009, 2016),
    ('ENG-MN-003', 'MAN', 'TGX', 2007, NULL), ('ENG-MN-003', 'MAN', 'TGS', 2007, NULL),
    ('ENG-MB-004', 'Mercedes-Benz', 'Actros', 2011, NULL),
    ('ENG-KZ-005', 'KAMAZ', '65115', 2003, NULL), ('ENG-KZ-005', 'KAMAZ', '5490', 2013, NULL),
    ('SUS-VF-001', 'Volvo', 'FH', 2012, NULL),
    ('SUS-SC-002', 'Scania', 'R', 2004, NULL), ('SUS-SC-002', 'Scania', 'S', 2016, NULL),
    ('SUS-MN-003', 'MAN', 'TGS', 2007, NULL),
    ('SUS-DF-004', 'DAF', 'XF', 2006, NULL), ('SUS-DF-004', 'DAF', 'CF', 2006, NULL),
    ('ELC-VF-001', 'Volvo', 'FH', 2013, 2020),
    ('ELC-SC-002', 'Scania', 'R', 2009, NULL), ('ELC-SC-002', 'Scania', 'G', 2009, NULL),
    ('ELC-UN-003', 'Volvo', 'FH', NULL, NULL), ('ELC-UN-003', 'Scania', 'R', NULL, NULL), ('ELC-UN-003', 'MAN', 'TGX', NULL, NULL),
    ('ELC-UN-003', 'DAF', 'XF', NULL, NULL), ('ELC-UN-003', 'KAMAZ', '5490', NULL, NULL),
    ('ELC-MN-004', 'MAN', 'TGX', 2007, NULL), ('ELC-MN-004', 'MAN', 'TGS', 2007, NULL), ('ELC-MN-004', 'Mercedes-Benz', 'Actros', 2011, NULL),
    ('TRN-VF-001', 'Volvo', 'FH', 2012, NULL), ('TRN-VF-001', 'Volvo', 'FM', 2013, NULL),
    ('TRN-SC-002', 'Scania', 'R', 2004, NULL), ('TRN-SC-002', 'Scania', 'G', 2004, NULL),
    ('TRN-DF-003', 'DAF', 'XF', 2013, NULL), ('TRN-DF-003', 'DAF', 'CF', 2013, NULL),
    ('BOD-VF-001', 'Volvo', 'FH', 2012, NULL),
    ('BOD-SC-002', 'Scania', 'R', NULL, NULL), ('BOD-SC-002', 'Scania', 'S', NULL, NULL), ('BOD-SC-002', 'Scania', 'G', NULL, NULL),
    ('BOD-IV-003', 'Iveco', 'Stralis', 2007, 2019), ('BOD-IV-003', 'Iveco', 'S-Way', 2019, NULL);

INSERT INTO fitment (part_id, model_id, year_from, year_to)
SELECT p.id, md.id, f.y1, f.y2
FROM seed_fit f
JOIN part p ON p.sku = f.sku
JOIN make mk ON mk.name = f.make
JOIN model md ON md.make_id = mk.id AND md.name = f.model
ON CONFLICT (part_id, model_id) DO NOTHING;

DROP TABLE seed_part;
DROP TABLE seed_fit;
