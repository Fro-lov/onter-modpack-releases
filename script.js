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
    other: "Прочие",
  };

  const RU_TO_CAT = {
    "Свои": "custom",
    "Бой и аналитика": "battle",
    "Интерфейс и удобство": "ui",
    "Библиотеки": "libs",
    "Прочие": "libs",
  };

  const MANIFEST_URL = "./manifest.json";

  let MODS = [
    { id: "me.onter.quick_exit", name: "Выход по F4", version: "v1.0.0", category: "custom", description: "Мгновенный выход в ангар по F4 после уничтожения, двойное нажатие пока жив.", dependencies: [] },
    { id: "me.onter.platoon_ready", name: "Защита взвода", version: "v1.0.0", category: "custom", description: "Показывает кнопку «Готов» у командира, пока все совзводные не будут готовы.", dependencies: [] },
    { id: "me.onter.extra_style_filters", name: "Фильтры стилей", version: "v1.0.0", category: "custom", description: "Поиск по названию, избранное, продажа, только текущий танк и снятие стиля с другого танка.", dependencies: [] },
    { id: "me.onter.extra_tank_filters", name: "Фильтры техники", version: "v1.0.0", category: "custom", description: "6 доп. кнопок в фильтрах ангара: фарм, льготы, полевая, прокачка, экипаж, 3D-стиль.", dependencies: ["net.openwg.gameface"] },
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

  function getModTitleById(id) {
    const found = MODS.find((m) => m.id === id);
    return found ? found.name : id;
  }

  function renderDepsMap() {
    const panel = document.getElementById("deps-panel");
    const grid = document.getElementById("deps-map");
    if (!panel || !grid) return;

    const edges = [];
    MODS.forEach((mod) => {
      (mod.dependencies || []).forEach((depId) => {
        edges.push({ from: mod.name, to: getModTitleById(depId) });
      });
    });

    if (edges.length === 0) {
      panel.hidden = true;
      return;
    }

    grid.replaceChildren(
      ...edges.map((e) => {
        const chip = document.createElement("div");
        chip.className = "deps-edge";
        chip.dataset.fromId = MODS.find((m) => m.name === e.from)?.id || "";
        chip.dataset.toId = MODS.find((m) => m.name === e.to)?.id || "";
        const from = document.createElement("span");
        from.textContent = e.from;
        const arrow = document.createElement("span");
        arrow.className = "deps-arrow";
        arrow.textContent = "→";
        const to = document.createElement("span");
        to.className = "deps-target mono";
        to.textContent = e.to;
        chip.append(from, arrow, to);
        chip.addEventListener("mouseenter", () => highlightRelations(chip.dataset.fromId));
        chip.addEventListener("mouseleave", clearRelations);
        return chip;
      })
    );
    panel.hidden = false;
  }

  function highlightRelations(modId) {
    if (!modId) return;
    const mod = MODS.find((m) => m.id === modId);
    if (!mod) return;
    const deps = new Set(mod.dependencies || []);
    const dependents = new Set(
      MODS.filter((m) => (m.dependencies || []).includes(modId)).map((m) => m.id)
    );
    if (deps.size === 0 && dependents.size === 0) return;

    document.querySelectorAll(".mod-card").forEach((card) => {
      const cid = card.dataset.modId;
      card.classList.remove("is-rel-dim", "is-rel-dep", "is-rel-dependent");
      if (cid === modId) return;
      if (deps.has(cid)) card.classList.add("is-rel-dep");
      else if (dependents.has(cid)) card.classList.add("is-rel-dependent");
      else card.classList.add("is-rel-dim");
    });

    document.querySelectorAll(".deps-edge").forEach((edge) => {
      const f = edge.dataset.fromId;
      const t = edge.dataset.toId;
      edge.classList.remove("is-rel-dim", "is-rel-dep");
      if (f === modId || t === modId) edge.classList.add("is-rel-dep");
      else edge.classList.add("is-rel-dim");
    });
  }

  function clearRelations() {
    document.querySelectorAll(".mod-card, .deps-edge").forEach((el) => {
      el.classList.remove("is-rel-dim", "is-rel-dep", "is-rel-dependent");
    });
  }

  function createModCard(mod) {
    const card = document.createElement("article");
    card.className = "mod-card" + (mod.preview ? " has-preview" : "");
    card.dataset.modId = mod.id || "";
    card.addEventListener("mouseenter", () => highlightRelations(mod.id));
    card.addEventListener("mouseleave", clearRelations);

    const previews = (Array.isArray(mod.previews) && mod.previews.length
      ? mod.previews
      : (mod.preview ? [mod.preview] : [])
    ).map((p) => (p.startsWith("http") ? p : `./${p}`));

    if (previews.length > 0) {
      const thumbWrap = document.createElement("button");
      thumbWrap.type = "button";
      thumbWrap.className = "mod-thumb";
      thumbWrap.setAttribute("aria-label", `Открыть скриншот: ${mod.name}`);
      const img = document.createElement("img");
      img.src = previews[0];
      img.alt = mod.name;
      img.loading = "lazy";
      const zoomHint = document.createElement("span");
      zoomHint.className = "mod-thumb-hint";
      zoomHint.textContent = previews.length > 1 ? `1 / ${previews.length} · Открыть` : "Открыть";
      thumbWrap.append(img, zoomHint);
      thumbWrap.addEventListener("click", (e) => {
        e.stopPropagation();
        openSiteLightbox(mod.name, previews, 0);
      });
      card.append(thumbWrap);
    }

    const body = document.createElement("div");
    body.className = "mod-card-body";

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
    catTag.textContent = mod.rawCategory || CATEGORY_LABELS[mod.category] || mod.category;
    meta.append(catTag);

    (mod.dependencies || []).forEach((depId) => {
      const depTag = document.createElement("span");
      depTag.className = "mod-tag mod-tag-dep";
      const dot = document.createElement("span");
      dot.className = "mod-dep-dot";
      const txt = document.createElement("span");
      txt.textContent = getModTitleById(depId);
      depTag.append(dot, txt);
      meta.append(depTag);
    });

    if (mod.authorUrl) {
      const srcLink = document.createElement("a");
      srcLink.className = "mod-src-link";
      srcLink.href = mod.authorUrl;
      srcLink.target = "_blank";
      srcLink.rel = "noopener noreferrer";
      srcLink.textContent = mod.authorUrl.includes("wgmods.net") ? "WGMods ↗" : (mod.author || "Источник ↗");
      meta.append(srcLink);
    }

    body.append(head, desc, meta);
    card.append(body);
    return card;
  }

  function renderMods() {
    if (!modsListEl) return;
    const q = searchQuery.trim().toLowerCase();
    const filtered = MODS.filter((mod) => {
      const matchesCat = activeCategory === "all" || mod.category === activeCategory;
      if (!matchesCat) return false;
      if (!q) return true;
      const depNames = (mod.dependencies || []).map(getModTitleById).join(" ");
      const haystack = [mod.name, mod.description, mod.version, depNames, mod.rawCategory || CATEGORY_LABELS[mod.category] || ""]
        .join(" ")
        .toLowerCase();
      return haystack.includes(q);
    });

    modsListEl.replaceChildren(...filtered.map(createModCard));
    if (modsCountLabel) modsCountLabel.textContent = `Показано: ${filtered.length} из ${MODS.length}`;
    if (modsEmptyEl) modsEmptyEl.hidden = filtered.length > 0;
  }

  async function hydrateManifest() {
    try {
      const response = await fetch(MANIFEST_URL, { cache: "no-store" });
      if (!response.ok) return;
      const manifest = await response.json();
      if (!manifest || !Array.isArray(manifest.mods)) return;
      MODS = manifest.mods.map((m) => ({
        id: m.id,
        name: m.name,
        version: `v${String(m.version || "").replace(/^v/, "")}`,
        category: RU_TO_CAT[m.category] || "libs",
        rawCategory: m.category,
        description: m.description || "",
        dependencies: Array.isArray(m.dependencies) ? m.dependencies : [],
        author: m.author || "",
        authorUrl: m.authorUrl || "",
        preview: m.preview || null,
        previews: Array.isArray(m.previews) ? m.previews : (m.preview ? [m.preview] : []),
      }));
      updateCategoryCounts();
      renderDepsMap();
      renderMods();
    } catch {
      // Fallback to embedded list
    }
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
  renderDepsMap();
  renderMods();
  hydrateManifest();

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

  let lbSlides = [];
  let lbIdx = 0;

  function renderSiteSlide() {
    const imgEl = document.getElementById("site-lightbox-img");
    const prevBtn = document.getElementById("site-lightbox-prev");
    const nextBtn = document.getElementById("site-lightbox-next");
    const cntEl = document.getElementById("site-lightbox-counter");
    if (!imgEl || !lbSlides.length) return;
    lbIdx = (lbIdx + lbSlides.length) % lbSlides.length;
    imgEl.src = lbSlides[lbIdx];
    const multi = lbSlides.length > 1;
    if (prevBtn) prevBtn.hidden = !multi;
    if (nextBtn) nextBtn.hidden = !multi;
    if (cntEl) {
      cntEl.hidden = !multi;
      cntEl.textContent = `${lbIdx + 1} / ${lbSlides.length}`;
    }
  }

  function openSiteLightbox(title, slides, startIdx = 0) {
    const lb = document.getElementById("site-lightbox");
    const titleEl = document.getElementById("site-lightbox-title");
    const imgEl = document.getElementById("site-lightbox-img");
    if (!lb || !titleEl || !imgEl) return;
    lbSlides = slides.filter(Boolean);
    lbIdx = startIdx;
    titleEl.textContent = title;
    imgEl.alt = title;
    renderSiteSlide();
    lb.hidden = false;
  }

  const lbEl = document.getElementById("site-lightbox");
  const lbClose = document.getElementById("site-lightbox-close");
  const lbPrev = document.getElementById("site-lightbox-prev");
  const lbNext = document.getElementById("site-lightbox-next");
  if (lbEl && lbClose) {
    const closeLb = () => {
      lbEl.hidden = true;
      lbSlides = [];
      const imgEl = document.getElementById("site-lightbox-img");
      if (imgEl) imgEl.src = "";
    };
    lbClose.addEventListener("click", closeLb);
    if (lbPrev) lbPrev.addEventListener("click", () => { lbIdx--; renderSiteSlide(); });
    if (lbNext) lbNext.addEventListener("click", () => { lbIdx++; renderSiteSlide(); });
    lbEl.addEventListener("click", (e) => { if (e.target === lbEl) closeLb(); });
    document.addEventListener("keydown", (e) => {
      if (lbEl.hidden) return;
      if (e.key === "Escape") closeLb();
      if (e.key === "ArrowLeft" && lbSlides.length > 1) { lbIdx--; renderSiteSlide(); }
      if (e.key === "ArrowRight" && lbSlides.length > 1) { lbIdx++; renderSiteSlide(); }
    });
  }

  const heroAppShot = document.getElementById("hero-app-shot");
  if (heroAppShot) {
    heroAppShot.addEventListener("click", () => {
      openSiteLightbox("Onter Modpack v0.3.2 — интерфейс приложения", ["./assets/app-preview.jpg"], 0);
    });
  }

  hydrateLatestRelease();
})();
