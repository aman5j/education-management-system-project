import { useEffect, useRef, useState } from "react";
import { FiChevronLeft, FiChevronRight, FiImage } from "react-icons/fi";

import "./BannerPreview.css";

const SWIPE_DISTANCE = 50; // px a drag must travel to change the slide

const prefersReducedMotion = () =>
  typeof window !== "undefined" &&
  typeof window.matchMedia === "function" &&
  window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/**
 * Homepage banner slider used in the website preview.
 *
 * Props
 *  - slides    : [{ key, imageUrl, imageVersion }]  (same data as before)
 *  - autoPlay  : slide automatically (default true)
 *  - interval  : milliseconds per slide (default 5000)
 */
export default function BannerPreview({
  slides = [],
  autoPlay = true,
  interval = 5000,
}) {
  // Only slides that actually have an image are shown.
  const items = (Array.isArray(slides) ? slides : []).filter(
    (slide) => slide && slide.imageUrl
  );
  const count = items.length;

  const [index, setIndex] = useState(0);
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [dragOffset, setDragOffset] = useState(0);
  const [brokenImages, setBrokenImages] = useState({});
  const [reduceMotion] = useState(prefersReducedMotion);

  const startXRef = useRef(null);
  const offsetRef = useRef(0);
  const previousCountRef = useRef(count);

  // Never point past the last slide (e.g. after a slide is deleted).
  const safeIndex = count ? Math.min(index, count - 1) : 0;

  // When a slide is added in the editor, show it straight away.
  useEffect(() => {
    if (count > previousCountRef.current && previousCountRef.current > 0) {
      setIndex(count - 1);
    }

    previousCountRef.current = count;
  }, [count]);

  const paused = hovered || focused || dragging;
  const isPlaying = autoPlay && count > 1 && !paused && !reduceMotion;

  const goTo = (target) => {
    if (!count) return;
    setIndex((target + count) % count);
  };

  const showPrevious = () => goTo(safeIndex - 1);
  const showNext = () => goTo(safeIndex + 1);

  /* ---------------------------------------------------------------- */
  /* Auto play                                                         */
  /* ---------------------------------------------------------------- */

  useEffect(() => {
    if (!isPlaying) return undefined;

    const timer = window.setTimeout(() => {
      setIndex((current) => (Math.min(current, count - 1) + 1) % count);
    }, interval);

    return () => window.clearTimeout(timer);
  }, [isPlaying, safeIndex, count, interval]);

  /* ---------------------------------------------------------------- */
  /* Swipe / drag                                                      */
  /* ---------------------------------------------------------------- */

  const handlePointerDown = (event) => {
    if (count < 2 || event.button > 0) return;
    if (event.target.closest("button")) return;

    startXRef.current = event.clientX;
    offsetRef.current = 0;
    setDragging(true);
    setDragOffset(0);

    event.currentTarget.setPointerCapture?.(event.pointerId);
  };

  const handlePointerMove = (event) => {
    if (startXRef.current === null) return;

    offsetRef.current = event.clientX - startXRef.current;
    setDragOffset(offsetRef.current);
  };

  const finishDrag = () => {
    if (startXRef.current === null) return;

    const distance = offsetRef.current;

    startXRef.current = null;
    offsetRef.current = 0;
    setDragging(false);
    setDragOffset(0);

    if (distance <= -SWIPE_DISTANCE) showNext();
    else if (distance >= SWIPE_DISTANCE) showPrevious();
  };

  const handleKeyDown = (event) => {
    if (event.key === "ArrowLeft") {
      event.preventDefault();
      showPrevious();
    }

    if (event.key === "ArrowRight") {
      event.preventDefault();
      showNext();
    }
  };

  /* ---------------------------------------------------------------- */
  /* Empty state                                                       */
  /* ---------------------------------------------------------------- */

  if (!count) {
    return (
      <section className="bp">
        <div className="bp-stage">
          <div className="bp-empty">
            <span className="bp-empty-icon">
              <FiImage />
            </span>
            <strong>Homepage Banner Preview</strong>
            <span>Upload banner slides from the Banner section.</span>
          </div>
        </div>
      </section>
    );
  }

  /* ---------------------------------------------------------------- */
  /* Slider                                                            */
  /* ---------------------------------------------------------------- */

  return (
    <section
      className={`bp ${dragging ? "is-dragging" : ""}`}
      style={{ "--bp-interval": `${interval}ms` }}
      tabIndex={0}
      role="region"
      aria-roledescription="carousel"
      aria-label="Homepage banner"
      onKeyDown={handleKeyDown}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      onFocus={(event) => {
        // Pause only for keyboard focus, not after a mouse click.
        if (event.target.matches?.(":focus-visible")) setFocused(true);
      }}
      onBlur={() => setFocused(false)}
    >
      <div
        className="bp-stage"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={finishDrag}
        onPointerCancel={finishDrag}
      >
        <div
          className="bp-track"
          style={{
            transform: `translate3d(calc(${-safeIndex * 100}% + ${dragOffset}px), 0, 0)`,
          }}
        >
          {items.map((slide, slideIndex) => {
            const isActive = slideIndex === safeIndex;
            const isBroken = brokenImages[slide.imageUrl];

            return (
              <div
                className={`bp-slide ${isActive ? "is-active" : ""}`}
                key={slide.key || slideIndex}
                role="group"
                aria-roledescription="slide"
                aria-label={`${slideIndex + 1} of ${count}`}
                aria-hidden={!isActive}
              >
                {isBroken ? (
                  <div className="bp-slide-error">
                    <FiImage />
                    <span>Image could not be loaded</span>
                  </div>
                ) : (
                  <img
                    key={`${slide.key}-${slide.imageVersion || ""}`}
                    className="bp-image"
                    src={slide.imageUrl}
                    alt={`Homepage banner slide ${slideIndex + 1}`}
                    draggable={false}
                    decoding="async"
                    onError={(event) => {
                      console.error("Website preview banner failed:", {
                        slide: slideIndex + 1,
                        imageUrl: event.currentTarget.src,
                        version: slide.imageVersion,
                      });

                      setBrokenImages((current) => ({
                        ...current,
                        [slide.imageUrl]: true,
                      }));
                    }}
                  />
                )}
              </div>
            );
          })}
        </div>

        {count > 1 && (
          <>
            <button
              type="button"
              className="bp-arrow bp-arrow--previous"
              onClick={showPrevious}
              aria-label="Previous banner slide"
            >
              <FiChevronLeft />
            </button>

            <button
              type="button"
              className="bp-arrow bp-arrow--next"
              onClick={showNext}
              aria-label="Next banner slide"
            >
              <FiChevronRight />
            </button>

            <div className="bp-dots">
              {items.map((slide, slideIndex) => {
                const isActive = slideIndex === safeIndex;

                return (
                  <button
                    type="button"
                    key={slide.key || slideIndex}
                    className={`bp-dot ${isActive ? "is-active" : ""}`}
                    aria-label={`Show banner slide ${slideIndex + 1}`}
                    aria-current={isActive}
                    onClick={() => goTo(slideIndex)}
                  >
                    {isActive && (
                      <span
                        // Remount on every slide so the progress restarts.
                        key={`${safeIndex}-${isPlaying}`}
                        className={`bp-dot-fill ${
                          isPlaying ? "is-running" : ""
                        }`}
                      />
                    )}
                  </button>
                );
              })}
            </div>
          </>
        )}
      </div>
    </section>
  );
}
