import "./SmartAlignmentGuides.css";

const SmartAlignmentGuides = ({
  guides,
  pageWidth,
  pageHeight,
}) => {
  if (!guides || (!guides.x?.length && !guides.y?.length)) {
    return null;
  }

  return (
    <svg
      className="de-smart-guides"
      viewBox={`0 0 ${pageWidth} ${pageHeight}`}
      preserveAspectRatio="none"
      aria-hidden="true"
    >
      {guides.x?.map((position, index) => (
        <line
          key={`x-${index}`}
          x1={position}
          y1="0"
          x2={position}
          y2={pageHeight}
          className="de-smart-guide-line"
        />
      ))}

      {guides.y?.map((position, index) => (
        <line
          key={`y-${index}`}
          x1="0"
          y1={position}
          x2={pageWidth}
          y2={position}
          className="de-smart-guide-line"
        />
      ))}
    </svg>
  );
};

export default SmartAlignmentGuides;
