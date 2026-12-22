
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
  FiX,
  FiSend,
  FiUser,
  FiMail,
  FiPhone,
  FiMessageCircle,
} from "react-icons/fi";

import WebsiteHeaderSection from "../admin/website-editor/components/WebsiteHeaderSection";
import DOMPurify from "dompurify";
import websiteEditorService from "../../services/websiteEditorService";
import contactUsService from "../../services/contactUsService";
import { getAssetUrl } from "../../utils/assetUrl";

import instituteSettingsService from "../../services/instituteSettingsService";
import WebsiteFooterSection from "../admin/website-editor/components/WebsiteFooterSection";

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

const initialEnquiryForm = {
  fullName: "",
  email: "",
  phone: "",
  message: "",
};

export default function CourseDetailsPage() {
  const { courseId } = useParams();

  const [courses, setCourses] = useState([]);
  const [course, setCourse] = useState(null);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState("description");
  const [showFullDescription, setShowFullDescription] =
    useState(false);

  const [isEnquiryOpen, setIsEnquiryOpen] = useState(false);
  const [enquiryForm, setEnquiryForm] = useState(initialEnquiryForm);
  const [enquirySubmitting, setEnquirySubmitting] = useState(false);
  const [enquirySubmitted, setEnquirySubmitted] = useState(false);
  const [enquiryError, setEnquiryError] = useState("");

  const [publicFooterData, setPublicFooterData] = useState({
    settings: {},
    institute: {},
    logoUrl: "",
    socialLinks: [],
  });

  const [publicHeaderData, setPublicHeaderData] = useState({
    settings: {},
    menu: { items: [] },
  });

  useEffect(() => {
  let active = true;

  const loadCourse = async () => {
    try {
      setLoading(true);
      setCourse(null);

      const [courseResult, trendingResult] =
        await Promise.allSettled([
          websiteEditorService.getPublicCourseById(courseId),
          websiteEditorService.getPublicTrendingCourses(),
        ]);

      if (!active) return;

      if (courseResult.status !== "fulfilled" || !courseResult.value) {
        setCourse(null);
        setCourses([]);

        notification.error(
          courseResult.status === "rejected"
            ? getApiErrorMessage(courseResult.reason) ||
                "Unable to load course details."
            : "Course not found or is no longer published."
        );

        return;
      }

      const selectedCourse = courseResult.value;

      const trendingCourses =
        trendingResult.status === "fulfilled" &&
        Array.isArray(trendingResult.value)
          ? trendingResult.value
          : [];

      // Keep existing related-course behaviour.
      // Add the current course if it is not a Trending Course.
      const availableCourses = trendingCourses.some(
        (item) => String(item._id) === String(selectedCourse._id)
      )
        ? trendingCourses
        : [...trendingCourses, selectedCourse];

      setCourses(availableCourses);
      setCourse(selectedCourse);
    } catch (error) {
      if (active) {
        setCourse(null);
        setCourses([]);

        notification.error(
          getApiErrorMessage(error) ||
            "Unable to load course details."
        );
      }
    } finally {
      if (active) {
        setLoading(false);
      }
    }
  };

  loadCourse();

  return () => {
    active = false;
  };
}, [courseId]);


// Load institute-specific public header, menu, branding and footer.
useEffect(() => {
  let active = true;

  const loadPublicWebsiteSettings = async () => {
    const [
      footerResult,
      headerResult,
      brandingResult,
      menuResult,
    ] = await Promise.allSettled([
      websiteEditorService.getPublicFooterSettings(),
      websiteEditorService.getPublicHeaderSettings(),
      instituteSettingsService.getPublicBranding(),
      websiteEditorService.getPublicMenuSettings(),
    ]);

    if (!active) return;

    const footerData =
      footerResult.status === "fulfilled"
        ? footerResult.value || {}
        : {};

    const headerData =
      headerResult.status === "fulfilled"
        ? headerResult.value || {}
        : {};

    const brandingData =
      brandingResult.status === "fulfilled"
        ? brandingResult.value || {}
        : {};

    const menuData =
      menuResult.status === "fulfilled"
        ? menuResult.value || {}
        : {};

    const instituteData = footerData.institute || {};

    setPublicFooterData({
      settings: footerData.settings || {},
      institute: instituteData,
      logoUrl: getAssetUrl(
        brandingData.logoUrl ||
          instituteData.logoUrl ||
          ""
      ),
      socialLinks: Array.isArray(headerData.socialLinks)
        ? headerData.socialLinks
        : [],
    });

    setPublicHeaderData({
      settings: headerData,
      menu: {
        items: Array.isArray(menuData.items)
          ? menuData.items
          : [],
      },
    });

    if (brandingData.instituteName || instituteData.name) {
      document.title =
        brandingData.instituteName ||
        instituteData.name;
    }
  };

  loadPublicWebsiteSettings();

  return () => {
    active = false;
  };
}, []);




  useEffect(() => {
    if (!isEnquiryOpen) return;

    const previousOverflow = document.body.style.overflow;

    document.body.style.overflow = "hidden";

    const handleKeyDown = (event) => {
        if (event.key === "Escape" && !enquirySubmitting) {
        closeEnquiryModal();
        }
    };

    document.addEventListener("keydown", handleKeyDown);

    return () => {
        document.body.style.overflow = previousOverflow;
        document.removeEventListener("keydown", handleKeyDown);
    };
  }, [isEnquiryOpen, enquirySubmitting]);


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
  setEnquiryForm(initialEnquiryForm);
  setEnquiryError("");
  setEnquirySubmitted(false);
  setIsEnquiryOpen(true);
};

const closeEnquiryModal = () => {
  if (enquirySubmitting) return;

  setIsEnquiryOpen(false);
  setEnquiryForm(initialEnquiryForm);
  setEnquiryError("");
  setEnquirySubmitted(false);
};

const updateEnquiryField = (field, value) => {
  setEnquiryForm((current) => ({
    ...current,
    [field]: value,
  }));

  if (enquiryError) {
    setEnquiryError("");
  }
};


const handleEnquirySubmit = async (event) => {
  event.preventDefault();

  if (enquirySubmitting || !course?._id) return;

  const fullName = enquiryForm.fullName.trim();
  const email = enquiryForm.email.trim();
  const phone = enquiryForm.phone.trim();
  const message = enquiryForm.message.trim();

  if (fullName.length < 2 || fullName.length > 100) {
    setEnquiryError("Name must contain between 2 and 100 characters.");
    return;
  }

  if (message.length < 5 || message.length > 2000) {
    setEnquiryError("Message must contain between 5 and 2000 characters.");
    return;
  }

  if (
    phone &&
    !/^[0-9+\-\s()]{7,20}$/.test(phone)
  ) {
    setEnquiryError("Please enter a valid phone number.");
    return;
  }

  setEnquirySubmitting(true);
  setEnquiryError("");

  try {
    await contactUsService.submitEnquiry({
      fullName,
      email,
      phone,
      preparingFor: String(course._id),
      message,
    });

    setEnquirySubmitted(true);

    notification.success(
      "Your course enquiry has been submitted successfully."
    );
  } catch (error) {
    setEnquiryError(
      getApiErrorMessage(error) ||
      "Unable to submit your enquiry. Please try again."
    );
  } finally {
    setEnquirySubmitting(false);
  }
};



if (loading) {
  return (
    <main className="public-course-page">
      <WebsiteHeaderSection
        header={publicHeaderData.settings}
        institute={publicFooterData.institute}
        logoUrl={publicFooterData.logoUrl}
        menu={publicHeaderData.menu}
        publicSite
      />

      <div className="public-course-loading">
        <div className="public-course-spinner" />
        <p>Loading course details...</p>
      </div>
    </main>
  );
}


if (!course) {
  return (
    <main className="public-course-page">
      <WebsiteHeaderSection
        header={publicHeaderData.settings}
        institute={publicFooterData.institute}
        logoUrl={publicFooterData.logoUrl}
        menu={publicHeaderData.menu}
        publicSite
      />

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
    </main>
  );
}


  return (
    <main className="public-course-page">

      <WebsiteHeaderSection
        header={publicHeaderData.settings}
        institute={publicFooterData.institute}
        logoUrl={publicFooterData.logoUrl}
        menu={publicHeaderData.menu}
        publicSite
      />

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


      {/* Existing Institute Website Footer */}
    <WebsiteFooterSection
    settings={publicFooterData.settings}
    institute={publicFooterData.institute}
    logoUrl={publicFooterData.logoUrl}
    socialLinks={publicFooterData.socialLinks}
    />



      {/* Course Enquiry Modal */}
    {isEnquiryOpen && (
    <div
        className="public-course-enquiry-overlay"
        onMouseDown={(event) => {
        if (
            event.target === event.currentTarget &&
            !enquirySubmitting
        ) {
            closeEnquiryModal();
        }
        }}
    >
        <section
        className="public-course-enquiry-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="public-course-enquiry-title"
        >
        <header className="public-course-enquiry-header">
            <div>
            <span className="public-course-enquiry-eyebrow">
                COURSE ENQUIRY
            </span>

            <h2 id="public-course-enquiry-title">
                Enquire About This Course
            </h2>

            <p>
                Share your details and our team will contact you.
            </p>
            </div>

            <button
            type="button"
            className="public-course-enquiry-close"
            onClick={closeEnquiryModal}
            disabled={enquirySubmitting}
            aria-label="Close enquiry form"
            >
            <FiX />
            </button>
        </header>

        {enquirySubmitted ? (
            <div className="public-course-enquiry-success">
            <div className="public-course-enquiry-success-icon">
                <FiCheckCircle />
            </div>

            <h3>Enquiry Submitted Successfully!</h3>

            <p>
                Thank you for your interest in {course.courseTitle}.
                Our team will contact you soon.
            </p>

            <button
                type="button"
                onClick={closeEnquiryModal}
            >
                Close
            </button>
            </div>
        ) : (
            <form
            className="public-course-enquiry-form"
            onSubmit={handleEnquirySubmit}
            >
            <div className="public-course-enquiry-field">
                <label htmlFor="course-enquiry-name">
                Full Name <span>*</span>
                </label>

                <div className="public-course-enquiry-input">
                <FiUser />

                <input
                    id="course-enquiry-name"
                    type="text"
                    placeholder="Enter your full name"
                    value={enquiryForm.fullName}
                    onChange={(event) =>
                    updateEnquiryField(
                        "fullName",
                        event.target.value
                    )
                    }
                    minLength={2}
                    maxLength={100}
                    autoComplete="name"
                    required
                />
                </div>
            </div>

            <div className="public-course-enquiry-field">
                <label htmlFor="course-enquiry-email">
                Email Address <span>*</span>
                </label>

                <div className="public-course-enquiry-input">
                <FiMail />

                <input
                    id="course-enquiry-email"
                    type="email"
                    placeholder="Enter your email address"
                    value={enquiryForm.email}
                    onChange={(event) =>
                    updateEnquiryField(
                        "email",
                        event.target.value
                    )
                    }
                    maxLength={254}
                    autoComplete="email"
                    required
                />
                </div>
            </div>

            <div className="public-course-enquiry-field">
                <label htmlFor="course-enquiry-phone">
                Phone Number
                </label>

                <div className="public-course-enquiry-input">
                <FiPhone />

                <input
                    id="course-enquiry-phone"
                    type="tel"
                    placeholder="Enter your phone number"
                    value={enquiryForm.phone}
                    onChange={(event) =>
                    updateEnquiryField(
                        "phone",
                        event.target.value
                    )
                    }
                    maxLength={20}
                    autoComplete="tel"
                />
                </div>
            </div>

            <div className="public-course-enquiry-field">
                <label htmlFor="course-enquiry-course">
                Selected Course
                </label>

                <div className="public-course-enquiry-input">
                <FiBookOpen />

                <input
                    id="course-enquiry-course"
                    type="text"
                    value={course.courseTitle || ""}
                    readOnly
                    aria-readonly="true"
                />
                </div>

                <small>
                This enquiry will be submitted for the selected course.
                </small>
            </div>

            <div className="public-course-enquiry-field">
                <label htmlFor="course-enquiry-message">
                Your Message <span>*</span>
                </label>

                <div className="public-course-enquiry-input public-course-enquiry-textarea">
                <FiMessageCircle />

                <textarea
                    id="course-enquiry-message"
                    placeholder="Tell us how we can help you..."
                    rows={4}
                    value={enquiryForm.message}
                    onChange={(event) =>
                    updateEnquiryField(
                        "message",
                        event.target.value
                    )
                    }
                    minLength={5}
                    maxLength={2000}
                    required
                />
                </div>
            </div>

            {enquiryError && (
                <div
                className="public-course-enquiry-error"
                role="alert"
                >
                {enquiryError}
                </div>
            )}

            <button
                type="submit"
                className="public-course-enquiry-submit"
                disabled={enquirySubmitting}
            >
                {enquirySubmitting ? (
                <>
                    <span className="public-course-enquiry-button-spinner" />
                    Submitting...
                </>
                ) : (
                <>
                    <FiSend />
                    Submit Enquiry
                </>
                )}
            </button>

            <p className="public-course-enquiry-note">
                Your information will only be used to respond to
                this course enquiry.
            </p>
            </form>
        )}
        </section>
    </div>
    )}

    </main>
  );
}
