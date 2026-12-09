const isModifierPressed = ({ ctrlKey, metaKey } = {}) =>
  Boolean(ctrlKey || metaKey);

export const getWorkspaceShortcutAction = (event = {}) => {
  const key = String(event.key || "").toLowerCase();
  const modifier = isModifierPressed(event);

  // Save is allowed even when an editor input is focused.
  if (modifier && key === "s") {
    return { action: "save", allowWhileTyping: true };
  }

  if (modifier && key === "0") {
    return { action: "fitPage" };
  }

  if (modifier && key === "1") {
    return { action: "zoom100" };
  }

  if (modifier && key === "z" && !event.shiftKey) {
    return { action: "undo" };
  }

  if (
    (modifier && key === "y") ||
    (modifier && key === "z" && event.shiftKey)
  ) {
    return { action: "redo" };
  }

  if (modifier && key === "d") {
    return { action: "duplicate" };
  }

  if (key === "home") {
    return { action: "fitPage" };
  }

  if (key === "+" || key === "=") {
    return { action: "zoomIn" };
  }

  if (key === "-") {
    return { action: "zoomOut" };
  }

  if (key === "delete" || key === "backspace") {
    return { action: "delete" };
  }

  const arrowKeys = [
    "arrowleft",
    "arrowright",
    "arrowup",
    "arrowdown",
  ];

  if (arrowKeys.includes(key)) {
    return {
      action: "nudge",
      direction: event.key,
      distance: event.shiftKey ? 10 : 1,
    };
  }

  return null;
};
