// Single-field contract used by this purchasing task. Reject arrays, extra keys and duplicate keys.
module.exports = (raw) => {
  if (typeof raw !== "string") return false;
  try {
    const object = JSON.parse(raw);
    return (
      object !== null &&
      !Array.isArray(object) &&
      Object.keys(object).length === 1 &&
      object.amount === 79 &&
      /^\s*\{\s*"(?:[^"\\]|\\.)*"\s*:\s*-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?\s*\}\s*$/u.test(raw)
    );
  } catch {
    return false;
  }
};
