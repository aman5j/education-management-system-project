
import "./PrintLayoutGuides.css";

const PrintLayoutGuides = ({
  pageWidth,
  pageHeight,
  zoom = 1,
  margins,
  bleed = 0,
  showSafeArea = true,
  showBleed = true,
}) => {
  const width = Number(pageWidth) || 0;
  const height = Number(pageHeight) || 0;
  const scale = Math.max(0.1, Number(zoom) || 1);

  const left = Math.max(0, Number(margins?.left) || 0);
  const right = Math.max(0, Number(margins?.right) || 0);
  const top = Math.max(0, Number(margins?.top) || 0);
  const bottom = Math.max(0, Number(margins?.bottom) || 0);
  const bleedSize = Math.max(0, Number(bleed) || 0);

  const safeWidth = width - left - right;
  const safeHeight = height - top - bottom;

  const validSafeArea =
    safeWidth > 0 &&
    safeHeight > 0 &&
    left + right < width &&
    top + bottom < height;

  return (
    <div
      className="de-print-guides"
      style={{
        width: `${width * scale}px`,
        height: `${height * scale}px`,
      }}
      aria-hidden="true"
    >
      {showSafeArea && validSafeArea && (
        <div
          className="de-safe-area-guide"
          style={{
            left: `${left * scale}px`,
            top: `${top * scale}px`,
            width: `${safeWidth * scale}px`,
            height: `${safeHeight * scale}px`,
          }}
        />
      )}

      {showBleed && bleedSize > 0 && (
        <div
          className="de-bleed-guide"
          style={{
            inset: `${-bleedSize * scale}px`,
          }}
        />
      )}
    </div>
  );
};

export default PrintLayoutGuides;
