# Переезд на новый сервер

Старый сервер недоступен, поэтому сайт ставится с нуля: новая база, новые секреты.
Пользователей и покупок со старого сервера не будет.

## Что нужно заранее

- VPS с **Ubuntu 22.04 или 24.04**, IP-адрес, вход под `root` **по SSH-ключу**.
- Доступ к панели, где управляется DNS домена `phenomenonfilms.art`.
- Файлы фильмов и трейлеров на вашем компьютере.

## 1. Ключи для входа на сервер

На вашем компьютере есть два ключа: `id_ed25519` (ваш) и `armenak_deploy` (для GitHub Actions).
Публичные половины обоих нужно добавить на сервер — обычно это делается в панели провайдера
при создании VPS, либо так (один раз, с паролем root):

```powershell
type $env:USERPROFILE\.ssh\id_ed25519.pub, $env:USERPROFILE\.ssh\armenak_deploy.pub | ssh root@NEW_IP "umask 077; mkdir -p ~/.ssh; sed 's/\xEF\xBB\xBF//; s/\r//' >> ~/.ssh/authorized_keys"
```

Проверка — должно войти без пароля:

```powershell
ssh root@NEW_IP "uname -a"
```

## 2. Установка сайта

```powershell
Get-Content deploy.sh -Raw | ssh root@NEW_IP "tr -d '\r' | bash -s -- phenomenonfilms.art"
```

Скрипт ставит Docker, nginx, certbot и файрвол, подключает зеркало Docker-образов
(Docker Hub ограничивает скачивание из России), скачивает код из ветки `main`,
создаёт `.env` со случайными паролем базы и `JWT_SECRET` и запускает сайт.
Повторный запуск безопасен.

## 3. DNS

У регистратора домена поменяйте A-записи на новый IP:

| Имя | Тип | Значение |
|---|---|---|
| `@` (phenomenonfilms.art) | A | NEW_IP |
| `www` | A | NEW_IP |

Записи для почты (Resend: SPF, DKIM) **не трогайте**. Обновление DNS занимает от минут до нескольких часов.

## 4. HTTPS

Когда DNS обновится (`nslookup phenomenonfilms.art` показывает новый IP):

```powershell
ssh root@NEW_IP "certbot --nginx -d phenomenonfilms.art -d www.phenomenonfilms.art --redirect --non-interactive --agree-tos --register-unsafely-without-email"
```

Если на шаге 2 DNS уже указывал на новый сервер, скрипт сделал это сам.

## 5. Фильмы

Имена файлов — как в `src/data/films.ts` (`trailerFile`, `filmFile`):

```powershell
scp the-lyrics-trailer.mp4 the-lyrics-full.mp4 the-drift-trailer.mp4 the-drift-full.mp4 root@NEW_IP:/opt/armenak-films/videos/
```

## 6. Ключи сервисов

```powershell
ssh root@NEW_IP "nano /opt/armenak-films/.env"
```

- `SMTP_USER`, `SMTP_PASS` — ящик Яндекс 360 и его пароль приложения (Яндекс ID → Безопасность → Пароли приложений → Почта). Через него зрителям уходят коды входа; без него коды видны только в `docker compose logs app`. Вместо SMTP можно указать `RESEND_API_KEY`.
- `YOOKASSA_SHOP_ID`, `YOOKASSA_SECRET_KEY` — из кабинета ЮKassa, см. [payments.md](payments.md).

Применить изменения:

```powershell
ssh root@NEW_IP "cd /opt/armenak-films && bash scripts/release.sh `$(git rev-parse HEAD)"
```

## 7. Автодеплой из GitHub

GitHub → репозиторий → Settings → Secrets and variables → Actions:

- `SERVER_IP` → новый IP;
- `SSH_KEY` → содержимое файла `armenak_deploy` (приватный ключ), если там лежит другой.

После этого каждый пуш в `main` проверяется и выкладывается на новый сервер сам.

## 8. Проверка

- `https://phenomenonfilms.art/api/health` → `{"ok":true}`
- главная и страницы фильмов открываются, трейлер играет;
- вход по коду: письмо приходит;
- тестовая оплата (с ключами тестового магазина ЮKassa).
