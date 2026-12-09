
import "./WorkspaceGrid.css";

const WorkspaceGrid = ({
  spacing = 20,
  zoom = 1,
  offsetX = 0,
  offsetY = 0,
  visible = true,
}) => {
  if (!visible) return null;

  const safeSpacing = Math.max(1, Number(spacing) || 20);
  const safeZoom = Math.max(0.1, Number(zoom) || 1);
  const screenSpacing = safeSpacing * safeZoom;

  return (
    <div
      className="de-workspace-grid"
      aria-hidden="true"
      style={{
        backgroundSize: `${screenSpacing}px ${screenSpacing}px`,
        backgroundPosition: `${-offsetX}px ${-offsetY}px`,
      }}
    />
  );
};

export default WorkspaceGrid;
