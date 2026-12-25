// Validate a candidate GLB from Object Creator before dropping it into the game.
// No asset content is rewritten. This is a structural check, not a render or
// a proof of the exported object's physical dimensions.
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';

export function inspectGlb(buffer) {
  const errors = [], warnings = [];
  let document;
  if (buffer.length < 20 || buffer.readUInt32LE(0) !== 0x46546c67 || buffer.readUInt32LE(4) !== 2) {
    return { errors: ['Not a binary glTF 2.0 file.'], warnings, bytes: buffer.length, triangles: 0 };
  }
  const size = buffer.readUInt32LE(8);
  const jsonSize = buffer.readUInt32LE(12);
  if (size !== buffer.length || jsonSize % 4 !== 0 || jsonSize > buffer.length - 20 || buffer.readUInt32LE(16) !== 0x4e4f534a) {
    return { errors: ['Invalid file or JSON chunk length/type.'], warnings, bytes: buffer.length, triangles: 0 };
  }
  try { document = JSON.parse(buffer.subarray(20, 20 + jsonSize).toString('utf8').trim()); }
  catch { return { errors: ['GLB JSON chunk cannot be parsed.'], warnings, bytes: buffer.length, triangles: 0 }; }
  const record = value => value && typeof value === 'object' && !Array.isArray(value);
  const records = value => Array.isArray(value) && value.every(record);
  if (!record(document) || ['buffers', 'bufferViews', 'images', 'meshes', 'accessors'].some(
    key => key in document && !records(document[key])
  ) || document.meshes?.some(mesh => !records(mesh.primitives))) {
    return { errors: ['Invalid GLB document or collection.'], warnings, bytes: buffer.length, triangles: 0 };
  }
  if (document?.asset?.version !== '2.0') errors.push('Expected asset version 2.0.');
  for (const entry of [...(document.buffers || []), ...(document.images || [])]) {
    if ('uri' in entry && typeof entry.uri !== 'string') errors.push('Invalid resource URI.');
    else if (entry.uri && !entry.uri.startsWith('data:')) errors.push('External buffer or texture URI: ' + entry.uri);
  }
  let offset = 20 + jsonSize, binLength = 0;
  while (offset < buffer.length) {
    if (offset + 8 > buffer.length) { errors.push('Truncated GLB chunk header.'); break; }
    const len = buffer.readUInt32LE(offset), type = buffer.readUInt32LE(offset+4);
    if (len % 4 || len > buffer.length - offset - 8) { errors.push('Invalid GLB chunk data length.'); break; }
    if (type === 0x004e4942) binLength += len;
    offset += 8 + len;
  }
  const inlineBuffer = (document.buffers || [])[0];
  if (inlineBuffer && !inlineBuffer.uri && inlineBuffer.byteLength > binLength) errors.push('Embedded binary buffer exceeds GLB binary chunk.');
  for (const [i, view] of (document.bufferViews || []).entries()) {
    const source = document.buffers?.[view.buffer];
    if (!Number.isInteger(view.buffer) || !source) {
      errors.push('Invalid or missing buffer index on bufferView ' + i);
      continue;
    }
    const start = view.byteOffset ?? 0;
    if (!Number.isSafeInteger(start) || start < 0 || !Number.isSafeInteger(view.byteLength) ||
        view.byteLength <= 0 || !Number.isSafeInteger(source.byteLength) ||
        start + view.byteLength > source.byteLength) errors.push('Out-of-range bufferView ' + i);
  }
  const accessors = document.accessors || [];
  let triangles = 0, primitives = 0;
  const bounds = [];
  for (const mesh of document.meshes || []) {
    for (const prim of mesh.primitives || []) {
      primitives++;
      const position = accessors[prim.attributes?.POSITION];
      if (!position || position.type !== 'VEC3' || !Number.isInteger(position.count) || position.count <= 0) { errors.push('Primitive missing valid POSITION accessor.'); continue; }
      const count = prim.indices == null ? position.count : accessors[prim.indices]?.count;
      if (!Number.isInteger(count) || count < 0) { errors.push('Primitive missing valid index count.'); continue; }
      const mode = prim.mode ?? 4;
      if (mode === 4) triangles += Math.floor(count / 3);
      else if (mode === 5 || mode === 6) triangles += Math.max(0, count - 2);
      if (position.min?.length === 3 && position.max?.length === 3) bounds.push({ min: position.min, max: position.max });
    }
  }
  if (!primitives) errors.push('No mesh primitives found.');
  if (triangles > 25000) warnings.push('Above 25,000 source triangles (mobile target).');
  if (buffer.length > 2_000_000) warnings.push('Above 2 MB (mobile target).');
  if (!bounds.length) warnings.push('No POSITION bounds; review dimensions in the editor.');
  if (document.cameras?.length || document.extensions?.KHR_lights_punctual) warnings.push('Contains cameras/lights; remove unused helpers before export.');
  return { errors, warnings, bytes: buffer.length, triangles, primitives, localAccessorBounds: bounds };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const filenames = process.argv.slice(2).filter((arg) => arg !== '--strict');
  if (!filenames.length) {
    console.error('Usage: node scripts/check-creator-glb.mjs [--strict] candidate.glb');
    process.exitCode = 1;
  }
  for (const file of filenames) {
    try {
      const result = inspectGlb(fs.readFileSync(file));
      console.log(JSON.stringify({ file, ...result }, null, 2));
      if (result.errors.length || (process.argv.includes('--strict') && result.warnings.length)) process.exitCode = 1;
    } catch (error) {
      console.error(file + ': ' + error.message);
      process.exitCode = 1;
    }
  }
}
