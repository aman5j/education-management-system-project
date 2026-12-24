
import { useEffect, useState } from "react";
import { FiX, FiRefreshCw } from "react-icons/fi";
import DOMPurify from "dompurify";

import websiteEditorService from "../../../../services/websiteEditorService";
import instituteSettingsService from "../../../../services/instituteSettingsService";
import contactUsService from "../../../../services/contactUsService";
import { getAssetUrl } from "../../../../utils/assetUrl";

import WebsiteHeaderSection from "./WebsiteHeaderSection";
import WebsiteFooterSection from "./WebsiteFooterSection";

import "../WebsiteEditor.css";
import "../ContactUs.phase16.css";
import "../Footer.phase17.css";
import "./WebsitePolicyPreviewModal.css";

const DEFAULT_HEADER = {
  topbarEnabled: true,
  announcementText: "",
  showTopbarEmail: true,
  showTopbarPhone: true,
  quickLinks: [],
  socialLinks: [],
  showInstituteLogo: true,
  showInstituteName: true,
  showLoginButton: true,
  loginButtonLabel: "Login/Register",
  loginButtonUrl: "/login",
  showEnquiryButton: true,
  enquiryButtonLabel: "Book Free Demo",
  enquiryButtonUrl: "/contact",
};

const POLICY_LABELS = {
  "privacy-policy": "Privacy Policy",
  "terms-and-conditions": "Terms & Conditions",
  "refund-policy": "Refund Policy",
};

export default function WebsitePolicyPreviewModal({
  policyType,
  policy,
  onClose,
}) {
  const [header, setHeader] = useState(DEFAULT_HEADER);
  const [menu, setMenu] = useState({ items: [] });
  const [institute, setInstitute] = useState({});
  const [logoUrl, setLogoUrl] = useState("");
  const [footerSettings, setFooterSettings] = useState({});
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");

  useEffect(() => {
    let cancelled = false;

    const loadPreviewLayout = async () => {
      setLoading(true);
      setLoadError("");

      const results = await Promise.allSettled([
        websiteEditorService.getPublicHeaderSettings(),
        websiteEditorService.getPublicMenuSettings(),
        instituteSettingsService.getPublicBranding(),
        contactUsService.getPublicContactData(),
        websiteEditorService.getPublicFooterSettings(),
      ]);

      if (cancelled) return;

      const [
        headerResult,
        menuResult,
        brandingResult,
        contactResult,
        footerResult,
      ] = results;

      const headerData =
        headerResult.status === "fulfilled"
          ? headerResult.value || {}
          : {};

      const menuData =
        menuResult.status === "fulfilled"
          ? menuResult.value || { items: [] }
          : { items: [] };

      const brandingData =
        brandingResult.status === "fulfilled"
          ? brandingResult.value || {}
          : {};

      const contactData =
        contactResult.status === "fulfilled"
          ? contactResult.value || {}
          : {};

      const footerData =
        footerResult.status === "fulfilled"
          ? footerResult.value || {}
          : {};

      const resolvedLogo =
        brandingData.logoUrl ||
        footerData.institute?.logoUrl ||
        "";

      setHeader({
        ...DEFAULT_HEADER,
        ...headerData,
      });

      setMenu(menuData);

      setInstitute({
        ...(contactData.contact || {}),
        ...(footerData.institute || {}),
        logoUrl: resolvedLogo,
      });

      setLogoUrl(resolvedLogo ? getAssetUrl(resolvedLogo) : "");
      setFooterSettings(footerData.settings || {});

      if (results.every((result) => result.status === "rejected")) {
        setLoadError(
          "Website branding could not be loaded. The policy content preview is still available."
        );
      }

      setLoading(false);
    };

    loadPreviewLayout();

    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    const handleKeyDown = (event) => {
      if (event.key === "Escape") onClose();
    };

    document.addEventListener("keydown", handleKeyDown);

    return () => {
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [onClose]);

  const safeContent = DOMPurify.sanitize(
    typeof policy?.contentHtml === "string"
      ? policy.contentHtml
      : "",
    {
      USE_PROFILES: {
        html: true,
      },
    }
  );

  const bannerUrl = policy?.bannerImageUrl
    ? getAssetUrl(policy.bannerImageUrl)
    : "";

  const label = POLICY_LABELS[policyType] || "Policy";

  return (
    <div
      className="we-policy-preview-overlay"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <section
        className="we-policy-preview-dialog"
        role="dialog"
        aria-modal="true"
        aria-label={`${label} preview`}
      >
        <div className="we-policy-preview-toolbar">
          <div>
            <strong>{label} Preview</strong>
            <span>
              Draft preview · Not published to the public website
            </span>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close policy preview"
          >
            <FiX />
          </button>
        </div>

        {loading ? (
          <div className="we-policy-preview-loading">
            <FiRefreshCw className="we-policy-preview-spin" />
            Loading website layout...
          </div>
        ) : (
          <div className="we-policy-preview-viewport">
            {loadError && (
              <div className="we-policy-preview-warning">
                {loadError}
              </div>
            )}

            <div className="we-policy-preview-site">
              <WebsiteHeaderSection
                header={header}
                institute={institute}
                logoUrl={logoUrl}
                menu={menu}
                publicSite
              />

              <article className="we-policy-preview-article">
                {bannerUrl && (
                  <div className="we-policy-preview-banner">
                    <img
                      src={bannerUrl}
                      alt={`${policy?.title || label} banner`}
                    />
                  </div>
                )}

                <div className="we-policy-preview-content">
                  <div className="we-policy-preview-breadcrumb">
                    Home / {label}
                  </div>

                  <header>
                    <span>Institute Policy</span>
                    <h1>{policy?.title || label}</h1>
                  </header>

                  {safeContent.trim() ? (
                    <div
                      className="we-policy-preview-rich-content"
                      dangerouslySetInnerHTML={{
                        __html: safeContent,
                      }}
                    />
                  ) : (
                    <p className="we-policy-preview-empty">
                      Your policy content will appear here.
                    </p>
                  )}
                </div>
              </article>

              <WebsiteFooterSection
                settings={footerSettings}
                institute={institute}
                logoUrl={logoUrl}
                socialLinks={header.socialLinks || []}
              />
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
