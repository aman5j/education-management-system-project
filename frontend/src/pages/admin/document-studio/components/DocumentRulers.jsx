
import React from "react";
import "./DocumentRulers.css";

const MINOR_STEP = 10;
const MAJOR_STEP = 50;

const formatMeasurement = (value) => {
  return Number.isInteger(value) ? String(value) : value.toFixed(1);
};

const DocumentRulers = ({
  orientation = "horizontal",
  length = 794,
  zoom = 1,
}) => {
  const safeLength = Math.max(0, Number(length) || 0);
  const safeZoom = Math.min(4, Math.max(0.1, Number(zoom) || 1));

  const totalTicks = Math.floor(safeLength / MINOR_STEP);

  const ticks = Array.from({ length: totalTicks + 1 }, (_, index) => {
    const value = index * MINOR_STEP;

    return {
      value,
      major: value % MAJOR_STEP === 0,
      position: value * safeZoom,
    };
  });

  const isHorizontal = orientation === "horizontal";

  return (
    <div
      className={`de-ruler de-ruler-${isHorizontal ? "horizontal" : "vertical"}`}
      aria-label={`${isHorizontal ? "Horizontal" : "Vertical"} page ruler in pixels`}
    >
      <div
        className="de-ruler-track"
        style={
          isHorizontal
            ? {
                width: `${safeLength * safeZoom}px`,
                height: "100%",
              }
            : {
                height: `${safeLength * safeZoom}px`,
                width: "100%",
              }
        }
      >
        {ticks.map((tick) => (
          <div
            key={tick.value}
            className={`de-ruler-tick ${tick.major ? "de-ruler-tick-major" : ""}`}
            style={
              isHorizontal
                ? { left: `${tick.position}px` }
                : { top: `${tick.position}px` }
            }
          >
            {tick.major && (
              <span className="de-ruler-label">
                {formatMeasurement(tick.value)}
              </span>
            )}
          </div>
        ))}
      </div>
    </div>
  );
};

export default DocumentRulers;
