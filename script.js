(() => {
  "use strict";

  const RELEASES_API =
    "https://api.github.com/repos/Fro-lov/onter-modpack-releases/releases/latest";
  const FALLBACK_DOWNLOAD =
    "https://github.com/Fro-lov/onter-modpack-releases/releases/latest";

  const CATEGORY_LABELS = {
    custom: "Свои",
    battle: "Бой и аналитика",
    ui: "Интерфейс и удобство",
    libs: "Библиотеки",
  };

  const MODS = [
    { name: "Выход по F4", version: "v1.0.0", category: "custom", description: "Мгновенный выход в ангар по F4 после уничтожения, двойное нажатие пока жив.", dependency: null },
    { name: "Защита взвода", version: "v1.0.0", category: "custom", description: "Показывает кнопку «Готов» у командира, пока все совзводные не будут готовы.", dependency: null },
    { name: "Фильтры стилей", version: "v1.0.0", category: "custom", description: "Поиск по названию, избранное, продажа, только текущий танк и снятие стиля с другого танка.", dependency: null },
    { name: "Фильтры техники", version: "v1.0.0", category: "custom", description: "6 доп. кнопок в фильтрах ангара: фарм, льготы, полевая, прокачка, экипаж, 3D-стиль.", dependency: "OpenWG Gameface" },
    { name: "Battle Hits", version: "v2.4.3", category: "battle", description: "Просмотр всех полученных и нанесённых попаданий в ангаре.", dependency: null },
    { name: "HP в ушах команд", version: "v1.4.0", category: "battle", description: "Показывает очки прочности союзников и врагов в панелях команд.", dependency: "OldSkool ModsCore" },
    { name: "PMOD", version: "v1.81.18", category: "battle", description: "Комплекс боевых улучшений: зум, камера, статистика сессии и прочее.", dependency: null },
    { name: "Отметки на орудии", version: "v1.4.02", category: "battle", description: "Счётчик процента отметок прямо в бою.", dependency: null },
    { name: "Автосбор клановых наград", version: "v1.0.1", category: "ui", description: "Автоматически забирает готовые награды кланового снабжения в ангаре.", dependency: null },
    { name: "Автосбор подарков питомца", version: "v2.0.5", category: "ui", description: "Автоматически взаимодействует с питомцем и забирает лут в ангаре.", dependency: null },
    { name: "Меню настроек модов", version: "v2.1.19", category: "ui", description: "Единое окно настроек модов в ангаре (Gameface).", dependency: null },
    { name: "Мост настроек модов", version: "v1.0.3", category: "ui", description: "Перенаправляет старые моды modsSettingsApi в новое меню настроек.", dependency: null },
    { name: "OldSkool ModsCore", version: "v1.4.1", category: "libs", description: "Служебная библиотека настроек для модов OldSkool.", dependency: null },
    { name: "OpenWG Common", version: "v2.9.0.0000", category: "libs", description: "Базовая библиотека OpenWG (включая настройки GPU и FPS неактивного окна).", dependency: null },
    { name: "OpenWG Gameface", version: "v1.2.2", category: "libs", description: "Загрузчик Gameface-модов и инъекций в новый интерфейс ангара.", dependency: null },
  ];

  const navToggle = document.querySelector(".nav-toggle");
  const primaryNav = document.getElementById("primary-nav");
  if (navToggle && primaryNav) {
    navToggle.addEventListener("click", () => {
      const isOpen = navToggle.getAttribute("aria-expanded") === "true";
      navToggle.setAttribute("aria-expanded", String(!isOpen));
      primaryNav.classList.toggle("is-open", !isOpen);
    });
    primaryNav.querySelectorAll("a").forEach((link) => {
      link.addEventListener("click", () => {
        navToggle.setAttribute("aria-expanded", "false");
        primaryNav.classList.remove("is-open");
      });
    });
  }

  const mockupSwitches = Array.from(document.querySelectorAll("[data-mockup-switch]"));
  const mockupEnabledCount = document.getElementById("mockup-enabled-count");
  const mockupPlayBtn = document.getElementById("mockup-play-btn");
  const mockupPlayHint = document.getElementById("mockup-play-hint");

  function updateMockupCount() {
    if (!mockupEnabledCount) return;
    const enabled = mockupSwitches.filter((btn) => btn.getAttribute("aria-checked") === "true").length;
    mockupEnabledCount.textContent = `${enabled}/${mockupSwitches.length} вкл`;
  }

  mockupSwitches.forEach((btn) => {
    btn.addEventListener("click", () => {
      const checked = btn.getAttribute("aria-checked") === "true";
      btn.setAttribute("aria-checked", String(!checked));
      updateMockupCount();
    });
  });

  if (mockupPlayBtn && mockupPlayHint) {
    let timerId = null;
    mockupPlayBtn.addEventListener("click", () => {
      mockupPlayHint.textContent = "Запуск WorldOfTanks.exe...";
      window.clearTimeout(timerId);
      timerId = window.setTimeout(() => {
        mockupPlayHint.textContent = "WGC автологин готов";
      }, 1800);
    });
  }

  const modsListEl = document.getElementById("mods-list");
  const modsEmptyEl = document.getElementById("mods-empty");
  const modsCountLabel = document.getElementById("mods-count-label");
  const searchInput = document.getElementById("mod-search");
  const resetFiltersBtn = document.getElementById("reset-filters-btn");
  const tabButtons = Array.from(document.querySelectorAll(".tab-btn"));

  let activeCategory = "all";
  let searchQuery = "";

  function updateCategoryCounts() {
    const counts = { all: MODS.length, custom: 0, battle: 0, ui: 0, libs: 0 };
    MODS.forEach((mod) => {
      counts[mod.category] = (counts[mod.category] || 0) + 1;
    });
    Object.keys(counts).forEach((key) => {
      const el = document.querySelector(`[data-count="${key}"]`);
      if (el) el.textContent = String(counts[key]);
    });
  }

  function createModCard(mod) {
    const card = document.createElement("article");
    card.className = "mod-card";

    const head = document.createElement("div");
    head.className = "mod-card-head";
    const name = document.createElement("h3");
    name.className = "mod-name";
    name.textContent = mod.name;
    const version = document.createElement("span");
    version.className = "mod-version mono";
    version.textContent = mod.version;
    head.append(name, version);

    const desc = document.createElement("p");
    desc.className = "mod-desc";
    desc.textContent = mod.description;

    const meta = document.createElement("div");
    meta.className = "mod-meta";
    const catTag = document.createElement("span");
    catTag.className = "mod-tag";
    catTag.textContent = CATEGORY_LABELS[mod.category] || mod.category;
    meta.append(catTag);

    if (mod.dependency) {
      const depTag = document.createElement("span");
      depTag.className = "mod-tag mod-tag-dep mono";
      depTag.textContent = `Зависимость: ${mod.dependency}`;
      meta.append(depTag);
    }

    card.append(head, desc, meta);
    return card;
  }

  function renderMods() {
    if (!modsListEl) return;
    const q = searchQuery.trim().toLowerCase();
    const filtered = MODS.filter((mod) => {
      const matchesCat = activeCategory === "all" || mod.category === activeCategory;
      if (!matchesCat) return false;
      if (!q) return true;
      const haystack = [mod.name, mod.description, mod.version, mod.dependency || "", CATEGORY_LABELS[mod.category] || ""]
        .join(" ")
        .toLowerCase();
      return haystack.includes(q);
    });

    modsListEl.replaceChildren(...filtered.map(createModCard));
    if (modsCountLabel) modsCountLabel.textContent = `Показано: ${filtered.length} из ${MODS.length}`;
    if (modsEmptyEl) modsEmptyEl.hidden = filtered.length > 0;
  }

  tabButtons.forEach((btn) => {
    btn.addEventListener("click", () => {
      activeCategory = btn.dataset.category || "all";
      tabButtons.forEach((tab) => {
        const active = tab === btn;
        tab.classList.toggle("is-active", active);
        tab.setAttribute("aria-selected", String(active));
      });
      renderMods();
    });
  });

  if (searchInput) {
    searchInput.addEventListener("input", (event) => {
      searchQuery = event.target.value;
      renderMods();
    });
  }

  if (resetFiltersBtn) {
    resetFiltersBtn.addEventListener("click", () => {
      activeCategory = "all";
      searchQuery = "";
      if (searchInput) searchInput.value = "";
      tabButtons.forEach((tab) => {
        const active = tab.dataset.category === "all";
        tab.classList.toggle("is-active", active);
        tab.setAttribute("aria-selected", String(active));
      });
      renderMods();
    });
  }

  updateCategoryCounts();
  renderMods();

  function pickInstallerAsset(assets) {
    if (!Array.isArray(assets)) return null;
    const exeAssets = assets.filter(
      (asset) =>
        asset &&
        typeof asset.name === "string" &&
        asset.name.toLowerCase().endsWith(".exe") &&
        typeof asset.browser_download_url === "string"
    );
    if (exeAssets.length === 0) return null;
    return (
      exeAssets.find((asset) => {
        const lower = asset.name.toLowerCase();
        return lower.includes("setup") || lower.includes("nsis");
      }) || exeAssets[0]
    );
  }

  function formatMegabytes(bytes) {
    if (typeof bytes !== "number" || !Number.isFinite(bytes) || bytes <= 0) return null;
    return `${(bytes / (1024 * 1024)).toFixed(1).replace(".", ",")} МБ`;
  }

  function formatDateRu(isoString) {
    if (!isoString) return null;
    const date = new Date(isoString);
    if (Number.isNaN(date.getTime())) return null;
    return new Intl.DateTimeFormat("ru-RU", { day: "2-digit", month: "2-digit", year: "numeric" }).format(date);
  }

  async function hydrateLatestRelease() {
    try {
      const response = await fetch(RELEASES_API, { headers: { Accept: "application/vnd.github+json" } });
      if (!response.ok) return;
      const release = await response.json();
      if (!release || typeof release !== "object") return;

      if (typeof release.tag_name === "string" && release.tag_name.trim()) {
        document.querySelectorAll("[data-release-version]").forEach((el) => {
          el.textContent = release.tag_name.trim();
        });
      }

      const installer = pickInstallerAsset(release.assets);
      const downloadUrl =
        installer?.browser_download_url ||
        (typeof release.html_url === "string" ? release.html_url : FALLBACK_DOWNLOAD);

      document.querySelectorAll("[data-download-link]").forEach((link) => {
        link.href = downloadUrl;
      });

      const sizeText = formatMegabytes(installer?.size);
      const sizeEl = document.querySelector("[data-release-size]");
      if (sizeEl && sizeText) sizeEl.textContent = sizeText;

      const dateText = formatDateRu(release.published_at);
      const dateEl = document.querySelector("[data-release-date]");
      const dateWrap = document.querySelector("[data-release-date-wrap]");
      if (dateEl && dateWrap && dateText) {
        dateEl.textContent = dateText;
        dateWrap.hidden = false;
      }

      if (Array.isArray(release.assets)) {
        const totalDownloads = release.assets.reduce(
          (sum, asset) => sum + (typeof asset?.download_count === "number" ? asset.download_count : 0),
          0
        );
        const downloadsEl = document.querySelector("[data-release-downloads]");
        const downloadsWrap = document.querySelector("[data-release-downloads-wrap]");
        if (downloadsEl && downloadsWrap && totalDownloads > 0) {
          downloadsEl.textContent = new Intl.NumberFormat("ru-RU").format(totalDownloads);
          downloadsWrap.hidden = false;
        }
      }
    } catch {
      // Тихий фолбэк.
    }
  }

  hydrateLatestRelease();
})();
