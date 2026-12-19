# Onter Modpack — GitHub Pages

Статический лендинг для `Onter Modpack` (HTML5 + CSS3 + Vanilla JS, без сборки и сторонних CDN).

## Структура репозитория
```text
.
├── index.html
├── styles.css
├── script.js
├── assets/
│   ├── logo.png         # добавить свой прозрачный шестигранный логотип
│   └── hero-banner.jpg  # добавить свой фоновый баннер для Hero
└── .github/
    └── workflows/
        └── deploy-pages.yml
```

## Инструкция для локального агента
1. Распаковать `onter-modpack-site.zip` в корень репозитория (или положить файлы вручную по структуре выше).
2. Добавить реальные `assets/logo.png` и `assets/hero-banner.jpg`.
3. В настройках репозитория: **Settings → Pages → Source: GitHub Actions**.
4. Сделать `git push` в ветку `main` — workflow `deploy-pages.yml` автоматически опубликует сайт.
