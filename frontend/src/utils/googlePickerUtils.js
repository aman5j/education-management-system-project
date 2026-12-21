export const extractPickedFileId = (data, pickerLib) => {
  if (!data || !pickerLib) {
    return { action: "unknown", fileId: "" };
  }

  const action = data[pickerLib.Response.ACTION];

  if (action === pickerLib.Action.CANCEL) {
    return { action: "cancel", fileId: "" };
  }

  if (action === pickerLib.Action.PICKED) {
    const docs = data[pickerLib.Response.DOCUMENTS];
    const firstDoc = Array.isArray(docs) ? docs[0] : null;
    const fileId = firstDoc?.[pickerLib.Document.ID];
    return {
      action: "picked",
      fileId: typeof fileId === "string" ? fileId.trim() : "",
    };
  }

  return { action: "other", fileId: "" };
};

export const isPickerSessionExpired = (expiresAt, nowMs = Date.now()) => {
  if (!expiresAt) return false;
  const parsed = Date.parse(expiresAt);
  if (!Number.isFinite(parsed)) return false;
  return parsed <= nowMs;
};
