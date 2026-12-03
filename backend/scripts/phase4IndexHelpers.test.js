import test from "node:test";
import assert from "node:assert/strict";
import { findExpectedIndex, matchesExpectedIndex, sameIndexKeys } from "./phase4IndexHelpers.js";

const expected = {
  name: "institute_settings_key_unique",
  key: { instituteId: 1, key: 1 },
};

test("recognizes an equivalent unique index under a different name", () => {
  const indexes = [{ name: "institute_key_unique", key: { instituteId: 1, key: 1 }, unique: true }];
  assert.deepEqual(findExpectedIndex(indexes, expected), { status: "equivalent", index: indexes[0] });
});

test("requires the exact key order, unique flag, and partial filter", () => {
  assert.equal(matchesExpectedIndex({ key: { key: 1, instituteId: 1 }, unique: true }, expected), false);
  assert.equal(matchesExpectedIndex({ key: expected.key, unique: false }, expected), false);
  assert.equal(matchesExpectedIndex({ key: expected.key, unique: true, partialFilterExpression: { key: { $exists: true } } }, expected), false);
  const filteredExpected = { ...expected, partialFilterExpression: { instituteId: { $type: "objectId" } } };
  assert.equal(matchesExpectedIndex({ key: filteredExpected.key, unique: true }, filteredExpected), false);
  assert.equal(matchesExpectedIndex({ key: filteredExpected.key, unique: true, partialFilterExpression: { instituteId: { $type: "objectId" } } }, filteredExpected), true);
});

test("blocks a conflicting expected name even if another index is equivalent", () => {
  const indexes = [
    { name: expected.name, key: { key: 1 }, unique: true },
    { name: "legacy_equivalent", key: expected.key, unique: true },
  ];
  assert.equal(findExpectedIndex(indexes, expected).status, "name-conflict");
});

test("detects legacy single-field indexes using exact ordered keys", () => {
  assert.equal(sameIndexKeys({ rollNo: 1 }, { rollNo: 1 }), true);
  assert.equal(sameIndexKeys({ instituteId: 1, rollNo: 1 }, { rollNo: 1 }), false);
  assert.equal(sameIndexKeys({ rollNo: 1, email: 1 }, { email: 1, rollNo: 1 }), false);
  assert.equal(sameIndexKeys({ rollNo: -1 }, { rollNo: 1 }), false);
});
