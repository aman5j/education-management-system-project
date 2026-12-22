
import { useEffect, useMemo, useState } from "react";
import { Link, useParams } from "react-router-dom";

import {
  FiArrowLeft,
  FiBookOpen,
  FiClock,
  FiLayers,
  FiAward,
  FiCalendar,
  FiCheckCircle,
  FiChevronDown,
  FiStar,
  FiUsers,
} from "react-icons/fi";

import DOMPurify from "dompurify";
import websiteEditorService from "../../services/websiteEditorService";
import { getAssetUrl } from "../../utils/assetUrl";

import notification, {
  getApiErrorMessage,
} from "../../utils/notification";

import "./CourseDetailsPage.css";

const formatPrice = (value) =>
  `₹${Number(value || 0).toLocaleString("en-IN")}`;

// Decode HTML entities saved by rich-text content.
const decodeCourseRichText = (value) => {
  if (typeof value !== "string" || !value) {
    return "";
  }

const textarea = document.createElement("textarea");
  textarea.innerHTML = value;

  return textarea.value;
};

// Sanitize rich-text HTML before rendering it.
const sanitizeCourseRichText = (value) => {
  const decodedHtml = decodeCourseRichText(value);

  return DOMPurify.sanitize(decodedHtml, {
    USE_PROFILES: {
      html: true,
    },
  });
};

// Get text length for the Description Show More button.
const getCourseRichTextLength = (value) => {
  return decodeCourseRichText(value)
    .replace(/<[^>]*>/g, " ")
    .replace(/&nbsp;|&#160;/gi, " ")
    .replace(/\s+/g, " ")
    .trim()
    .length;
};

export default function CourseDetailsPage() {
  const { courseId } = useParams();

  const [courses, setCourses] = useState([]);
  const [course, setCourse] = useState(null);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState("description");
  const [showFullDescription, setShowFullDescription] =
    useState(false);

  useEffect(() => {
    let active = true;

    const loadCourse = async () => {
      try {
        setLoading(true);

        const data =
          await websiteEditorService.getPublicTrendingCourses();

        if (!active) return;

        const availableCourses = Array.isArray(data)
          ? data
          : [];

        setCourses(availableCourses);

        const selectedCourse = availableCourses.find(
          (item) => String(item._id) === String(courseId)
        );

        setCourse(selectedCourse || null);
      } catch (error) {
        if (active) {
          notification.error(
            getApiErrorMessage(error) ||
              "Unable to load course details."
          );
        }
      } finally {
        if (active) setLoading(false);
      }
    };

    loadCourse();

    return () => {
      active = false;
    };
  }, [courseId]);


  const relatedCourses = useMemo(
    () =>
      courses
        .filter(
          (item) =>
            String(item._id) !== String(courseId)
        )
        .slice(0, 4),
    [courses, courseId]
  );

  const handleEnquiry = () => {
    // Enquiry modal integration will be added in Phase 4.
    notification.info(
      "Course enquiry integration is coming in the next phase."
    );
  };

  if (loading) {
    return (
      <div className="public-course-loading">
        <div className="public-course-spinner" />
        <p>Loading course details...</p>
      </div>
    );
  }

  if (!course) {
    return (
      <div className="public-course-not-found">
        <FiBookOpen />

        <h2>Course Not Available</h2>

        <p>
          This course is unavailable or is no longer
          published by the institute.
        </p>

        <Link to="/website">
          <FiArrowLeft />
          Back to Website
        </Link>
      </div>
    );
  }

  return (
    <main className="public-course-page">

      {/* Course Hero */}
      <section className="public-course-hero">
        <div className="public-course-hero-inner">

          <Link
            to="/website"
            className="public-course-back"
          >
            <FiArrowLeft />
            Back to Website
          </Link>

          <div className="public-course-type">
            <FiAward />
            {course.courseType || "Course"}
          </div>

          <h1>{course.courseTitle}</h1>

          <div className="public-course-hero-meta">
            {course.courseCategory && (
              <span>{course.courseCategory}</span>
            )}

            <span>
              <FiClock />
              {course.duration || 0}{" "}
              {course.durationUnit || "Months"}
            </span>

            <span>
              <FiBookOpen />
              {course.totalLectures || 0} Lectures
            </span>
          </div>
        </div>
      </section>

      {/* Course Content */}
      <section className="public-course-layout">

        {/* Left Course Purchase Card */}
        <aside className="public-course-sidebar">
          <div className="public-course-price-card">

            {course.courseImage && (
              <img
                className="public-course-sidebar-image"
                src={getAssetUrl(course.courseImage)}
                alt={course.courseTitle}
              />
            )}

            <div className="public-course-price">
              <strong>{formatPrice(course.price)}</strong>

              {course.mrpVisible !== false &&
                Number(course.mrp) >
                  Number(course.price) && (
                  <del>{formatPrice(course.mrp)}</del>
                )}
            </div>

            <button
              type="button"
              className="public-course-enquiry-button"
              onClick={handleEnquiry}
            >
              Enquire Now
            </button>

            <button
              type="button"
              className="public-course-buy-button"
              disabled
              title="Online payment integration will be added later"
            >
              Buy Now
            </button>

            <div className="public-course-includes">
              <h3>Course Includes</h3>

              <div>
                <span><FiClock /> Duration</span>
                <strong>
                  {course.duration || 0}{" "}
                  {course.durationUnit || "Months"}
                </strong>
              </div>

              <div>
                <span><FiBookOpen /> Lectures</span>
                <strong>{course.totalLectures || 0}</strong>
              </div>

              <div>
                <span><FiLayers /> Batch Status</span>
                <strong>
                  {course.batchStatus || "Not Available"}
                </strong>
              </div>

              <div>
                <span><FiAward /> Certificate</span>
                <strong>
                  {course.certificateSubject
                    ? "Available"
                    : "Not specified"}
                </strong>
              </div>
            </div>
          </div>
        </aside>

        {/* Right Course Information */}
        <div className="public-course-main">

          {/* Navigation Tabs */}
          <nav className="public-course-tabs">
            {[
              ["description", "Description"],
              ["syllabus", "Syllabus"],
              ["fees", "Course Fees"],
              ["review", "Review"],
            ].map(([key, label]) => (
              <button
                type="button"
                key={key}
                className={
                  activeTab === key ? "active" : ""
                }
                onClick={() => setActiveTab(key)}
              >
                {label}
              </button>
            ))}
          </nav>

        
        {/* Description */}
        {activeTab === "description" && (
        <section className="public-course-panel">
            <h2>What you'll learn</h2>

            <h3>{course.courseTitle}</h3>

            {getCourseRichTextLength(course.description) > 0 ? (
            <div
                className={`public-course-richtext ${
                showFullDescription
                    ? ""
                    : "public-course-richtext-short"
                }`}
                dangerouslySetInnerHTML={{
                __html: sanitizeCourseRichText(course.description),
                }}
            />
            ) : (
            <p>Course description will be available soon.</p>
            )}

            {getCourseRichTextLength(course.description) > 250 && (
            <button
                type="button"
                className="public-course-show-more"
                onClick={() =>
                setShowFullDescription((value) => !value)
                }
            >
                {showFullDescription ? "Show Less" : "Show More"}
                <FiChevronDown />
            </button>
            )}

            {getCourseRichTextLength(course.eligibility) > 0 && (
            <div className="public-course-eligibility">
                <h3>Eligibility</h3>

                <div
                className="public-course-richtext"
                dangerouslySetInnerHTML={{
                    __html: sanitizeCourseRichText(course.eligibility),
                }}
                />
            </div>
            )}
        </section>
        )}


        {/* Syllabus */}
        {activeTab === "syllabus" && (
        <section className="public-course-panel">
            <h2>Course Syllabus</h2>

            {getCourseRichTextLength(course.syllabus) > 0 ? (
            <div
                className="public-course-richtext"
                dangerouslySetInnerHTML={{
                __html: sanitizeCourseRichText(course.syllabus),
                }}
            />
            ) : (
            <p>Course syllabus will be available soon.</p>
            )}
        </section>
        )}

          {/* Fees */}
          {activeTab === "fees" && (
            <section className="public-course-panel">
              <h2>Course Fees</h2>

              <div className="public-course-fees-table">
                <div>
                  <span>Course Fees</span>
                  <strong className="original-price">
                    {formatPrice(course.mrp)}
                  </strong>
                </div>

                <div>
                  <span>Discounted Fees</span>
                  <strong className="discount-price">
                    {formatPrice(course.price)}
                  </strong>
                </div>

                <div>
                  <span>Course Duration</span>
                  <strong>
                    {course.duration || 0}{" "}
                    {course.durationUnit || "Months"}
                  </strong>
                </div>
              </div>
            </section>
          )}

          {/* Reviews */}
          {activeTab === "review" && (
            <section className="public-course-panel">
              <h2>Course Reviews</h2>

              <div className="public-course-review-empty">
                <FiStar />
                <strong>Reviews coming soon</strong>
                <p>
                  Course reviews are not currently available.
                </p>
              </div>
            </section>
          )}

        </div>
      </section>

      {/* Related Courses */}
      {relatedCourses.length > 0 && (
        <section className="public-course-related">
          <span>TOP COURSES</span>

          <h2>
            More <em>Popular</em> Courses
          </h2>

          <div className="public-course-related-grid">
            {relatedCourses.map((item) => (
              <Link
                key={item._id}
                to={`/website/course/${item._id}`}
                className="public-course-related-card"
              >
                {item.courseImage && (
                  <img
                    src={getAssetUrl(item.courseImage)}
                    alt={item.courseTitle}
                  />
                )}

                <h3>{item.courseTitle}</h3>

                <strong>
                  {formatPrice(item.price)}
                </strong>

                <span>Learn More →</span>
              </Link>
            ))}
          </div>
        </section>
      )}

    </main>
  );
}
