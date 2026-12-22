
import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";

import {
  FiBookOpen,
  FiChevronDown,
  FiChevronLeft,
  FiChevronRight,
  FiGrid,
  FiList,
  FiMenu,
  FiSearch,
  FiX,
} from "react-icons/fi";

import websiteEditorService from "../../services/websiteEditorService";
import instituteSettingsService from "../../services/instituteSettingsService";
import { getAssetUrl } from "../../utils/assetUrl";

import notification, {
  getApiErrorMessage,
} from "../../utils/notification";

import WebsiteFooterSection from "../admin/website-editor/components/WebsiteFooterSection";

import "./PublicCoursesPage.css";

const PAGE_SIZE = 9;

const DEFAULT_HEADER = {
  topbarEnabled: false,
  showTopbarEmail: false,
  showTopbarPhone: false,
  showInstituteLogo: true,
  showInstituteName: true,
  showLoginButton: true,
  loginButtonLabel: "Login",
  loginButtonUrl: "/login",
  showEnquiryButton: true,
  enquiryButtonLabel: "Enroll Now",
  enquiryButtonUrl: "/contact",
  quickLinks: [],
  socialLinks: [],
};

const formatPrice = (value) =>
  `₹${Number(value || 0).toLocaleString("en-IN")}`;

const resolveWebsiteLink = (url) => {
  if (!url || url === "/") return "/website";
  if (url === "/contact") return "/website#contact";
  return url;
};

const getCourseImage = (course) => {
  const image = course?.courseImage;

  if (typeof image !== "string" || !image.trim()) {
    return "";
  }

  return getAssetUrl(image);
};

export default function PublicCoursesPage() {
  const [searchParams, setSearchParams] = useSearchParams();

  const selectedCategoryId = searchParams.get("categoryId") || "";

  const [categories, setCategories] = useState([]);
  const [courses, setCourses] = useState([]);

  const [headerSettings, setHeaderSettings] = useState(DEFAULT_HEADER);
  const [menuItems, setMenuItems] = useState([]);
  const [institute, setInstitute] = useState({});
  const [logoUrl, setLogoUrl] = useState("");
  const [footerSettings, setFooterSettings] = useState({});

  const [searchTerm, setSearchTerm] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");

  const [viewMode, setViewMode] = useState("grid");
  const [page, setPage] = useState(1);

  const [pagination, setPagination] = useState({
    page: 1,
    limit: PAGE_SIZE,
    total: 0,
    totalPages: 0,
  });

  const [loading, setLoading] = useState(true);
  const [siteLoading, setSiteLoading] = useState(true);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  // Load institute-specific public header, menu, branding and footer.
  useEffect(() => {
    let active = true;

    const loadWebsiteSettings = async () => {
      const [
        headerResult,
        menuResult,
        brandingResult,
        footerResult,
      ] = await Promise.allSettled([
        websiteEditorService.getPublicHeaderSettings(),
        websiteEditorService.getPublicMenuSettings(),
        instituteSettingsService.getPublicBranding(),
        websiteEditorService.getPublicFooterSettings(),
      ]);

      if (!active) return;

      const headerData =
        headerResult.status === "fulfilled"
          ? headerResult.value || {}
          : {};

      const menuData =
        menuResult.status === "fulfilled"
          ? menuResult.value || {}
          : {};

      const brandingData =
        brandingResult.status === "fulfilled"
          ? brandingResult.value || {}
          : {};

      const footerData =
        footerResult.status === "fulfilled"
          ? footerResult.value || {}
          : {};

      const footerInstitute = footerData.institute || {};

      setHeaderSettings({
        ...DEFAULT_HEADER,
        ...headerData,
      });

      setMenuItems(
        Array.isArray(menuData.items)
          ? menuData.items.filter((item) => item.isVisible !== false)
          : []
      );

      setInstitute({
        ...footerInstitute,
        name:
          brandingData.instituteName ||
          footerInstitute.name ||
          "",
      });

      setLogoUrl(
        getAssetUrl(
          brandingData.logoUrl ||
          footerInstitute.logoUrl ||
          ""
        )
      );

      setFooterSettings(footerData.settings || {});

      if (brandingData.instituteName || footerInstitute.name) {
        document.title = `${
          brandingData.instituteName || footerInstitute.name
        } | All Courses`;
      }

      setSiteLoading(false);
    };

    loadWebsiteSettings();

    return () => {
      active = false;
    };
  }, []);

  // Load the institute's selected active public categories.
  useEffect(() => {
    let active = true;

    const loadCategories = async () => {
      try {
        const result =
          await websiteEditorService.getPublicCourseCategories();

        if (!active) return;

        setCategories(
          (Array.isArray(result) ? result : []).map((category) => ({
            ...category,
            categoryIcon: getAssetUrl(category.categoryIcon || ""),
          }))
        );
      } catch (error) {
        if (active) {
          setCategories([]);
          notification.error(
            getApiErrorMessage(error) ||
              "Unable to load course categories."
          );
        }
      }
    };

    loadCategories();

    return () => {
      active = false;
    };
  }, []);

  // Debounce course search input.
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedSearch(searchTerm.trim());
      setPage(1);
    }, 350);

    return () => window.clearTimeout(timer);
  }, [searchTerm]);

  // Keep the selected category valid against the public category list.
  useEffect(() => {
    if (!selectedCategoryId || !categories.length) return;

    const exists = categories.some(
      (category) => String(category._id) === selectedCategoryId
    );

    if (!exists) {
      const nextParams = new URLSearchParams(searchParams);
      nextParams.delete("categoryId");
      setSearchParams(nextParams, { replace: true });
    }
  }, [
    categories,
    selectedCategoryId,
    searchParams,
    setSearchParams,
  ]);

  // Fetch the current catalogue page from the institute-scoped API.
  useEffect(() => {
    let active = true;

    const loadCourses = async () => {
      try {
        setLoading(true);

        const result = await websiteEditorService.getPublicCourses({
          search: debouncedSearch || undefined,
          categoryId: selectedCategoryId || undefined,
          page,
          limit: PAGE_SIZE,
        });

        if (!active) return;

        setCourses(
          Array.isArray(result?.courses) ? result.courses : []
        );

        setPagination(
          result?.pagination || {
            page,
            limit: PAGE_SIZE,
            total: 0,
            totalPages: 0,
          }
        );
      } catch (error) {
        if (!active) return;

        setCourses([]);
        setPagination({
          page,
          limit: PAGE_SIZE,
          total: 0,
          totalPages: 0,
        });

        notification.error(
          getApiErrorMessage(error) ||
            "Unable to load published courses."
        );
      } finally {
        if (active) setLoading(false);
      }
    };

    loadCourses();

    return () => {
      active = false;
    };
  }, [debouncedSearch, selectedCategoryId, page]);

  const selectedCategory = useMemo(
    () =>
      categories.find(
        (category) => String(category._id) === selectedCategoryId
      ) || null,
    [categories, selectedCategoryId]
  );

  const handleCategoryChange = useCallback(
    (categoryId) => {
      const nextParams = new URLSearchParams(searchParams);

      if (categoryId) {
        nextParams.set("categoryId", categoryId);
      } else {
        nextParams.delete("categoryId");
      }

      setSearchParams(nextParams);
      setPage(1);
    },
    [searchParams, setSearchParams]
  );

  const handleClearFilters = () => {
    setSearchTerm("");
    setDebouncedSearch("");
    setPage(1);
    setSearchParams({});
  };

  const totalPages = Number(pagination.totalPages || 0);
  const totalCourses = Number(pagination.total || 0);

  const firstResult =
    totalCourses === 0 ? 0 : (page - 1) * PAGE_SIZE + 1;

  const lastResult = Math.min(
    page * PAGE_SIZE,
    totalCourses
  );

  const getMenuLink = (url) => resolveWebsiteLink(url);

  return (
    <main className="public-courses-page">
      {/* Public institute header */}
      {headerSettings.topbarEnabled && (
        <div className="public-courses-topbar">
          <div className="public-courses-header-inner">
            <div className="public-courses-topbar-contact">
              {headerSettings.showTopbarEmail && institute.email && (
                <span>{institute.email}</span>
              )}

              {headerSettings.showTopbarPhone && institute.phone && (
                <span>{institute.phone}</span>
              )}

              {headerSettings.announcementText && (
                <span>{headerSettings.announcementText}</span>
              )}
            </div>

            <div className="public-courses-topbar-links">
              {(headerSettings.quickLinks || []).map((item, index) => (
                <a
                  key={`${item.label}-${index}`}
                  href={getMenuLink(item.url)}
                  target={item.openInNewTab ? "_blank" : undefined}
                  rel={
                    item.openInNewTab
                      ? "noopener noreferrer"
                      : undefined
                  }
                >
                  {item.label}
                </a>
              ))}
            </div>
          </div>
        </div>
      )}

      <header className="public-courses-header">
        <div className="public-courses-header-inner">
          <Link
            to="/website"
            className="public-courses-brand"
            aria-label="Institute home"
          >
            {headerSettings.showInstituteLogo && logoUrl ? (
              <img src={logoUrl} alt="Institute logo" />
            ) : headerSettings.showInstituteName ? (
              <strong>{institute.name || "Institute"}</strong>
            ) : null}
          </Link>

          <nav
            className={`public-courses-navigation ${
              mobileMenuOpen ? "is-open" : ""
            }`}
            aria-label="Main navigation"
          >
            <Link to="/website" onClick={() => setMobileMenuOpen(false)}>
              Home
            </Link>

            {menuItems.map((item) => {
              const children = Array.isArray(item.children)
                ? item.children.filter(
                    (child) => child.isVisible !== false
                  )
                : [];

              return (
                <div
                  className="public-courses-nav-item"
                  key={item.key || item.label}
                >
                  <a
                    href={getMenuLink(item.url)}
                    target={item.openInNewTab ? "_blank" : undefined}
                    rel={
                      item.openInNewTab
                        ? "noopener noreferrer"
                        : undefined
                    }
                    onClick={() => setMobileMenuOpen(false)}
                  >
                    {item.label}
                    {children.length > 0 && <FiChevronDown />}
                  </a>

                  {children.length > 0 && (
                    <div className="public-courses-dropdown">
                      {children.map((child) => (
                        <a
                          key={child.key || child.label}
                          href={getMenuLink(child.url)}
                          target={
                            child.openInNewTab ? "_blank" : undefined
                          }
                          rel={
                            child.openInNewTab
                              ? "noopener noreferrer"
                              : undefined
                          }
                          onClick={() => setMobileMenuOpen(false)}
                        >
                          {child.label}
                        </a>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </nav>

          <div className="public-courses-header-actions">
            {headerSettings.showLoginButton && (
              <a
                className="public-courses-login"
                href={headerSettings.loginButtonUrl || "/login"}
              >
                {headerSettings.loginButtonLabel || "Login"}
              </a>
            )}

            {headerSettings.showEnquiryButton && (
              <a
                className="public-courses-enroll"
                href={getMenuLink(
                  headerSettings.enquiryButtonUrl || "/contact"
                )}
              >
                {headerSettings.enquiryButtonLabel || "Enroll Now"}
              </a>
            )}
          </div>

          <button
            type="button"
            className="public-courses-mobile-toggle"
            onClick={() => setMobileMenuOpen((current) => !current)}
            aria-label={mobileMenuOpen ? "Close menu" : "Open menu"}
          >
            {mobileMenuOpen ? <FiX /> : <FiMenu />}
          </button>
        </div>
      </header>

      {/* Catalogue hero and filters */}
      <section className="public-courses-hero">
        <div className="public-courses-container">
          <div className="public-courses-breadcrumb">
            <Link to="/website">Home</Link>
            <FiChevronRight />
            <span>All Courses</span>
          </div>

          <div className="public-courses-heading-row">
            <div>
              <div className="public-courses-title-line">
                <h1>All Courses</h1>
                <span className="public-courses-count">
                  <FiBookOpen />
                  {totalCourses} Courses
                </span>
              </div>

              <p>
                Explore our courses and choose the right learning
                journey for you.
              </p>
            </div>
          </div>

          <div className="public-courses-toolbar">
            <div className="public-courses-view-switch">
              <button
                type="button"
                className={viewMode === "grid" ? "active" : ""}
                onClick={() => setViewMode("grid")}
                aria-pressed={viewMode === "grid"}
              >
                <FiGrid />
                Grid
              </button>

              <button
                type="button"
                className={viewMode === "list" ? "active" : ""}
                onClick={() => setViewMode("list")}
                aria-pressed={viewMode === "list"}
              >
                <FiList />
                List
              </button>
            </div>

            <span className="public-courses-result-count">
              Showing {firstResult}–{lastResult} of {totalCourses} results
            </span>

            <label className="public-courses-search">
              <input
                type="search"
                value={searchTerm}
                onChange={(event) => setSearchTerm(event.target.value)}
                placeholder="Search Your Course..."
                aria-label="Search courses"
              />
              <FiSearch />
            </label>
          </div>

          <div className="public-courses-category-list">
            <button
              type="button"
              className={!selectedCategoryId ? "active" : ""}
              onClick={() => handleCategoryChange("")}
            >
              All Courses
              <span>{!selectedCategoryId ? totalCourses : ""}</span>
            </button>

            {categories.map((category) => (
              <button
                type="button"
                key={category._id}
                className={
                  selectedCategoryId === String(category._id)
                    ? "active"
                    : ""
                }
                onClick={() =>
                  handleCategoryChange(String(category._id))
                }
              >
                {category.categoryName}
              </button>
            ))}
          </div>

          <div className="public-courses-filter-summary">
            <span>
              Showing {totalCourses}{" "}
              {totalCourses === 1 ? "course" : "courses"}
              {selectedCategory ? ` in ${selectedCategory.categoryName}` : ""}
              {debouncedSearch ? ` matching "${debouncedSearch}"` : ""}
            </span>

            {(selectedCategoryId || searchTerm) && (
              <button type="button" onClick={handleClearFilters}>
                Clear filters
              </button>
            )}
          </div>
        </div>
      </section>

      {/* Course cards */}
      <section className="public-courses-results">
        <div className="public-courses-container">
          {loading ? (
            <div className="public-courses-state">
              <span className="public-courses-loader" />
              <p>Loading courses...</p>
            </div>
          ) : courses.length === 0 ? (
            <div className="public-courses-state public-courses-empty">
              <FiBookOpen />
              <h2>No courses found</h2>
              <p>
                Try another search or clear your category filter.
              </p>
              <button type="button" onClick={handleClearFilters}>
                Clear filters
              </button>
            </div>
          ) : (
            <div
              className={`public-courses-grid ${
                viewMode === "list" ? "list-view" : ""
              }`}
            >
              {courses.map((course) => {
                const imageUrl = getCourseImage(course);
                const showMrp =
                  course.mrpVisible &&
                  Number(course.mrp) > Number(course.price);

                return (
                  <article
                    className="public-courses-card"
                    key={course._id}
                  >
                    <Link
                      to={`/website/course/${course._id}`}
                      className="public-courses-card-image"
                      aria-label={`View ${course.courseTitle}`}
                    >
                      {imageUrl ? (
                        <img
                          src={imageUrl}
                          alt={course.courseTitle || "Course"}
                          loading="lazy"
                        />
                      ) : (
                        <div className="public-courses-image-placeholder">
                          <FiBookOpen />
                        </div>
                      )}
                    </Link>

                    <div className="public-courses-card-content">
                      <div className="public-courses-card-category">
                        {course.courseCategory || course.courseType || "Course"}
                      </div>

                      <h2>
                        <Link to={`/website/course/${course._id}`}>
                          {course.courseTitle}
                        </Link>
                      </h2>

                      <div className="public-courses-card-meta">
                        {course.duration && (
                          <span>
                            {course.duration} {course.durationUnit || ""}
                          </span>
                        )}

                        {Number(course.totalLectures) > 0 && (
                          <span>
                            {course.totalLectures} Lectures
                          </span>
                        )}
                      </div>

                      <div className="public-courses-card-bottom">
                        <div className="public-courses-price">
                          <strong>{formatPrice(course.price)}</strong>
                          {showMrp && (
                            <del>{formatPrice(course.mrp)}</del>
                          )}
                        </div>

                        <Link
                          to={`/website/course/${course._id}`}
                          className="public-courses-learn-more"
                        >
                          Learn More
                          <FiChevronRight />
                        </Link>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}

          {!loading && totalPages > 1 && (
            <nav
              className="public-courses-pagination"
              aria-label="Course pages"
            >
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => setPage((current) => current - 1)}
                aria-label="Previous page"
              >
                <FiChevronLeft />
              </button>

              {Array.from(
                { length: totalPages },
                (_, index) => index + 1
              ).map((pageNumber) => (
                <button
                  type="button"
                  key={pageNumber}
                  className={page === pageNumber ? "active" : ""}
                  onClick={() => setPage(pageNumber)}
                  aria-current={
                    page === pageNumber ? "page" : undefined
                  }
                >
                  {pageNumber}
                </button>
              ))}

              <button
                type="button"
                disabled={page >= totalPages}
                onClick={() => setPage((current) => current + 1)}
                aria-label="Next page"
              >
                <FiChevronRight />
              </button>
            </nav>
          )}
        </div>
      </section>

      {/* Existing institute footer */}
      {!siteLoading && (
        <WebsiteFooterSection
          settings={footerSettings}
          institute={institute}
          logoUrl={logoUrl}
          socialLinks={headerSettings.socialLinks || []}
        />
      )}
    </main>
  );
}
