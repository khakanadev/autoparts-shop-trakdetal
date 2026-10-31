## Что сделано

<!-- Кратко: какую задачу решает изменение. Closes #N -->

## Как проверить

1. `docker compose up --build -d`
2. ...

## Чек-лист

- [ ] Тесты проходят: `docker compose --profile test run --rm --build test`
- [ ] Линтер без замечаний
- [ ] В коммитах нет `.env`, паролей и `node_modules`
- [ ] README обновлён, если изменился запуск
