
export const GRID_SPACINGS = [5, 10, 20, 25, 50];

export const DEFAULT_GRID_SPACING = 20;

export const clampZoom = (value, min = 0.1, max = 2) => {
  const number = Number(value);

  if (!Number.isFinite(number)) return min;

  return Math.min(max, Math.max(min, number));
};

export const snapCoordinateToGrid = (value, spacing) => {
  const coordinate = Number(value);
  const grid = Number(spacing);

  if (!Number.isFinite(coordinate) || !Number.isFinite(grid) || grid <= 0) {
    return coordinate || 0;
  }

  return Math.round(coordinate / grid) * grid;
};

export const getFitZoom = ({
  workspaceWidth,
  workspaceHeight,
  pageWidth,
  pageHeight,
  padding = 48,
  minZoom = 0.1,
  maxZoom = 2,
} = {}) => {
  const availableWidth = Number(workspaceWidth) - padding;
  const availableHeight = Number(workspaceHeight) - padding;
  const width = Number(pageWidth);
  const height = Number(pageHeight);

  if (
    !Number.isFinite(availableWidth) ||
    !Number.isFinite(availableHeight) ||
    !Number.isFinite(width) ||
    !Number.isFinite(height) ||
    availableWidth <= 0 ||
    availableHeight <= 0 ||
    width <= 0 ||
    height <= 0
  ) {
    return 0.65;
  }

  return clampZoom(
    Math.min(availableWidth / width, availableHeight / height),
    minZoom,
    maxZoom
  );
};
