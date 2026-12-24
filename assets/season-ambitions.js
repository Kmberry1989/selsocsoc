/* Selfie Social Society — Cyclical City season ambitions.
 * Pick one direction for the season — Social, Decorating, or Exploring —
 * and real actions around town climb a three-milestone ladder. Milestones
 * pay shells through the existing snug-award-coins economy; finishing a
 * ladder adds a permanent keepsake to the player's inventory, the same
 * way festival keepsakes work in society-plus.js. Progress persists in
 * localStorage and in players/{uid}.gameplay.seasonAmbitions through
 * society-plus's own save path (window.__snugWardrobe.updateGameplay).
 *
 * Real action hooks (all existing events, nothing simulated):
 *   Social     snug-dialogue-complete, snug-mail-sent, snug-enter-visit
 *   Decorating snug-wall-import (wall import tray), snug-house-renovation
 *   Exploring  snug-minigame-achievement (finished rounds),
 *              snug-fishing-loot, snug-garden-harvest, snug-photo-captured
 */
(() => {
  if (window.__snugSeasonAmbitions) return;
  window.__snugSeasonAmbitions = true;

  const STORE_KEY = "snug-season-ambitions-v1";

  const AMBITIONS = [
    {
      id: "social",
      name: "Social",
      line: "Chats, parcels, visits",
      milestones: [
        { goal: 3, reward: 25, label: "3 neighbor moments" },
        { goal: 8, reward: 50, label: "8 neighbor moments" },
        { goal: 15, reward: 100, label: "15 neighbor moments" },
      ],
      keepsake: "Neighbor Rosette",
    },
    {
      id: "decorating",
      name: "Decorating",
      line: "Hang, paper, renovate",
      milestones: [
        { goal: 2, reward: 25, label: "2 home touches" },
        { goal: 5, reward: 50, label: "5 home touches" },
        { goal: 9, reward: 100, label: "9 home touches" },
      ],
      keepsake: "Hearthside Frame",
    },
    {
      id: "exploring",
      name: "Exploring",
      line: "Games, fishing, sights",
      milestones: [
        { goal: 3, reward: 25, label: "3 town outings" },
        { goal: 8, reward: 50, label: "8 town outings" },
        { goal: 15, reward: 100, label: "15 town outings" },
      ],
      keepsake: "Trail Compass",
    },
  ];

  const ICONS = {
    social: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="8.5" cy="8" r="3.2" fill="currentColor"/><circle cx="16.5" cy="9.5" r="2.6" fill="currentColor" opacity=".65"/><path d="M3 19c.6-3 2.8-4.5 5.5-4.5S13.4 16 14 19z" fill="currentColor"/><path d="M15.2 14.7c2.4.2 4.2 1.6 4.8 4.3h-4.4c-.3-1.7-.2-3.2-.4-4.3z" fill="currentColor" opacity=".65"/></svg>',
    decorating: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="1.5" fill="none" stroke="currentColor" stroke-width="2.4"/><circle cx="9" cy="10" r="1.8" fill="currentColor"/><path d="M5 18l5-5 3.5 3.5L17 13l2 2v3z" fill="currentColor"/></svg>',
    exploring: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" stroke-width="2.4"/><path d="M15.5 8.5l-2 5-5 2 2-5z" fill="currentColor"/></svg>',
    check: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    close: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"/></svg>',
    season: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3v18M5 6l14 12M19 6L5 18M12 3l-2.5 3M12 3l2.5 3M12 21l-2.5-3M12 21l2.5-3" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round"/></svg>',
  };

  /* Season boundaries match society-plus.js seasonal outfits. */
  function seasonInfo(date = new Date()) {
    const month = date.getMonth() + 1;
    const year = date.getFullYear();
    if (month >= 3 && month <= 5) return { id: "spring", label: "Spring", key: `${year}-spring` };
    if (month >= 6 && month <= 8) return { id: "summer", label: "Summer", key: `${year}-summer` };
    if (month >= 9 && month <= 11) return { id: "fall", label: "Fall", key: `${year}-fall` };
    return { id: "winter", label: "Winter", key: `${month === 12 ? year : year - 1}-winter` };
  }

  function blankSeason() {
    return { pick: "", progress: { social: 0, decorating: 0, exploring: 0 }, claimed: {}, updatedAt: 0 };
  }
  function cleanSeason(raw) {
    const season = blankSeason();
    if (!raw || typeof raw !== "object") return season;
    if (AMBITIONS.some((a) => a.id === raw.pick)) season.pick = raw.pick;
    for (const a of AMBITIONS) {
      const value = Number(raw.progress?.[a.id] || 0);
      season.progress[a.id] = Number.isFinite(value) ? Math.max(0, Math.floor(value)) : 0;
    }
    if (raw.claimed && typeof raw.claimed === "object") {
      for (const [key, value] of Object.entries(raw.claimed)) if (value) season.claimed[key] = value;
    }
    season.updatedAt = Number(raw.updatedAt || 0) || 0;
    return season;
  }

  const state = {
    season: seasonInfo(),
    data: blankSeason(),
    root: null,
    fab: null,
    open: false,
    status: "",
    cloudMergedFor: "",
  };

  const $ = (selector, root = document) => root.querySelector(selector);
  const esc = (value) => { const n = document.createElement("span"); n.textContent = String(value ?? ""); return n.innerHTML; };
  const ambition = (id) => AMBITIONS.find((a) => a.id === id);

  function loadLocal() {
    try {
      const raw = JSON.parse(localStorage.getItem(STORE_KEY) || "null");
      if (raw && raw.key === state.season.key) state.data = cleanSeason(raw.data);
    } catch (e) { /* fresh season */ }
  }
  function saveLocal() {
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify({ key: state.season.key, data: state.data }));
    } catch (e) { /* progress still shows this session */ }
  }
  function saveCloud() {
    // society-plus owns players/{uid}.gameplay; merge our slice into its
    // state so its debounced save carries it. Only after its profile load
    // (gameplay.daily exists once ensureDaily has run), or the load would
    // overwrite the patch.
    const wardrobe = window.__snugWardrobe;
    if (!wardrobe?.updateGameplay || !wardrobe.profile?.().gameplay?.daily) return;
    const snapshot = JSON.parse(JSON.stringify(state.data));
    wardrobe.updateGameplay((gameplay) => ({
      ...gameplay,
      seasonAmbitions: { ...(gameplay.seasonAmbitions || {}), [state.season.key]: snapshot },
    }));
  }
  function mergeCloud() {
    const wardrobe = window.__snugWardrobe;
    const gameplay = wardrobe?.profile?.().gameplay;
    if (!gameplay?.daily) return;
    const uid = window.__snugSession?.uid || "local";
    const mark = `${uid}:${state.season.key}`;
    if (state.cloudMergedFor === mark) return;
    state.cloudMergedFor = mark;
    const cloud = cleanSeason(gameplay.seasonAmbitions?.[state.season.key]);
    if (cloud.updatedAt > state.data.updatedAt) {
      state.data = cloud;
      saveLocal();
      render();
    } else if (state.data.updatedAt > 0) {
      saveCloud();
    }
  }
  function persist() {
    state.data.updatedAt = Date.now();
    saveLocal();
    saveCloud();
  }

  /* ---------- Rewards ---------- */
  function awardShells(amount, message) {
    window.dispatchEvent(new CustomEvent("snug-award-coins", { detail: { amount, message } }));
  }
  function grantKeepsake(def) {
    const id = `season-${state.season.id}-${def.id}-keepsake`;
    const owned = window.__snugWardrobe?.inventory?.() || [];
    if (owned.includes(id)) return;
    window.dispatchEvent(new CustomEvent("snug-player-patch", {
      detail: (player) => {
        const inventory = [...new Set([...(player.inventory || player.owned || []), id])];
        return { ...player, inventory, owned: inventory };
      },
    }));
  }
  function checkMilestones(def) {
    const progress = state.data.progress[def.id];
    def.milestones.forEach((milestone, index) => {
      const claimKey = `${def.id}:${index}`;
      if (progress < milestone.goal || state.data.claimed[claimKey]) return;
      state.data.claimed[claimKey] = Date.now();
      awardShells(milestone.reward, `${state.season.label} ${def.name} · +${milestone.reward} shells`);
      if (index === def.milestones.length - 1) {
        grantKeepsake(def);
        state.status = `${def.keepsake} added to your collection.`;
      }
    });
  }

  /* ---------- Real action hooks ---------- */
  function record(ambitionId, amount = 1) {
    if (state.data.pick !== ambitionId) return;
    state.data.progress[ambitionId] += amount;
    checkMilestones(ambition(ambitionId));
    persist();
    render();
    syncFab();
  }
  window.addEventListener("snug-dialogue-complete", () => record("social", 1));
  window.addEventListener("snug-mail-sent", (event) => record("social", Math.max(1, Number(event.detail?.recipients || 1))));
  window.addEventListener("snug-enter-visit", () => record("social", 2));
  window.addEventListener("snug-wall-import", () => record("decorating", 1));
  window.addEventListener("snug-house-renovation", () => record("decorating", 2));
  window.addEventListener("snug-minigame-achievement", (event) => {
    const detail = event.detail || {};
    if (detail.phase === "participate" || detail.score == null) return;
    record("exploring", 1);
  });
  window.addEventListener("snug-fishing-loot", () => record("exploring", 1));
  window.addEventListener("snug-garden-harvest", () => record("exploring", 1));
  window.addEventListener("snug-photo-captured", () => record("exploring", 1));

  /* ---------- Season card UI ---------- */
  function build() {
    if (state.root) return;
    const root = document.createElement("section");
    root.className = "season-card";
    root.hidden = true;
    root.setAttribute("role", "dialog");
    root.setAttribute("aria-modal", "false");
    root.setAttribute("aria-label", "Season ambition");
    document.body.appendChild(root);
    state.root = root;
    root.addEventListener("click", onClick);
  }
  function buildFab() {
    if (state.fab) return;
    const fab = document.createElement("button");
    fab.type = "button";
    fab.className = "season-fab";
    fab.hidden = true;
    fab.setAttribute("aria-label", "Season ambition");
    fab.addEventListener("click", () => (state.open ? close() : open()));
    document.body.appendChild(fab);
    state.fab = fab;
    syncFab();
  }
  function syncFab() {
    if (!state.fab) return;
    const badge = state.data.pick ? "" : "!";
    state.fab.innerHTML = `${ICONS.season}<b>Season</b>${badge ? `<span>${badge}</span>` : ""}`;
  }
  function open() {
    build();
    mergeCloud();
    state.open = true;
    state.root.hidden = false;
    render();
    requestAnimationFrame(() => state.root.classList.add("is-open"));
  }
  function close() {
    state.open = false;
    state.status = "";
    if (!state.root) return;
    state.root.classList.remove("is-open");
    setTimeout(() => { if (state.root && !state.open) state.root.hidden = true; }, 200);
  }
  function milestoneRows(def) {
    const progress = state.data.progress[def.id];
    return def.milestones.map((milestone, index) => {
      const claimed = Boolean(state.data.claimed[`${def.id}:${index}`]);
      const last = index === def.milestones.length - 1;
      return `<li class="${claimed ? "is-done" : ""}">
        <span class="season-mark">${claimed ? ICONS.check : ""}</span>
        <span class="season-milestone-label">${esc(milestone.label)}</span>
        <b>+${milestone.reward}${last ? ` · ${esc(def.keepsake)}` : ""}</b>
      </li>`;
    }).join("");
  }
  function render() {
    if (!state.root || !state.open) return;
    const tiles = AMBITIONS.map((def) => {
      const picked = state.data.pick === def.id;
      const progress = state.data.progress[def.id];
      const topGoal = def.milestones[def.milestones.length - 1].goal;
      const finished = Boolean(state.data.claimed[`${def.id}:${def.milestones.length - 1}`]);
      return `<article class="season-tile ${picked ? "is-picked" : ""}">
        <header>${ICONS[def.id]}<div><b>${esc(def.name)}</b><small>${esc(def.line)}</small></div></header>
        <ul>${milestoneRows(def)}</ul>
        ${picked || progress ? `<div class="season-progress"><i><span style="width:${Math.min(100, progress / topGoal * 100)}%"></span></i><small>${Math.min(progress, topGoal)} / ${topGoal}</small></div>` : ""}
        <button type="button" data-season-pick="${def.id}" ${picked ? "disabled" : ""}>${picked ? (finished ? "Finished" : "Your ambition") : "Pick"}</button>
      </article>`;
    }).join("");
    state.root.innerHTML = `
      <div class="season-grabber" aria-hidden="true"></div>
      <header class="season-head">
        <div><small>Cyclical City</small><b>${esc(state.season.label)} ambition</b></div>
        <button type="button" class="season-close" data-season-close aria-label="Close">${ICONS.close}</button>
      </header>
      <div class="season-tiles">${tiles}</div>
      ${state.status ? `<p class="season-status" role="status">${esc(state.status)}</p>` : ""}
    `;
  }
  function onClick(event) {
    const button = event.target.closest("button");
    if (!button) return;
    if (button.matches("[data-season-close]")) { close(); return; }
    const pick = button.dataset.seasonPick;
    if (pick && ambition(pick)) {
      state.data.pick = pick;
      state.status = "";
      persist();
      render();
      syncFab();
    }
  }

  /* ---------- Entry point + sync loop ---------- */
  function tick() {
    const nowSeason = seasonInfo();
    if (nowSeason.key !== state.season.key) {
      state.season = nowSeason;
      state.data = blankSeason();
      state.cloudMergedFor = "";
      loadLocal();
      render();
      syncFab();
    }
    buildFab();
    const mode = window.__snugWorld?.mode;
    const startOpen = document.documentElement.classList.contains("snug-start-open");
    state.fab.hidden = !(mode === "village" || mode === "house") || startOpen;
    if (state.fab.hidden && state.open) close();
    mergeCloud();
  }
  loadLocal();
  build();
  tick();
  setInterval(tick, 1200);

  window.__snugSeasonAmbitions = { open, close, record };
})();
