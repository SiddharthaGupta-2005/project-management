const FORBIDDEN_KEYS = new Set(["__proto__", "constructor", "prototype"]);

function isForbiddenKey(key) {
  return key.startsWith("$") || key.includes(".") || FORBIDDEN_KEYS.has(key);
}

export function sanitizeValue(value, seen = new WeakSet()) {
  if (value === null || typeof value !== "object") {
    return;
  }

  if (
    value instanceof Date ||
    value instanceof RegExp ||
    Buffer.isBuffer(value)
  ) {
    return;
  }

  if (seen.has(value)) {
    return;
  }
  seen.add(value);

  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i += 1) {
      sanitizeValue(value[i], seen);
    }
    return;
  }

  for (const key of Object.keys(value)) {
    if (!Object.prototype.hasOwnProperty.call(value, key)) {
      continue;
    }

    if (isForbiddenKey(key)) {
      delete value[key];
      continue;
    }

    sanitizeValue(value[key], seen);
  }
}

export const sanitizeRequest = (req, _res, next) => {
  const seen = new WeakSet();

  if (req.body && typeof req.body === "object") {
    sanitizeValue(req.body, seen);
  }
  if (req.params && typeof req.params === "object") {
    sanitizeValue(req.params, seen);
  }
  if (req.query && typeof req.query === "object") {
    sanitizeValue(req.query, seen);
  }

  next();
};
