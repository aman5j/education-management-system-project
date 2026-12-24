
import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import DOMPurify from "dompurify";
import {
  FiArrowLeft,
  FiFileText,
  FiRefreshCw,
} from "react-icons/fi";

import websiteEditorService from "../../services/websiteEditorService";
import instituteSettingsService from "../../services/instituteSettingsService";
import contactUsService from "../../services/contactUsService";
import { getAssetUrl } from "../../utils/assetUrl";

import WebsiteHeaderSection from "../admin/website-editor/components/WebsiteHeaderSection";
import WebsiteFooterSection from "../admin/website-editor/components/WebsiteFooterSection";

import "../admin/website-editor/WebsiteEditor.css";
import "../admin/website-editor/WebsitePreviewPage.css";
import "../admin/website-editor/ContactUs.phase16.css";
import "../admin/website-editor/Footer.phase17.css";
import "./WebsitePolicyPage.css";

const POLICY_CONFIG = {
  "privacy-policy": {
    label: "Privacy Policy",
  },
  "terms-and-conditions": {
    label: "Terms & Conditions",
  },
  "refund-policy": {
    label: "Refund Policy",
  },
};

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
  loginButtonLabel: "Login",
  loginButtonUrl: "/login",
  showEnquiryButton: true,
  enquiryButtonLabel: "Enquire Now",
  enquiryButtonUrl: "/contact",
};

const getSafePolicyHtml = (html) =>
  DOMPurify.sanitize(typeof html === "string" ? html : "", {
    USE_PROFILES: {
      html: true,
    },
  });

export default function WebsitePolicyPage({ policyType }) {
  const policyConfig = POLICY_CONFIG[policyType];

  const [policy, setPolicy] = useState(null);
  const [header, setHeader] = useState(DEFAULT_HEADER);
  const [menu, setMenu] = useState({ items: [] });
  const [institute, setInstitute] = useState({});
  const [logoUrl, setLogoUrl] = useState("");
  const [footerSettings, setFooterSettings] = useState({});
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);
  const [error, setError] = useState("");

  const loadPage = useCallback(async () => {
    if (!policyConfig) {
      setNotFound(true);
      setLoading(false);
      return;
    }

    setLoading(true);
    setNotFound(false);
    setError("");

    const results = await Promise.allSettled([
      websiteEditorService.getPublicWebsitePolicy(policyType),
      websiteEditorService.getPublicHeaderSettings(),
      websiteEditorService.getPublicMenuSettings(),
      instituteSettingsService.getPublicBranding(),
      contactUsService.getPublicContactData(),
      websiteEditorService.getPublicFooterSettings(),
    ]);

    const [
      policyResult,
      headerResult,
      menuResult,
      brandingResult,
      contactResult,
      footerResult,
    ] = results;

    if (policyResult.status === "fulfilled" && policyResult.value) {
    setPolicy(policyResult.value);
    } else if (
    policyResult.status === "rejected" &&
    policyResult.reason?.response?.status !== 404
    ) {
    setPolicy(null);
    setError(
        "We could not load this policy right now. Please try again."
    );
    } else {
    setPolicy(null);
    setNotFound(true);
    }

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

    const instituteData = {
      ...(contactData.contact || {}),
      ...(footerData.institute || {}),
      logoUrl:
        brandingData.logoUrl ||
        footerData.institute?.logoUrl ||
        "",
    };

    setHeader({
      ...DEFAULT_HEADER,
      ...headerData,
    });

    setMenu(menuData);
    setInstitute(instituteData);
    setFooterSettings(footerData.settings || {});

    setLogoUrl(
      brandingData.logoUrl || footerData.institute?.logoUrl
        ? getAssetUrl(
            brandingData.logoUrl ||
              footerData.institute?.logoUrl
          )
        : ""
    );

    

    setLoading(false);
  }, [policyConfig, policyType]);

  useEffect(() => {
    let active = true;

    const run = async () => {
      await loadPage();

      if (!active) return;
    };

    run();

    return () => {
      active = false;
    };
  }, [loadPage]);

  if (loading) {
    return (
      <main className="we-policy-public-state">
        <FiRefreshCw className="we-policy-spin" />
        <span>Loading policy...</span>
      </main>
    );
  }

  if (notFound || !policyConfig) {
    return (
      <main className="we-policy-public-page">
        <WebsiteHeaderSection
          header={header}
          institute={institute}
          logoUrl={logoUrl}
          menu={menu}
          publicSite
        />

        <section className="we-policy-public-state we-policy-public-empty">
          <FiFileText />
          <h1>
            {policyConfig?.label || "Policy"} Not Available
          </h1>
          <p>
            This policy has not been published by the institute yet.
          </p>
          <Link to="/website" className="we-policy-home-link">
            <FiArrowLeft />
            Back to Website
          </Link>
        </section>

        <WebsiteFooterSection
          settings={footerSettings}
          institute={institute}
          logoUrl={logoUrl}
          socialLinks={header.socialLinks || []}
        />
      </main>
    );
  }

  if (error && !policy) {
    return (
      <main className="we-policy-public-page">
        <WebsiteHeaderSection
          header={header}
          institute={institute}
          logoUrl={logoUrl}
          menu={menu}
          publicSite
        />

        <section className="we-policy-public-state">
          <p>{error}</p>
          <button type="button" onClick={loadPage}>
            <FiRefreshCw />
            Try Again
          </button>
        </section>

        <WebsiteFooterSection
          settings={footerSettings}
          institute={institute}
          logoUrl={logoUrl}
          socialLinks={header.socialLinks || []}
        />
      </main>
    );
  }

  const bannerUrl = policy.bannerImageUrl
    ? getAssetUrl(policy.bannerImageUrl)
    : "";

  return (
    <main className="we-policy-public-page">
      <WebsiteHeaderSection
        header={header}
        institute={institute}
        logoUrl={logoUrl}
        menu={menu}
        publicSite
      />

      <article className="we-policy-article">
        {bannerUrl && (
          <div className="we-policy-banner">
            <img
              src={bannerUrl}
              alt={`${policy.title || policyConfig.label} banner`}
            />
          </div>
        )}

        <div className="we-policy-article-container">
          <div className="we-policy-breadcrumb">
            <Link to="/website">Home</Link>
            <span>/</span>
            <span>{policyConfig.label}</span>
          </div>

          <header className="we-policy-heading">
            <span className="we-policy-eyebrow">
              Institute Policy
            </span>

            <h1>{policy.title || policyConfig.label}</h1>

            {policy.publishedAt && (
              <p>
                Last updated:{" "}
                {new Date(policy.publishedAt).toLocaleDateString(
                  "en-IN",
                  {
                    day: "numeric",
                    month: "long",
                    year: "numeric",
                  }
                )}
              </p>
            )}
          </header>

          <div
            className="we-policy-content"
            dangerouslySetInnerHTML={{
              __html: getSafePolicyHtml(policy.contentHtml),
            }}
          />
        </div>
      </article>

      <WebsiteFooterSection
        settings={footerSettings}
        institute={institute}
        logoUrl={logoUrl}
        socialLinks={header.socialLinks || []}
      />
    </main>
  );
}
