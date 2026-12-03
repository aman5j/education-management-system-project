const isPlainObject = (value) => value !== null && typeof value === "object" && !Array.isArray(value);

export const deepEqual = (left, right) => {
  if (Object.is(left, right)) return true;
  if (!isPlainObject(left) || !isPlainObject(right)) return false;
  const leftKeys = Object.keys(left).sort();
  const rightKeys = Object.keys(right).sort();
  return leftKeys.length === rightKeys.length && leftKeys.every((key, index) =>
    key === rightKeys[index] && deepEqual(left[key], right[key]));
};

export const sameIndexKeys = (actual = {}, expected = {}) => {
  const actualEntries = Object.entries(actual);
  const expectedEntries = Object.entries(expected);
  return actualEntries.length === expectedEntries.length && actualEntries.every(([key, direction], index) =>
    expectedEntries[index]?.[0] === key && expectedEntries[index]?.[1] === direction);
};

export const matchesExpectedIndex = (actual, expected) =>
  Boolean(actual) && sameIndexKeys(actual.key, expected.key) &&
  actual.unique === true &&
  deepEqual(actual.partialFilterExpression || {}, expected.partialFilterExpression || {});

export const findExpectedIndex = (indexes, expected) => {
  const named = indexes.find((index) => index.name === expected.name);
  if (named) {
    return matchesExpectedIndex(named, expected)
      ? { status: "named", index: named }
      : { status: "name-conflict", index: named };
  }
  const equivalent = indexes.find((index) => matchesExpectedIndex(index, expected));
  return equivalent ? { status: "equivalent", index: equivalent } : { status: "missing" };
};
