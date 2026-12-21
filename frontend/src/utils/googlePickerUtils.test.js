import assert from "node:assert/strict";
import { test } from "node:test";

import {
  extractPickedFileId,
  isPickerSessionExpired,
} from "./googlePickerUtils.js";

const mockPickerLib = {
  Response: { ACTION: "action", DOCUMENTS: "docs" },
  Action: { CANCEL: "cancel", PICKED: "picked" },
  Document: { ID: "id" },
};

test("extractPickedFileId handles Picker cancellation cleanly", () => {
  const result = extractPickedFileId({ action: "cancel" }, mockPickerLib);
  assert.deepEqual(result, { action: "cancel", fileId: "" });
});

test("extractPickedFileId extracts trimmed file ID on selection", () => {
  const result = extractPickedFileId(
    { action: "picked", docs: [{ id: "  drive_video_123  " }] },
    mockPickerLib
  );
  assert.deepEqual(result, { action: "picked", fileId: "drive_video_123" });
});

test("extractPickedFileId handles empty or unknown responses safely", () => {
  assert.deepEqual(extractPickedFileId(null, mockPickerLib), {
    action: "unknown",
    fileId: "",
  });
  assert.deepEqual(extractPickedFileId({ action: "loaded" }, mockPickerLib), {
    action: "other",
    fileId: "",
  });
  assert.deepEqual(
    extractPickedFileId({ action: "picked", docs: [] }, mockPickerLib),
    { action: "picked", fileId: "" }
  );
});

test("isPickerSessionExpired detects expired tokens accurately", () => {
  const now = Date.parse("2026-12-21T07:00:00Z");
  assert.equal(isPickerSessionExpired("2026-12-21T06:59:59Z", now), true);
  assert.equal(isPickerSessionExpired("2026-12-21T07:00:00Z", now), true);
  assert.equal(isPickerSessionExpired("2026-12-21T07:30:00Z", now), false);
  assert.equal(isPickerSessionExpired("", now), false);
});
