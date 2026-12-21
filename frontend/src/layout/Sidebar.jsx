import {
  FiActivity,
  FiAward,
  FiBarChart2,
  FiBell,
  FiBook,
  FiBookOpen,
  FiCalendar,
  FiChevronRight,
  FiClipboard,
  FiCreditCard,
  FiEdit3,
  FiFileText,
  FiGlobe,
  FiGrid,
  FiHelpCircle,
  FiLayers,
  FiLink,
  FiMessageSquare,
  FiPlayCircle,
  FiSearch,
  FiSettings,
  FiShield,
  FiTrendingDown,
  FiUserCheck,
  FiUserPlus,
  FiUsers,
  FiVideo,
  FiX,
} from "react-icons/fi";
import { HiOutlineBars3 } from "react-icons/hi2";
import { Link, useLocation } from "react-router-dom";
import { useEffect, useState } from "react";

import { useAuth } from "../context/AuthContext";
import instituteSettingsService from "../services/instituteSettingsService";
import { getAssetUrl } from "../utils/assetUrl";
import {
  LECTURES_ROUTE_PERMISSIONS,
  canAccessPermissionSpec,
  getUserPermissions,
} from "../utils/permissions";
import "./Sidebar.css";

const DEFAULT_INSTITUTE_LOGO = "/Default%20Institute%20logo.png";

/* Menu order: Enquiry > Admission > Student > Course > Class > Study > Exam > Fees > Admin */
const menuSections = [
  {
    title: "Overview",
    items: [{ label: "Dashboard", path: "/admin/dashboard", icon: FiGrid }],
  },
  {
    title: "Admission Desk",
    items: [
      { label: "Course Enquiries", path: "/admin/enquiries", icon: FiMessageSquare },
      {
        label: "Admissions",
        icon: FiUserPlus,
        children: [
          { label: "Add New Admission", path: "/admin/admissions/add" },
          { label: "Manage Admissions", path: "/admin/admissions" },
        ],
      },
      {
        label: "Students",
        icon: FiUsers,
        children: [
          { label: "Add New Student", path: "/admin/students/add" },
          { label: "Manage Students", path: "/admin/students" },
        ],
      },
    ],
  },
  {
    title: "Academics",
    items: [
      {
        label: "Courses",
        icon: FiBookOpen,
        children: [
          { label: "Course Categories", path: "/admin/categories" },
          { label: "Subjects", path: "/admin/subjects" },
          { label: "Courses", path: "/admin/courses" },
        ],
      },
      { label: "Batches", path: "/admin/batches", icon: FiLayers },
      {
        label: "Attendance",
        icon: FiUserCheck,
        children: [
          { label: "Attendance", path: "/admin/attendance" },
          { label: "Attendance Reports", path: "/admin/reports/attendance" },
        ],
      },
      { label: "Leave Requests", path: "/admin/leave-requests", icon: FiCalendar },
    ],
  },
  {
    title: "Learning",
    items: [
      { label: "Live Classes", path: "/admin/live-classes", icon: FiVideo },
      { label: "Lecture Library", path: "/admin/lectures", icon: FiPlayCircle },
      { label: "Notes", path: "/admin/notes", icon: FiBook },
      { label: "Assignments", path: "/admin/assignments", icon: FiEdit3 },
      {
        label: "Practice Zone",
        icon: FiActivity,
        children: [
          { label: "Manage Practice Tests", path: "/admin/practice" },
          { label: "Attempts & Results", path: "/admin/practice/attempts" },
        ],
      },
    ],
  },
  {
    title: "Examination",
    items: [
      {
        label: "Exams",
        icon: FiFileText,
        children: [
          { label: "Exam Schedule", path: "/admin/exams/schedule" },
          { label: "Exam Access Requests", path: "/admin/exams/access-requests" },
          { label: "Hall Ticket Management", path: "/admin/hall-tickets" },
          { label: "Update Marks", path: "/admin/exams/update-marks" },
          { label: "Result Reports", path: "/admin/result-reports" },
        ],
      },
      // {
      //   label: "Certificates",
      //   icon: FiAward,
      //   children: [
      //     { label: "Manage Certificates", path: "/admin/certificates" },
      //     { label: "Certificate Designs", path: "/admin/certificate-designs" },
      //   ],
      // },
      {
        label: "Certificates",
        icon: FiAward,
        children: [
          { label: "Manage Certificates", path: "/admin/certificates" },
        ],
      },
    ],
  },
  {
    title: "Finance",
    items: [
      {
        label: "Fees Management",
        icon: FiCreditCard,
        children: [
          { label: "Add Fee Payment", path: "/admin/payments" },
          { label: "Fees Payment Reports", path: "/admin/reports/payments" },
        ],
      },
      { label: "Expenses", path: "/admin/expenses", icon: FiTrendingDown },
    ],
  },
  {
    title: "Communication",
    items: [
      { label: "Alert Notice", path: "/admin/alert-notices", icon: FiBell, adminOnly: true },
      { label: "HelpDesk & Support", path: "/admin/support", icon: FiHelpCircle },
    ],
  },
  {
    title: "Administration",
    items: [
      {
        label: "Roles & Staff",
        icon: FiShield,
        children: [
          { label: "Roles", path: "/admin/roles" },
          { label: "Faculty & Staff", path: "/admin/staff" },
        ],
      },
      {
        label: "Website Manager",
        icon: FiGlobe,
        children: [
          { label: "Website Editor", path: "/admin/website-editor" },
          { label: "Pages", path: "/admin/pages" },
          { label: "Media", path: "/admin/media" },
          { label: "SEO", path: "/admin/seo" },
        ],
      },
      {
        label: "Document Studio",
        path: "/admin/document-studio",
        icon: FiClipboard,
      },
      { label: "Reports", path: "/admin/reports", icon: FiBarChart2 },
      {
        label: "Integrations",
        icon: FiLink,
        adminOnly: true,
        children: [
          {
            label: "Google Drive Integration",
            path: "/admin/integrations/google-drive",
          },
        ],
      },
      { label: "Settings/Profile", path: "/admin/profile", icon: FiSettings },
    ],
  },
];

const PATH_PERMISSION_MAP = {
  "/admin/dashboard": "dashboard.view",
  "/admin/admissions": "admissions.view",
  "/admin/admissions/add": "admissions.create",
  "/admin/students": "students.view",
  "/admin/students/add": "students.create",
  "/admin/students/:id/edit": "students.update",
  "/admin/enquiries": "courses.view",
  "/admin/categories": "courses.view",
  "/admin/subjects": "courses.view",
  "/admin/courses": "courses.view",
  "/admin/batches": "batches.view",
  "/admin/attendance": "attendance.view",
  "/admin/leave-requests": "attendance.view",
  "/admin/expenses": "expenses.view",
  "/admin/payments": "payments.view",
  "/admin/reports/payments": "reports.view",
  "/admin/exams/schedule": "exams.view",
  "/admin/hall-tickets": "exams.view",
  "/admin/exams/results": "results.view",
  "/admin/exams/update-marks": "results.view",
  "/admin/result-reports": "results.view",
  "/admin/certificates": "certificates.view",
  // "/admin/certificate-designs": "certificates.view",
  "/admin/staff": "users.view",
  "/admin/communication": "settings.manage",
  "/admin/notes": "notes.view",
  "/admin/lectures": LECTURES_ROUTE_PERMISSIONS,
  "/admin/lectures/reports": [
    "lectures.view",
    "lectures.manage",
    "lectures.manage_own",
    "reports.view",
  ],
  "/admin/assignments": "assignments.view",
  "/admin/live-classes": [
    "live_classes.view",
    "live_classes.create",
    "live_classes.conduct",
    "live_classes.join",
    "live_classes.manage",
    "live_classes.manage_own",
  ],
  "/admin/support": "settings.manage",
  "/admin/alert-notices": "settings.manage",
  "/admin/website-editor": "website.view",
  "/admin/pages": "website.view",
  "/admin/media": "website.view",
  "/admin/seo": "website.view",
  "/admin/reports": "reports.view",
  "/admin/profile": "dashboard.view",
  "/admin/users": "users.view",
  "/admin/roles": "roles.view",
  "/admin/system-settings": "settings.manage",
  "/admin/document-studio": "settings.manage",
};

const canAccessPath = (path, permissions) => {
  // Every staff member should be able to manage their own profile.
  if (path === "/admin/profile") return true;

  const requiredPermission = PATH_PERMISSION_MAP[path];

  return canAccessPermissionSpec(permissions, requiredPermission);
};

const toStaffPath = (path) => path?.replace(/^\/admin(?=\/|$)/, "/staff");

const filterItemsByPermission = (items, permissions, dashboardPath) =>
  items
    .map((item) => {
      if (dashboardPath === "/staff/dashboard" && item.adminOnly) return null;

      if (item.label === "Dashboard") return { ...item, path: dashboardPath };

      if (item.children) {
        const children = item.children
          .filter((child) => canAccessPath(child.path, permissions))
          .map((child) => ({ ...child, path: toStaffPath(child.path) }));

        return children.length ? { ...item, children } : null;
      }

      if (!canAccessPath(item.path, permissions)) return null;

      return { ...item, path: toStaffPath(item.path) };
    })
    .filter(Boolean);

const getVisibleSections = (user, dashboardPath) => {
  if (user?.role === "admin") return menuSections;

  if (user?.role === "staff") {
    const permissions =
      user?.assignedRole?.isActive === true ? getUserPermissions(user) : [];

    return menuSections
      .map((section) => ({
        ...section,
        items: filterItemsByPermission(section.items, permissions, dashboardPath),
      }))
      .filter((section) => section.items.length);
  }

  return [
    {
      title: "Overview",
      items: [{ label: "Dashboard", path: dashboardPath, icon: FiGrid }],
    },
  ];
};

/* Only the longest matching path is highlighted */
const findActivePath = (sections, pathname) =>
  sections
    .flatMap((section) => section.items)
    .flatMap((item) => item.children || [item])
    .map((item) => item.path)
    .filter((path) => pathname === path || pathname.startsWith(`${path}/`))
    .sort((a, b) => b.length - a.length)[0];

const searchSections = (sections, query) => {
  const text = query.trim().toLowerCase();
  if (!text) return sections;

  const matches = (label) => label.toLowerCase().includes(text);

  return sections
    .map((section) => ({
      ...section,
      items: section.items
        .map((item) => {
          if (matches(item.label)) return item;

          const children = item.children?.filter((child) => matches(child.label));
          return children?.length ? { ...item, children } : null;
        })
        .filter(Boolean),
    }))
    .filter((section) => section.items.length);
};

const Sidebar = ({
  collapsed,
  mobileOpen,
  onToggle,
  onCloseMobile,
  openMenus,
  onToggleMenu,
  dashboardPath = "/admin/dashboard",
}) => {
  const { pathname } = useLocation();
  const { user } = useAuth();

  const [instituteLogo, setInstituteLogo] = useState("");
  const [logoLoadFailed, setLogoLoadFailed] = useState(false);
  const [query, setQuery] = useState("");
  const [closedActiveMenu, setClosedActiveMenu] = useState("");

  useEffect(() => {
    let mounted = true;

    const loadInstituteLogo = async () => {
      try {
        const branding = await instituteSettingsService.getPublicBranding();

        if (mounted) {
          setInstituteLogo(branding?.logoUrl || "");
          setLogoLoadFailed(false);
        }
      } catch (error) {
        console.error("Unable to load institute logo:", error);
      }
    };

    const handleLogoUpdated = (event) => {
      setInstituteLogo(event.detail?.logoUrl || "");
      setLogoLoadFailed(false);
    };

    loadInstituteLogo();
    window.addEventListener("ems:institute-logo-updated", handleLogoUpdated);

    return () => {
      mounted = false;
      window.removeEventListener("ems:institute-logo-updated", handleLogoUpdated);
    };
  }, []);

  useEffect(() => {
    setClosedActiveMenu("");
    setQuery("");
  }, [pathname]);

  const displayedLogo =
    instituteLogo && !logoLoadFailed
      ? getAssetUrl(instituteLogo)
      : DEFAULT_INSTITUTE_LOGO;

  // On mobile the drawer always shows full labels
  const compact = collapsed && !mobileOpen;

  const sections = getVisibleSections(user, dashboardPath);
  const activePath = findActivePath(sections, pathname);
  const shownSections = compact ? sections : searchSections(sections, query);
  const searching = !compact && Boolean(query.trim());

  const handleParentClick = (label, childActive) => {
    if (compact) {
      onToggle();
      setClosedActiveMenu("");
      if (!openMenus[label]) onToggleMenu(label);
      return;
    }

    if (childActive) {
      setClosedActiveMenu((current) => (current === label ? "" : label));
      return;
    }

    onToggleMenu(label);
  };

  const renderItem = (item) => {
    const Icon = item.icon;

    if (!item.children) {
      const active = item.path === activePath;

      return (
        <Link
          key={item.label}
          to={item.path}
          title={compact ? item.label : undefined}
          aria-current={active ? "page" : undefined}
          className={`sidebar-link ${active ? "sidebar-link-active" : ""}`}
          onClick={onCloseMobile}
        >
          <span className="sidebar-icon">
            <Icon />
          </span>
          {!compact && <span className="sidebar-label">{item.label}</span>}
        </Link>
      );
    }

    const childActive = item.children.some((child) => child.path === activePath);
    const menuOpen =
      searching ||
      (childActive ? closedActiveMenu !== item.label : Boolean(openMenus[item.label]));

    return (
      <div className="sidebar-group" key={item.label}>
        <button
          type="button"
          title={compact ? item.label : undefined}
          aria-expanded={!compact && menuOpen}
          className={`sidebar-link ${childActive ? "sidebar-link-active-parent" : ""}`}
          onClick={() => handleParentClick(item.label, childActive)}
        >
          <span className="sidebar-icon">
            <Icon />
          </span>

          {!compact && (
            <>
              <span className="sidebar-label">{item.label}</span>
              <FiChevronRight
                className={`sidebar-chevron ${menuOpen ? "sidebar-chevron-open" : ""}`}
              />
            </>
          )}
        </button>

        {!compact && (
          <div className={`sidebar-submenu-wrap ${menuOpen ? "sidebar-submenu-wrap-open" : ""}`}>
            <div className="sidebar-submenu-inner">
              <div className="sidebar-submenu">
                {item.children.map((child) => {
                  const active = child.path === activePath;

                  return (
                    <Link
                      key={child.path}
                      to={child.path}
                      aria-current={active ? "page" : undefined}
                      className={`sidebar-submenu-link ${
                        active ? "sidebar-submenu-link-active" : ""
                      }`}
                      onClick={onCloseMobile}
                    >
                      {child.label}
                    </Link>
                  );
                })}
              </div>
            </div>
          </div>
        )}
      </div>
    );
  };

  return (
    <>
      {mobileOpen && <div className="sidebar-overlay" onClick={onCloseMobile} />}

      <aside
        className={`admin-sidebar ${compact ? "admin-sidebar-collapsed" : ""} ${
          mobileOpen ? "admin-sidebar-mobile-open" : ""
        }`}
      >
        <div className="sidebar-header">
          <Link to={dashboardPath} className="sidebar-brand" onClick={onCloseMobile}>
            <img
              src={displayedLogo}
              alt="Institute Logo"
              className="sidebar-logo"
              onError={() => setLogoLoadFailed(true)}
            />
          </Link>

          <button
            type="button"
            className="sidebar-mobile-close"
            onClick={onCloseMobile}
            aria-label="Close menu"
          >
            <FiX />
          </button>

          <button
            type="button"
            className="sidebar-collapse-button"
            onClick={onToggle}
            aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          >
            <HiOutlineBars3 />
          </button>
        </div>

        {!compact && (
          <label className="sidebar-search">
            <FiSearch />
            <input
              type="text"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search menu..."
              aria-label="Search menu"
            />
          </label>
        )}

        <div className="sidebar-scroll">
          <nav className="sidebar-navigation">
            {shownSections.map((section) => (
              <div className="sidebar-section" key={section.title}>
                <div className="sidebar-section-title">
                  {!compact && section.title}
                </div>
                {section.items.map(renderItem)}
              </div>
            ))}

            {!shownSections.length && (
              <p className="sidebar-empty">No menu found</p>
            )}
          </nav>
        </div>
      </aside>
    </>
  );
};

export default Sidebar;