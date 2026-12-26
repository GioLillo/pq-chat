// ui/check-crypto.js: clear messages for common mistakes while crypto.js is being written.
//
// It wraps the functions of crypto.js and checks only the SHAPE of what they return
// (the names and types documented in crypto.js), never whether the values are correct.
// Example: "pqKeygen must return { pk, sk }, but sk is missing or is not a Uint8Array."

const BYTES = 'a Uint8Array';
const SHAPES = {
  pqKeygen: ['pk', 'sk'], pqEncaps: ['K', 'ct'], pqDecaps: BYTES,
  classicKeygen: ['pk', 'sk'], classicEncaps: ['K', 'ct'], classicDecaps: BYTES,
  combine: BYTES,
  demEncrypt: ['iv', 'c'], demDecrypt: 'a string',
};

function check(name, value) {
  const shape = SHAPES[name];
  if (Array.isArray(shape)) {
    const wrong = shape.find(key => !(value?.[key] instanceof Uint8Array));
    if (wrong) throw new Error(`${name} must return { ${shape.join(', ')} }, but ${wrong} is missing or is not a Uint8Array.`);
  } else if (shape === BYTES ? !(value instanceof Uint8Array) : typeof value !== 'string') {
    throw new Error(`${name} must return ${shape}.`);
  }
  return value;
}

// Returns a copy of the module in which the functions above are checked.
export function checked(module) {
  const out = { ...module };
  for (const name of Object.keys(SHAPES)) {
    const isAsync = name.startsWith('dem');
    out[name] = isAsync
      ? async (...args) => check(name, await module[name](...args))
      : (...args) => check(name, module[name](...args));
  }
  return out;
}
