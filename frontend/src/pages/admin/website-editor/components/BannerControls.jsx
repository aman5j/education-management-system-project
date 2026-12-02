import { useEffect, useRef, useState } from "react";

import notification from "../../../../utils/notification";

import {
  FiPlus,
  FiImage,
  FiTrash2,
  FiUpload,
  FiChevronLeft,
  FiChevronRight,
  FiArrowLeft,
  FiArrowRight,
  FiRefreshCw,
  FiAlertCircle,
} from "react-icons/fi";

import "../banner.css";

const MAX_SLIDES = 10;
const MAX_SIZE_MB = 8;
const ALLOWED_TYPES = ["image/jpeg", "image/png", "image/webp"];

export default function BannerControls({
  slides = [],
  uploading = false,
  onUpload,
  onDelete,
  onReorder,
}) {
  const addInputRef = useRef(null);
  const replaceInputRef = useRef(null);
  const thumbsRef = useRef(null);
  const lastIndexRef = useRef(0);
  const previousCountRef = useRef(slides.length);

  // The slide being shown in the big preview (tracked by key so it follows
  // the slide when it is moved).
  const [activeKey, setActiveKey] = useState(slides[0]?.key || "");
  const [isDragging, setIsDragging] = useState(false);
  const [brokenImages, setBrokenImages] = useState({});

  /* ---------------------------------------------------------------- */
  /* Active slide                                                      */
  /* ---------------------------------------------------------------- */

  const foundIndex = slides.findIndex((slide) => slide.key === activeKey);

  // If the active slide was deleted, stay near the same position.
  const activeIndex =
    foundIndex >= 0
      ? foundIndex
      : Math.max(0, Math.min(lastIndexRef.current, slides.length - 1));

  const activeSlide = slides[activeIndex];

  useEffect(() => {
    lastIndexRef.current = activeIndex;

    if (activeSlide && activeSlide.key !== activeKey) {
      setActiveKey(activeSlide.key);
    }
  }, [activeIndex, activeSlide, activeKey]);

  // When a new slide is added, jump to it.
  useEffect(() => {
    if (slides.length > previousCountRef.current && slides.length > 0) {
      setActiveKey(slides[slides.length - 1].key);
    }

    previousCountRef.current = slides.length;
  }, [slides]);

  // Keep the selected thumbnail centred in the strip.
  useEffect(() => {
    const container = thumbsRef.current;
    const thumb = container?.querySelector(".bc-thumb.is-active");

    if (!container || !thumb) return;

    container.scrollTo({
      left: thumb.offsetLeft - (container.clientWidth - thumb.offsetWidth) / 2,
      behavior: "smooth",
    });
  }, [activeIndex, slides.length]);

  const goTo = (index) => {
    if (!slides.length) return;

    const next = (index + slides.length) % slides.length;
    setActiveKey(slides[next].key);
  };

  /* ---------------------------------------------------------------- */
  /* Upload / reorder / delete                                         */
  /* ---------------------------------------------------------------- */

  const validateFile = (file) => {
    if (!file) return false;

    if (!ALLOWED_TYPES.includes(file.type)) {
      notification.warning("Choose a JPG, PNG or WEBP image.");
      return false;
    }

    if (file.size > MAX_SIZE_MB * 1024 * 1024) {
      notification.warning(
        `Banner image must be ${MAX_SIZE_MB} MB or smaller.`
      );
      return false;
    }

    return true;
  };

  const handleAddImage = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = "";

    if (!validateFile(file)) return;

    await onUpload(file, "");
  };

  const handleReplaceImage = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = "";

    if (!activeSlide || !validateFile(file)) return;

    await onUpload(file, activeSlide.key);
  };

  const handleDrop = async (event) => {
    event.preventDefault();
    setIsDragging(false);

    if (uploading || slides.length >= MAX_SLIDES) return;

    const file = event.dataTransfer?.files?.[0];

    if (!validateFile(file)) return;

    await onUpload(file, "");
  };

  const dropProps = {
    onDragOver: (event) => {
      event.preventDefault();
      setIsDragging(true);
    },
    onDragLeave: () => setIsDragging(false),
    onDrop: handleDrop,
  };

  const moveSlide = (index, direction) => {
    const nextIndex = index + direction;

    if (nextIndex < 0 || nextIndex >= slides.length) return;

    const nextSlides = [...slides];

    [nextSlides[index], nextSlides[nextIndex]] = [
      nextSlides[nextIndex],
      nextSlides[index],
    ];

    onReorder(nextSlides.map((slide) => slide.key));
  };

  const canAdd = slides.length < MAX_SLIDES && !uploading;

  const onViewerKeyDown = (event) => {
    if (event.key === "ArrowLeft") {
      event.preventDefault();
      goTo(activeIndex - 1);
    }

    if (event.key === "ArrowRight") {
      event.preventDefault();
      goTo(activeIndex + 1);
    }
  };

  /* ---------------------------------------------------------------- */
  /* Render                                                            */
  /* ---------------------------------------------------------------- */

  return (
    <div className="bc">
      {/* ---------- Intro ---------- */}
      <div className="bc-intro">
        <div>
          <h4>Banner slides</h4>
          <p>Images shown in the homepage banner slider.</p>
        </div>

        <span className="bc-count">
          {slides.length}/{MAX_SLIDES}
        </span>
      </div>

      {/* Hidden file inputs (opened by the buttons below) */}
      <input
        ref={addInputRef}
        type="file"
        className="bc-file-input"
        accept={ALLOWED_TYPES.join(",")}
        disabled={uploading}
        onChange={handleAddImage}
        tabIndex={-1}
      />

      <input
        ref={replaceInputRef}
        type="file"
        className="bc-file-input"
        accept={ALLOWED_TYPES.join(",")}
        disabled={uploading}
        onChange={handleReplaceImage}
        tabIndex={-1}
      />

      {slides.length === 0 ? (
        /* ---------- Empty state / drop zone ---------- */
        <button
          type="button"
          className={`bc-empty ${isDragging ? "is-dragging" : ""}`}
          disabled={uploading}
          onClick={() => addInputRef.current?.click()}
          {...dropProps}
        >
          <span className="bc-empty-icon">
            {uploading ? <FiRefreshCw className="bc-spin" /> : <FiUpload />}
          </span>

          <strong>
            {uploading ? "Uploading..." : "Upload your first banner"}
          </strong>

          <span>Click to browse or drag and drop an image here</span>
          <small>
            JPG, PNG or WEBP · up to {MAX_SIZE_MB} MB
          </small>
        </button>
      ) : (
        <>
          {/* ---------- Slider ---------- */}
          <div
            className="bc-viewer"
            tabIndex={0}
            role="group"
            aria-roledescription="carousel"
            aria-label="Banner slides"
            onKeyDown={onViewerKeyDown}
          >
            <div
              className="bc-track"
              style={{ transform: `translateX(-${activeIndex * 100}%)` }}
            >
              {slides.map((slide, index) => {
                const isActive = index === activeIndex;
                const isBroken = brokenImages[slide.imageUrl];

                return (
                  <div
                    className={`bc-slide ${isActive ? "is-active" : ""}`}
                    key={slide.key}
                    aria-hidden={!isActive}
                  >
                    {slide.imageUrl && !isBroken ? (
                      <img
                        key={`${slide.key}-${slide.imageVersion || ""}`}
                        src={slide.imageUrl}
                        alt={`Banner slide ${index + 1}`}
                        draggable={false}
                        onError={(event) => {
                          console.error("Sidebar banner failed:", {
                            slide: index + 1,
                            imageUrl: event.currentTarget.src,
                            version: slide.imageVersion,
                          });

                          setBrokenImages((current) => ({
                            ...current,
                            [slide.imageUrl]: true,
                          }));
                        }}
                      />
                    ) : (
                      <div className="bc-slide-empty">
                        {isBroken ? <FiAlertCircle /> : <FiImage />}
                        <span>
                          {isBroken
                            ? "Image could not be loaded"
                            : "No image selected"}
                        </span>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            <span className="bc-badge">
              Slide {activeIndex + 1} of {slides.length}
            </span>

            {slides.length > 1 && (
              <>
                <button
                  type="button"
                  className="bc-arrow bc-arrow--prev"
                  aria-label="Previous slide"
                  onClick={() => goTo(activeIndex - 1)}
                >
                  <FiChevronLeft />
                </button>

                <button
                  type="button"
                  className="bc-arrow bc-arrow--next"
                  aria-label="Next slide"
                  onClick={() => goTo(activeIndex + 1)}
                >
                  <FiChevronRight />
                </button>

                <div className="bc-dots">
                  {slides.map((slide, index) => (
                    <button
                      type="button"
                      key={slide.key}
                      className={`bc-dot ${
                        index === activeIndex ? "is-active" : ""
                      }`}
                      aria-label={`Go to slide ${index + 1}`}
                      aria-current={index === activeIndex}
                      onClick={() => goTo(index)}
                    />
                  ))}
                </div>
              </>
            )}

            {uploading && (
              <div className="bc-uploading" role="status">
                <FiRefreshCw className="bc-spin" />
                <span>Uploading...</span>
              </div>
            )}
          </div>

          {/* ---------- Actions for the selected slide ---------- */}
          <div className="bc-toolbar">
            <button
              type="button"
              className="bc-btn bc-btn--primary"
              disabled={uploading}
              onClick={() => replaceInputRef.current?.click()}
            >
              <FiUpload />
              {uploading ? "Uploading..." : "Replace image"}
            </button>

            <div className="bc-toolbar-group">
              <button
                type="button"
                className="bc-btn bc-btn--icon"
                title="Move slide left"
                aria-label={`Move slide ${activeIndex + 1} left`}
                disabled={activeIndex === 0 || uploading}
                onClick={() => moveSlide(activeIndex, -1)}
              >
                <FiArrowLeft />
              </button>

              <button
                type="button"
                className="bc-btn bc-btn--icon"
                title="Move slide right"
                aria-label={`Move slide ${activeIndex + 1} right`}
                disabled={activeIndex === slides.length - 1 || uploading}
                onClick={() => moveSlide(activeIndex, 1)}
              >
                <FiArrowRight />
              </button>

              <button
                type="button"
                className="bc-btn bc-btn--icon bc-btn--danger"
                title="Delete slide"
                aria-label={`Delete slide ${activeIndex + 1}`}
                disabled={uploading}
                onClick={() => onDelete(activeSlide.key)}
              >
                <FiTrash2 />
              </button>
            </div>
          </div>

          {/* ---------- Thumbnails ---------- */}
          <div className="bc-thumbs-wrap">
            <div className="bc-thumbs-title">All slides</div>

            <div className="bc-thumbs" ref={thumbsRef}>
              {slides.map((slide, index) => (
                <button
                  type="button"
                  key={slide.key}
                  className={`bc-thumb ${
                    index === activeIndex ? "is-active" : ""
                  }`}
                  aria-label={`Show slide ${index + 1}`}
                  aria-current={index === activeIndex}
                  onClick={() => goTo(index)}
                >
                  {slide.imageUrl && !brokenImages[slide.imageUrl] ? (
                    <img
                      src={slide.imageUrl}
                      alt=""
                      draggable={false}
                    />
                  ) : (
                    <span className="bc-thumb-empty">
                      <FiImage />
                    </span>
                  )}

                  <span className="bc-thumb-num">{index + 1}</span>
                </button>
              ))}

              <button
                type="button"
                className={`bc-thumb bc-thumb--add ${
                  isDragging ? "is-dragging" : ""
                }`}
                disabled={!canAdd}
                aria-label="Add slide"
                title={
                  slides.length >= MAX_SLIDES
                    ? `Maximum ${MAX_SLIDES} slides`
                    : "Add slide"
                }
                onClick={() => addInputRef.current?.click()}
                {...dropProps}
              >
                <FiPlus />
                <span>Add</span>
              </button>
            </div>
          </div>
        </>
      )}

      <p className="bc-note">
        Maximum {MAX_SLIDES} slides · JPG, PNG or WEBP · up to {MAX_SIZE_MB} MB
        each. Images are saved automatically after upload.
      </p>
    </div>
  );
}