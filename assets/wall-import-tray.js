/* Selfie Social Society — in-room wall import tray.
 * Inside your home (house mode), drop a photo or texture straight onto
 * the wall: framed photo or wallpaper, no separate editor trip.
 * Framed imports save through the same paintings collection and
 * houses/{uid}.paintings list the Painting Studio uses; wallpaper
 * saves to houses/{uid}.wallpaperImage. A local copy keeps the wall
 * dressed offline and signed out.
 */
(() => {
  if (window.__snugWallImportTray) return;
  window.__snugWallImportTray = true;

  const STORE_KEY = "snug-wall-imports-v1";
  const MAX_IMAGE_CHARS = 760000; // same cap as painting-mode.js
  const SLOTS = [
    [-3.9, 2.7], [-1.3, 2.7], [1.3, 2.7], [3.9, 2.7],
    [-3.9, 1.15], [-1.3, 1.15], [1.3, 1.15], [3.9, 1.15],
  ];

  const state = {
    session: null,
    root: null,
    fab: null,
    open: false,
    pending: null,      // { kind: "framed"|"wallpaper", title, imageData }
    status: "",
    busy: false,
    data: loadLocal(),
    group: null,
    groupScene: null,
    signature: "",
    pulledFor: "",
  };

  const $ = (selector, root = document) => root.querySelector(selector);
  const esc = (value) => { const n = document.createElement("span"); n.textContent = String(value ?? ""); return n.innerHTML; };
  const safeImage = (value) =>
    typeof value === "string" && value.length <= MAX_IMAGE_CHARS && /^data:image\/jpeg;base64,[a-z0-9+/=]+$/i.test(value) ? value : "";

  function loadLocal() {
    try {
      const raw = JSON.parse(localStorage.getItem(STORE_KEY) || "null");
      if (raw && typeof raw === "object") {
        return {
          framed: Array.isArray(raw.framed)
            ? raw.framed.filter((f) => f && safeImage(f.imageData)).slice(0, SLOTS.length)
            : [],
          wallpaper: safeImage(raw.wallpaper) || null,
        };
      }
    } catch (e) { /* fresh wall */ }
    return { framed: [], wallpaper: null };
  }
  function saveLocal() {
    try { localStorage.setItem(STORE_KEY, JSON.stringify(state.data)); } catch (e) { /* wall still shows this session */ }
  }

  /* ---------- Firestore (same REST pattern as painting-mode.js) ---------- */
  function firebaseValue(value) {
    if (value === null || value === undefined) return { nullValue: null };
    if (typeof value === "boolean") return { booleanValue: value };
    if (typeof value === "number") return Number.isInteger(value) ? { integerValue: String(value) } : { doubleValue: value };
    if (typeof value === "string") return { stringValue: value };
    if (Array.isArray(value)) return { arrayValue: { values: value.map(firebaseValue) } };
    return { mapValue: { fields: Object.fromEntries(Object.entries(value).map(([k, v]) => [k, firebaseValue(v)])) } };
  }
  function decodeValue(value = {}) {
    if ("stringValue" in value) return value.stringValue;
    if ("integerValue" in value) return Number(value.integerValue);
    if ("doubleValue" in value) return Number(value.doubleValue);
    if ("booleanValue" in value) return value.booleanValue;
    if ("nullValue" in value) return null;
    if (value.arrayValue) return (value.arrayValue.values || []).map(decodeValue);
    if (value.mapValue) return Object.fromEntries(Object.entries(value.mapValue.fields || {}).map(([k, v]) => [k, decodeValue(v)]));
    return null;
  }
  const decodeFields = (fields) => Object.fromEntries(Object.entries(fields || {}).map(([k, v]) => [k, decodeValue(v)]));
  async function headers() {
    if (!state.session?.user) throw new Error("offline");
    return { "Content-Type": "application/json", Authorization: `Bearer ${await state.session.user.getIdToken()}` };
  }
  const project = () => state.session?.projectId || state.session?.app?.options?.projectId;
  const docsBase = () => `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(project())}/databases/(default)/documents`;

  async function patchDoc(url, fields, mask) {
    const query = mask ? `?${mask.map((f) => `updateMask.fieldPaths=${encodeURIComponent(f)}`).join("&")}` : "";
    const response = await fetch(`${url}${query}`, {
      method: "PATCH",
      headers: await headers(),
      body: JSON.stringify({ fields: Object.fromEntries(Object.entries(fields).map(([k, v]) => [k, firebaseValue(v)])) }),
    });
    if (!response.ok) throw new Error(`save ${response.status}`);
  }
  async function getDoc(url) {
    const response = await fetch(url, { headers: await headers() });
    if (response.status === 404) return null;
    if (!response.ok) throw new Error(`load ${response.status}`);
    return decodeFields((await response.json()).fields);
  }

  // Pull the saved wall once per signed-in player; local copy wins ties
  // only when the cloud has nothing (first import on this device).
  async function pullCloud() {
    const uid = state.session?.uid;
    if (!uid || state.pulledFor === uid) return;
    state.pulledFor = uid;
    try {
      const house = await getDoc(`${docsBase()}/houses/${encodeURIComponent(uid)}`);
      if (!house) return;
      let changed = false;
      if (!state.data.wallpaper && safeImage(house.wallpaperImage)) {
        state.data.wallpaper = house.wallpaperImage; changed = true;
      }
      const hungIds = Array.isArray(house.paintings) ? house.paintings.filter((id) => typeof id === "string") : [];
      const known = new Set(state.data.framed.map((f) => f.id));
      for (const id of hungIds) {
        if (known.has(id) || state.data.framed.length >= SLOTS.length) continue;
        const painting = await getDoc(`${docsBase()}/paintings/${encodeURIComponent(id)}`).catch(() => null);
        if (painting && safeImage(painting.imageData)) {
          state.data.framed.push({ id, title: painting.title || "Photo", imageData: painting.imageData });
          changed = true;
        }
      }
      if (changed) { saveLocal(); state.signature = ""; render(); }
    } catch (e) { /* offline: local wall stands */ }
  }

  async function pushFramed(item) {
    const uid = state.session?.uid;
    if (!uid) return false;
    await patchDoc(`${docsBase()}/paintings/${encodeURIComponent(item.id)}`, {
      ownerUid: uid,
      ownerName: state.session.playerName || "Neighbor",
      viewerUids: [uid],
      title: item.title,
      imageData: item.imageData,
      createdAt: Date.now(),
    });
    const house = await getDoc(`${docsBase()}/houses/${encodeURIComponent(uid)}`).catch(() => null);
    const hung = Array.isArray(house?.paintings) ? house.paintings.filter((id) => typeof id === "string") : [];
    if (!hung.includes(item.id)) hung.push(item.id);
    await patchDoc(`${docsBase()}/houses/${encodeURIComponent(uid)}`, { paintings: hung.slice(0, 18) }, ["paintings"]);
    return true;
  }
  async function pushWallpaper(imageData) {
    const uid = state.session?.uid;
    if (!uid) return false;
    await patchDoc(`${docsBase()}/houses/${encodeURIComponent(uid)}`, { wallpaperImage: imageData }, ["wallpaperImage"]);
    return true;
  }
  async function pushTakeDown(item) {
    const uid = state.session?.uid;
    if (!uid) return;
    const house = await getDoc(`${docsBase()}/houses/${encodeURIComponent(uid)}`).catch(() => null);
    const hung = (Array.isArray(house?.paintings) ? house.paintings : []).filter((id) => id !== item.id);
    await patchDoc(`${docsBase()}/houses/${encodeURIComponent(uid)}`, { paintings: hung.slice(0, 18) }, ["paintings"]);
  }

  /* ---------- Image intake ---------- */
  function readImage(file) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        URL.revokeObjectURL(url);
        const scale = Math.min(1, 720 / Math.max(img.naturalWidth, img.naturalHeight));
        const canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
        canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
        canvas.getContext("2d").drawImage(img, 0, 0, canvas.width, canvas.height);
        let data = canvas.toDataURL("image/jpeg", 0.78);
        if (data.length > MAX_IMAGE_CHARS) data = canvas.toDataURL("image/jpeg", 0.55);
        if (data.length > MAX_IMAGE_CHARS) reject(new Error("That image is too detailed to hang. Try a smaller one."));
        else resolve(data);
      };
      img.onerror = () => { URL.revokeObjectURL(url); reject(new Error("That file could not be read as an image.")); };
      img.src = url;
    });
  }

  /* ---------- 3D wall dressing (house mode) ---------- */
  let threePromise = null;
  async function getThree() {
    if (window.__snugThree?.BoxGeometry) return window.__snugThree;
    threePromise ||= import("./vendor/three/three.module.js");
    return threePromise;
  }
  function textureFrom(THREE, imageData) {
    const img = new Image();
    const texture = new THREE.Texture(img);
    img.onload = () => { texture.needsUpdate = true; };
    img.src = imageData;
    if ("colorSpace" in texture && THREE.SRGBColorSpace) texture.colorSpace = THREE.SRGBColorSpace;
    return texture;
  }
  function disposeGroup(group) {
    group.parent?.remove(group);
    group.traverse((node) => {
      node.geometry?.dispose?.();
      const mats = Array.isArray(node.material) ? node.material : node.material ? [node.material] : [];
      mats.forEach((m) => { m.map?.dispose?.(); m.dispose?.(); });
    });
  }
  async function syncWall() {
    const world = window.__snugWorld;
    const inHouse = world?.mode === "house" && world.scene;
    if (!inHouse) {
      if (state.group) { disposeGroup(state.group); state.group = null; state.groupScene = null; state.signature = ""; }
      return;
    }
    const signature = JSON.stringify([
      state.data.wallpaper ? state.data.wallpaper.length : 0,
      state.data.framed.map((f) => f.id),
    ]);
    if (state.group && state.groupScene === world.scene && state.signature === signature) return;
    let THREE;
    try { THREE = await getThree(); } catch (e) { return; }
    if (window.__snugWorld !== world || world.mode !== "house") return;
    if (state.group) disposeGroup(state.group);
    const group = new THREE.Group();
    group.name = "SnugWallImports";
    // Back wall: 11 x 5 at z = -5. Left wall: 10 x 5 at x = -5.5.
    if (state.data.wallpaper) {
      const backTex = textureFrom(THREE, state.data.wallpaper);
      backTex.wrapS = backTex.wrapT = THREE.RepeatWrapping;
      backTex.repeat.set(3, 1.5);
      const back = new THREE.Mesh(
        new THREE.PlaneGeometry(11, 5),
        new THREE.MeshStandardMaterial({ map: backTex, roughness: 0.95 })
      );
      back.position.set(0, 2.5, -4.92);
      group.add(back);
      const sideTex = textureFrom(THREE, state.data.wallpaper);
      sideTex.wrapS = sideTex.wrapT = THREE.RepeatWrapping;
      sideTex.repeat.set(3, 1.5);
      const side = new THREE.Mesh(
        new THREE.PlaneGeometry(10, 5),
        new THREE.MeshStandardMaterial({ map: sideTex, roughness: 0.95 })
      );
      side.position.set(-5.42, 2.5, 0);
      side.rotation.y = Math.PI / 2;
      group.add(side);
    }
    const frameMat = new THREE.MeshStandardMaterial({ color: 0x76513a, roughness: 0.8 });
    const matMat = new THREE.MeshStandardMaterial({ color: 0xfffaf0, roughness: 0.95 });
    state.data.framed.slice(0, SLOTS.length).forEach((item, i) => {
      const [x, y] = SLOTS[i];
      const frame = new THREE.Mesh(new THREE.BoxGeometry(1.9, 1.34, 0.07), frameMat);
      frame.position.set(x, y, -4.9);
      frame.castShadow = true;
      const mat = new THREE.Mesh(new THREE.PlaneGeometry(1.76, 1.2), matMat);
      mat.position.set(x, y, -4.86);
      const photo = new THREE.Mesh(
        new THREE.PlaneGeometry(1.62, 1.08),
        new THREE.MeshStandardMaterial({ map: textureFrom(THREE, item.imageData), roughness: 0.9 })
      );
      photo.position.set(x, y, -4.85);
      group.add(frame, mat, photo);
    });
    world.scene.add(group);
    state.group = group;
    state.groupScene = world.scene;
    state.signature = signature;
  }

  /* ---------- Tray UI ---------- */
  const ICONS = {
    frame: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="1.5" fill="none" stroke="currentColor" stroke-width="2.4"/><circle cx="9" cy="10" r="1.8" fill="currentColor"/><path d="M5 18l5-5 3.5 3.5L17 13l2 2v3z" fill="currentColor"/></svg>',
    wallpaper: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="3" width="13" height="18" rx="1.5" fill="none" stroke="currentColor" stroke-width="2.4"/><path d="M17 6h1.5a2.5 2.5 0 0 1 0 5H17" fill="none" stroke="currentColor" stroke-width="2.4"/><circle cx="8" cy="8" r="1.4" fill="currentColor"/><circle cx="13" cy="12" r="1.4" fill="currentColor"/><circle cx="8" cy="16" r="1.4" fill="currentColor"/></svg>',
    close: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"/></svg>',
  };

  function build() {
    if (state.root) return;
    const root = document.createElement("section");
    root.className = "wall-tray";
    root.hidden = true;
    root.setAttribute("role", "dialog");
    root.setAttribute("aria-modal", "false");
    root.setAttribute("aria-label", "Decorate wall");
    document.body.appendChild(root);
    state.root = root;
    root.addEventListener("click", onClick);
    root.addEventListener("change", onChange);
  }
  function buildFab() {
    if (state.fab) return;
    const fab = document.createElement("button");
    fab.type = "button";
    fab.className = "wall-tray-fab";
    fab.hidden = true;
    fab.setAttribute("aria-label", "Decorate wall");
    fab.innerHTML = `${ICONS.frame}<b>Decorate</b>`;
    fab.addEventListener("click", () => (state.open ? close() : open()));
    document.body.appendChild(fab);
    state.fab = fab;
  }
  function open() {
    build();
    state.open = true;
    state.root.hidden = false;
    render();
    requestAnimationFrame(() => state.root.classList.add("is-open"));
  }
  function close() {
    state.open = false;
    state.pending = null;
    state.status = "";
    if (!state.root) return;
    state.root.classList.remove("is-open");
    setTimeout(() => { if (state.root && !state.open) state.root.hidden = true; }, 200);
  }

  function render() {
    if (!state.root || !state.open) return;
    const pending = state.pending;
    const wallFull = state.data.framed.length >= SLOTS.length;
    state.root.innerHTML = `
      <div class="wall-tray-grabber" aria-hidden="true"></div>
      <header class="wall-tray-head">
        <b>Decorate</b>
        <button type="button" class="wall-tray-close" data-wall-close aria-label="Close">${ICONS.close}</button>
      </header>
      ${pending ? `
        <div class="wall-tray-preview">
          <img src="${pending.imageData}" alt="">
          <div class="wall-tray-preview-actions">
            <button type="button" class="wall-tray-primary" data-wall-confirm ${state.busy ? "disabled" : ""}>${pending.kind === "framed" ? "Hang" : "Apply"}</button>
            <button type="button" data-wall-cancel ${state.busy ? "disabled" : ""}>Cancel</button>
          </div>
        </div>` : `
        <div class="wall-tray-pick">
          <label class="wall-tray-tile ${wallFull ? "is-disabled" : ""}">
            ${ICONS.frame}<b>Framed photo</b>
            <input type="file" accept="image/*" data-wall-file="framed" ${wallFull ? "disabled" : ""}>
          </label>
          <label class="wall-tray-tile">
            ${ICONS.wallpaper}<b>Wallpaper</b>
            <input type="file" accept="image/*" data-wall-file="wallpaper">
          </label>
        </div>`}
      ${state.data.framed.length || state.data.wallpaper ? `
        <div class="wall-tray-hung">
          ${state.data.wallpaper ? `
            <figure>
              <img src="${state.data.wallpaper}" alt="">
              <button type="button" data-wall-clear-wallpaper aria-label="Remove wallpaper">${ICONS.close}</button>
            </figure>` : ""}
          ${state.data.framed.map((item) => `
            <figure>
              <img src="${item.imageData}" alt="${esc(item.title)}">
              <button type="button" data-wall-takedown="${esc(item.id)}" aria-label="Take down ${esc(item.title)}">${ICONS.close}</button>
            </figure>`).join("")}
        </div>` : ""}
      ${state.status ? `<p class="wall-tray-status" role="status">${esc(state.status)}</p>` : ""}
    `;
  }

  async function onChange(event) {
    const input = event.target.closest("[data-wall-file]");
    if (!input || !input.files?.[0]) return;
    const kind = input.dataset.wallFile;
    const file = input.files[0];
    try {
      const imageData = await readImage(file);
      state.pending = {
        kind,
        title: (file.name || "Photo").replace(/\.[^.]+$/, "").slice(0, 40) || "Photo",
        imageData,
      };
      state.status = "";
    } catch (error) {
      state.status = error instanceof Error ? error.message : "That image could not be read.";
    }
    render();
  }

  async function confirmPending() {
    const pending = state.pending;
    if (!pending || state.busy) return;
    state.busy = true;
    render();
    let cloud = false;
    try {
      if (pending.kind === "framed") {
        const uid = state.session?.uid || "local";
        const item = {
          id: `${uid}-${Date.now()}-${crypto.getRandomValues(new Uint32Array(1))[0].toString(36)}`,
          title: pending.title,
          imageData: pending.imageData,
        };
        state.data.framed = [...state.data.framed, item].slice(0, SLOTS.length);
        saveLocal();
        state.signature = "";
        cloud = await pushFramed(item).catch(() => false);
      } else {
        state.data.wallpaper = pending.imageData;
        saveLocal();
        state.signature = "";
        cloud = await pushWallpaper(pending.imageData).catch(() => false);
      }
      state.status = cloud ? "On the wall." : "On the wall. Saved on this device.";
      state.pending = null;
      window.dispatchEvent(new CustomEvent("snug-wall-import", { detail: { kind: pending.kind } }));
    } finally {
      state.busy = false;
      render();
      syncWall();
    }
  }

  async function onClick(event) {
    const button = event.target.closest("button");
    if (!button) return;
    if (button.matches("[data-wall-close]")) { close(); return; }
    if (button.matches("[data-wall-cancel]")) { state.pending = null; state.status = ""; render(); return; }
    if (button.matches("[data-wall-confirm]")) { confirmPending(); return; }
    if (button.matches("[data-wall-clear-wallpaper]")) {
      state.data.wallpaper = null;
      saveLocal();
      state.signature = "";
      state.status = "";
      render();
      syncWall();
      pushWallpaper("").catch(() => {});
      return;
    }
    if (button.dataset.wallTakedown) {
      const item = state.data.framed.find((f) => f.id === button.dataset.wallTakedown);
      state.data.framed = state.data.framed.filter((f) => f.id !== button.dataset.wallTakedown);
      saveLocal();
      state.signature = "";
      state.status = "";
      render();
      syncWall();
      if (item) pushTakeDown(item).catch(() => {});
    }
  }

  /* ---------- Entry points + sync loop ---------- */
  function syncEntry() {
    buildFab();
    const inHouse = window.__snugWorld?.mode === "house";
    const startOpen = document.documentElement.classList.contains("snug-start-open");
    state.fab.hidden = !inHouse || startOpen;
    if (!inHouse && state.open) close();
    // Same home banner the Painting Studio adds its Wall art button to.
    document.querySelectorAll(".home-banner").forEach((banner) => {
      if (banner.querySelector("[data-wall-tray-open]")) return;
      const button = document.createElement("button");
      button.type = "button";
      button.setAttribute("data-wall-tray-open", "");
      button.textContent = "Decorate";
      button.addEventListener("click", () => open());
      banner.appendChild(button);
    });
  }
  function tick() {
    syncEntry();
    syncWall();
    pullCloud();
  }
  setInterval(tick, 800);
  window.addEventListener("snug-session", (event) => { state.session = event.detail; });
  if (window.__snugSession) state.session = window.__snugSession;
  build();
  tick();

  window.__snugWallImportTray = { open, close };
})();
