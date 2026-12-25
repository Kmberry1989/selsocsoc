// Canonical game-side World Editor v1 import contract.
export const FORMAT = 'cylindric-world-layout';
export const FORMAT_VERSION = 1;
export const WORLD_X_LIMIT = 36;
export const WORLD_Z_LIMIT = 34;
const finite = (value) => (typeof value === 'number' || (typeof value === 'string' && value.trim() !== '')) && Number.isFinite(Number(value));
const clampX = (value) => Math.max(-WORLD_X_LIMIT, Math.min(WORLD_X_LIMIT, Number(value)));
const clampZ = (value) => Math.max(-WORLD_Z_LIMIT, Math.min(WORLD_Z_LIMIT, Number(value)));

export function layoutIssues(data) {
  if (!data || data.format !== FORMAT || data.version !== FORMAT_VERSION || data.units !== 'meters' || !Array.isArray(data.objects)) {
    return ['Expected cylindric-world-layout v1, meters, and an objects array.'];
  }
  const ids = new Set();
  const issues = [];
  data.objects.forEach((object, index) => {
    const label = typeof object?.id === 'string' && object.id ? object.id : 'object[' + index + ']';
    if (!object || typeof object.id !== 'string' || !object.id.trim()) {
      issues.push(label + ': missing id');
      return;
    }
    if (ids.has(object.id)) issues.push(label + ': duplicate id');
    ids.add(object.id);
    if (typeof object.type !== 'string' || !object.type.trim()) issues.push(label + ': missing type');
    for (const field of ['x','y','z','rotY','scale']) {
      if (!finite(object[field])) issues.push(label + ': invalid ' + field);
    }
    if (finite(object.scale) && Number(object.scale) <= 0) issues.push(label + ': scale must be positive');
    if (object.props != null && (typeof object.props !== 'object' || Array.isArray(object.props))) issues.push(label + ': invalid props');
  });
  return issues;
}

export function normalize(record, clampToWalkableBounds = false) {
  return {
    ...record,
    x: clampToWalkableBounds ? clampX(record.x) : Number(record.x),
    y: Math.max(-12, Math.min(24, Number(record.y))),
    z: clampToWalkableBounds ? clampZ(record.z) : Number(record.z),
    rotY: Number(record.rotY),
    scale: Math.max(0.05, Math.min(8, Number(record.scale))),
    props: record.props || {},
  };
}

// World Editor data layers (biomePaint, npcPaths, triggerZones) are validated
// here. Invalid entries are dropped; missing/empty layers leave systems inert.
const BIOME_NAMES = ['Clover Commons', 'Whispering Wood', 'Sunmeadow', 'Pondmarsh'];
const NPC_ROSTER = ['Mayor Mayor', 'Gideon', 'Lyla Lens', 'Chip Chance', 'Barnaby Bargain', 'Pip Parade', 'Agnes Alley', 'Dottie Daly', 'Peggy Plank', 'Mr. Buck Coinsworth', 'Fern Bramble', 'Stanley Stamp', 'Bobby Gill', 'Tilly Turner'];
export function sanitizeLayers(data, npcNames = []) {
  const roster = new Set([...NPC_ROSTER, ...npcNames.filter((name) => typeof name === "string" && name)]);
  const out = { biomePaint: [], npcPaths: [], triggerZones: [] };
  if (!data || typeof data !== 'object') return out;
  if (Array.isArray(data.biomePaint)) {
    for (const d of data.biomePaint) {
      if (!d || !finite(d.x) || !finite(d.z) || !finite(d.radius) || Number(d.radius) <= 0) continue;
      if (!BIOME_NAMES.includes(d.biome)) continue;
      const strength = Math.min(1, Math.max(0.1, Number(d.strength) || 0.5));
      out.biomePaint.push({ x: Number(d.x), z: Number(d.z), radius: Number(d.radius), biome: d.biome, strength });
    }
  }
  if (Array.isArray(data.npcPaths)) {
    for (const p of data.npcPaths) {
      if (!p || typeof p.id !== 'string' || !p.id || typeof p.npc !== 'string' || !roster.has(p.npc)) continue;
      if (!Array.isArray(p.waypoints) || p.waypoints.length < 2) continue;
      const waypoints = [];
      for (const w of p.waypoints) {
        if (!w || !finite(w.x) || !finite(w.z)) continue;
        waypoints.push({ x: Number(w.x), z: Number(w.z) });
      }
      if (waypoints.length < 2) continue;
      out.npcPaths.push({ id: p.id, name: typeof p.name === 'string' ? p.name : p.id, npc: p.npc, loop: p.loop !== false, waypoints });
    }
  }
  if (Array.isArray(data.triggerZones)) {
    for (const z of data.triggerZones) {
      if (!z || typeof z.id !== 'string' || !z.id || !finite(z.x) || !finite(z.z)) continue;
      if (z.shape !== 'rect' && z.shape !== 'circle') continue;
      if (z.shape === 'rect' && (!finite(z.width) || !finite(z.depth) || Number(z.width) <= 0 || Number(z.depth) <= 0)) continue;
      if (z.shape === 'circle' && (!finite(z.radius) || Number(z.radius) <= 0)) continue;
      if (!['dialogue', 'quest', 'sound', 'camera'].includes(z.event)) continue;
      out.triggerZones.push({
        id: z.id, name: typeof z.name === 'string' ? z.name : z.id,
        shape: z.shape, x: Number(z.x), z: Number(z.z),
        width: Number(z.width) || 0, depth: Number(z.depth) || 0, radius: Number(z.radius) || 0,
        event: z.event, config: (z.config && typeof z.config === 'object' && !Array.isArray(z.config)) ? z.config : {},
      });
    }
  }
  return out;
}

export function mergeLayout(defaultLayout, candidate = undefined, { npcNames = [] } = {}) {
  const defaultIssues = layoutIssues(defaultLayout);
  if (defaultIssues.length) return { defaultIssues, overrideIssues: [], defaults: [], effective: [], overridden: new Set(), ignoredIds: [], layers: sanitizeLayers(null) };
  const defaults = defaultLayout.objects.map((object) => normalize(object));
  const defaultById = new Map(defaults.map((object) => [object.id, object]));
  const overrideIssues = candidate === undefined ? [] : layoutIssues(candidate);
  const override = candidate !== undefined && !overrideIssues.length ? candidate : null;
  const overrideById = new Map();
  const ignoredIds = [];
  if (override) {
    for (const object of override.objects) {
      if (!defaultById.has(object.id)) {
        ignoredIds.push(object.id);
        continue;
      }
      const base = defaultById.get(object.id);
      overrideById.set(object.id, normalize({ ...base, ...object, props: { ...base.props, ...(object.props || {}) } }, true));
    }
  }
  return {
    defaultIssues, overrideIssues, defaults,
    effective: defaults.map((base) => overrideById.get(base.id) || base),
    overridden: new Set(overrideById.keys()),
    ignoredIds,
    layers: sanitizeLayers(override || defaultLayout, npcNames),
    source: override ? 'layout.json' : 'defaults',
  };
}
