# Промокоды

Промокод даёт фильм бесплатно: навсегда (`buy`) или в аренду на 48 часов (`rent`).
Зритель вводит его на странице фильма («Есть промокод?») после входа по email.
Можно отправить готовую ссылку — код подставится сам:
`https://phenomenonfilms.art/film/the-lyrics?promo=K7QM-RX4P&lang=ru`

Регистр, пробелы и дефисы не важны: `k7qm rx4p` = `K7QM-RX4P`.
Один человек может активировать конкретный код только один раз.
Для фильмов «Скоро» коды не создаются и не активируются.

## Команды (на сервере)

```bash
cd /opt/armenak-films

# 10 одноразовых кодов «Стих» навсегда
docker compose exec app node dist/scripts/promo.js create --film the-lyrics --count 10 --note "Друзья"

# один код на 50 человек, до 31 декабря, с приставкой FEST
docker compose exec app node dist/scripts/promo.js create --film the-lyrics --uses 50 --until 2026-12-31 --prefix FEST --note "Фестиваль"

# свой код, аренда на 48 часов, 7 дней действия
docker compose exec app node dist/scripts/promo.js create --film the-lyrics --type rent --code PRESS --days 7

# все коды: сколько раз использованы, срок, статус
docker compose exec app node dist/scripts/promo.js list

# отключить код
docker compose exec app node dist/scripts/promo.js disable K7QM-RX4P
```

Параметры `create`: `--film` (обязательно), `--type buy|rent` (по умолчанию `buy`),
`--count` (сколько кодов), `--uses` (активаций на код, по умолчанию 1),
`--days N` или `--until ГГГГ-ММ-ДД` (срок), `--prefix`, `--code`, `--note`.

Доступ, выданный промокодом, хранится в `purchases.promo_id`; использования — в `promo_redemptions`.
Подбор кодов ограничен: 10 попыток за 15 минут на аккаунт и 20 на IP.
