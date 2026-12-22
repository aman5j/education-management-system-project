
import {
  FiChevronDown,
  FiMail,
  FiPhone,
} from "react-icons/fi";

import "./WebsiteHeaderSection.css";

const DEFAULT_HEADER = {
  topbarEnabled: true,
  announcementText: "",
  showTopbarEmail: true,
  showTopbarPhone: true,
  showInstituteLogo: true,
  showInstituteName: true,
  showLoginButton: true,
  loginButtonLabel: "Login/Register",
  loginButtonUrl: "/login",
  showEnquiryButton: true,
  enquiryButtonLabel: "Book Free Demo",
  enquiryButtonUrl: "/contact",
  quickLinks: [],
};

export default function WebsiteHeaderSection({
  header = {},
  institute = {},
  logoUrl = "",
  menu = { items: [] },
  publicSite = true,
}) {
  const settings = {
    ...DEFAULT_HEADER,
    ...(header || {}),
  };

  const navigationItems = Array.isArray(menu?.items)
    ? menu.items.filter((item) => item.isVisible !== false)
    : [];

  const resolveWebsiteLink = (url) => {
    if (!publicSite) return url || "#";

    if (!url || url === "/") return "/website";
    if (url === "/contact") return "/website#contact";

    return url;
  };

  const getLinkProps = (item) => ({
    href: resolveWebsiteLink(item.url),
    target: item.openInNewTab ? "_blank" : undefined,
    rel: item.openInNewTab ? "noopener noreferrer" : undefined,
  });

  return (
    <div className="we-shared-header we-reference-header">
      {settings.topbarEnabled && (
        <div className="we-public-topbar">
          <div className="we-public-topbar-inner">
            <div className="we-public-topbar-contact">
              {settings.showTopbarEmail && institute.email && (
                <span className="we-topbar-contact-item">
                  <FiMail />
                  {institute.email}
                </span>
              )}

              {settings.showTopbarPhone && institute.phone && (
                <span className="we-topbar-contact-item">
                  <FiPhone />
                  {institute.phone}
                </span>
              )}

              {settings.announcementText && (
                <span className="we-public-announcement">
                  {settings.announcementText}
                </span>
              )}
            </div>

            <div className="we-public-topbar-actions">
              {settings.showLoginButton && (
                <a
                  className="we-topbar-login"
                  href={settings.loginButtonUrl || "/login"}
                >
                  {settings.loginButtonLabel || "Login/Register"}
                </a>
              )}

              {settings.showEnquiryButton && (
                <a
                  className="we-topbar-demo"
                  href={resolveWebsiteLink(
                    settings.enquiryButtonUrl || "/contact"
                  )}
                >
                  {settings.enquiryButtonLabel || "Book Free Demo"}
                </a>
              )}

              {(settings.quickLinks || []).map((link, index) => (
                <a
                  className="we-topbar-quick-link"
                  key={`${link.label}-${index}`}
                  href={resolveWebsiteLink(link.url)}
                  target={link.openInNewTab ? "_blank" : undefined}
                  rel={
                    link.openInNewTab
                      ? "noopener noreferrer"
                      : undefined
                  }
                >
                  {link.label}
                </a>
              ))}
            </div>
          </div>
        </div>
      )}

      <header className="we-public-main-header">
        <div className="we-public-main-header-inner">
          <a
            className="we-public-brand"
            href={publicSite ? "/website" : "/"}
            aria-label="Institute home"
          >
            {settings.showInstituteLogo && logoUrl ? (
              <img src={logoUrl} alt="Institute logo" />
            ) : settings.showInstituteName ? (
              <strong>
                {institute.instituteName ||
                  institute.name ||
                  "Institute"}
              </strong>
            ) : null}
          </a>

          <nav
            className="we-public-menu-placeholder"
            aria-label="Main navigation"
          >
            {navigationItems.map((item) => {
              const children = Array.isArray(item.children)
                ? item.children.filter(
                    (child) => child.isVisible !== false
                  )
                : [];

              return (
                <div
                  className={`we-preview-menu-item ${
                    children.length ? "has-dropdown" : ""
                  }`}
                  key={item.key || item.label}
                >
                  <a
                    className="we-preview-menu-link"
                    {...getLinkProps(item)}
                  >
                    <span>{item.label}</span>
                    {children.length > 0 && <FiChevronDown />}
                  </a>

                  {children.length > 0 && (
                    <div className="we-preview-dropdown">
                      {children.map((child) => (
                        <a
                          key={child.key || child.label}
                          {...getLinkProps(child)}
                        >
                          {child.label}
                        </a>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}

            {!publicSite && navigationItems.length === 0 && (
              <span className="we-preview-no-menu">
                Add menu items from the Menu editor
              </span>
            )}
          </nav>
        </div>
      </header>
    </div>
  );
}
