# AGENTS.md — ExboSwitch

## Локальный TODO (обязательно)

- В начале каждой сессии и перед каждым крупным блоком работ перечитывай локальный план:
  `~/.opencode/plan/exboswitch-v1.3.0.md` (на Windows: `C:\Users\roman\.opencode\plan\exboswitch-v1.3.0.md`).
- Файл **локальный**: не коммить его, не копируй в репозиторий, релиз, сайт и CI.
- Иди по фазам сверху вниз; после выполненной задачи меняй `[ ]` на `[x]` и дописывай короткий факт.
- Не отмечай `[x]` без проверки (`npm run typecheck` / `npm test`, для UI — preview с выдуманными данными).
- Метка `[gate]` блокирует `npm run package` (хук `prepackage` → `scripts/todo-check.mjs --strict`).
- `npm run build` печатает прогресс по локальному TODO (если файла нет — проверка пропускается).

## Правила работы

- Windows, PowerShell: npm-команды запускай через `cmd /c "npm ..."`.
- Не трогай `%LOCALAPPDATA%\ExboSwitch` и запущенный пользовательский `ExboSwitch.exe`.
- Для запусков, тестов и скриншотов используй только изолированный `EXBOSWITCH_HOME` во `%TEMP%`, отдельный `--user-data-dir` и выдуманные демо-данные.
- Никаких реальных логинов, имён Steam, почт, токенов, HWID, паролей и секретов в коде, логах, коммитах и скриншотах.
- Push, теги, GitHub Release, Cloudflare deploy и замена пользовательского exe — только после явного одобрения пользователя.
- Сайт-портфолио: `E:\kolaars-portfolio` (не git). Wrangler: `E:\Skupshik\bot\cloudflare_worker\node_modules\wrangler\bin\wrangler.js`.
- Стиль кода: без лишних комментариев, существующие паттерны и именование сохранять; новые UI-элементы — на дизайн-токенах из `styles.css`.
