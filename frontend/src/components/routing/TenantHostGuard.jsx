
import { useEffect, useMemo, useState } from "react";
import { Navigate, useLocation } from "react-router-dom";

import DomainUnavailablePage from "../../pages/public/DomainUnavailablePage";
import instituteSettingsService from "../../services/instituteSettingsService";
import siteSettingsService from "../../services/siteSettingsService";
import { getAssetUrl } from "../../utils/assetUrl";
import {
  classifyHost,
  getRouteAccessDecision,
} from "../../utils/tenantHost";

const DEFAULT_DOCUMENT_TITLE = "Education Management System";
const DEFAULT_DESCRIPTION = "Education Management System";

const getDefaultFaviconHref = () => {
  const link = document.querySelector('link[rel~="icon"]');
  return link?.getAttribute("href") || "";
};

let defaultFaviconHref = "";

const updateMetaDescription = (description) => {
  let meta = document.querySelector('meta[name="description"]');

  if (!meta) {
    meta = document.createElement("meta");
    meta.name = "description";
    document.head.appendChild(meta);
  }

  meta.setAttribute(
    "content",
    description || DEFAULT_DESCRIPTION
  );
};

const updateFavicon = (faviconUrl) => {
  let link = document.querySelector('link[rel~="icon"]');

  if (!link) {
    link = document.createElement("link");
    link.rel = "icon";
    document.head.appendChild(link);
  }

  if (!defaultFaviconHref) {
    defaultFaviconHref = getDefaultFaviconHref();
  }

  link.href = faviconUrl
    ? getAssetUrl(faviconUrl)
    : defaultFaviconHref || "/favicon.ico";
};

const mapBrandingErrorToVariant = (error) => {
  const status = error?.response?.status;
  const code = error?.response?.data?.code;

  if (code === "INSTITUTE_NOT_FOUND" || status === 404) {
    return "not_found";
  }

  if (
    code === "DOMAIN_ROUTING_NOT_VERIFIED" ||
    code === "DOMAIN_SSL_NOT_ACTIVE"
  ) {
    return "not_ready";
  }

  if (
    code === "INSTITUTE_NOT_AVAILABLE" ||
    code === "LEGACY_SHARED_HOST_DISABLED" ||
    status === 403
  ) {
    return "unavailable";
  }

  return "service_error";
};

const isLocalDevelopmentHost = (hostname) =>
  ["localhost", "127.0.0.1", "::1"].includes(
    String(hostname || "").toLowerCase()
  );

const isLegacyNetlifyHost = (hostname) =>
  String(hostname || "").toLowerCase() ===
  "education-management-frontend.netlify.app";

const TenantHostGuard = ({ children }) => {
  const location = useLocation();

  const hostClassification = useMemo(
    () =>
      classifyHost(
        typeof window !== "undefined"
          ? window.location.hostname
          : ""
      ),
    []
  );

  const decision = useMemo(
    () =>
      getRouteAccessDecision({
        pathname: location.pathname,
        hostClassification,
      }),
    [location.pathname, hostClassification]
  );

  const [tenantState, setTenantState] = useState({
    checkedHost: "",
    unavailableVariant: "",
  });

  const isLocalHost = isLocalDevelopmentHost(
    hostClassification.hostname
  );

  // Localhost uses the backend's trusted EMS_DEV_INSTITUTE_ID
  // resolution, even though it is classified as shared/local.
  const shouldLoadInstituteMetadata =
  decision.requiresTenantResolution ||
  isLocalHost ||
  isLegacyNetlifyHost(hostClassification.hostname);

  useEffect(() => {
    if (hostClassification.isPlatformHost) {
      document.title = "EMS Platform Administration";
      updateMetaDescription(DEFAULT_DESCRIPTION);
      updateFavicon("");
      return;
    }

    if (hostClassification.isReservedPlatformHost) {
      document.title = DEFAULT_DOCUMENT_TITLE;
      updateMetaDescription(DEFAULT_DESCRIPTION);
      updateFavicon("");
      return;
    }

    if (!shouldLoadInstituteMetadata) {
      return;
    }

    if (tenantState.checkedHost === hostClassification.hostname) {
      return;
    }

    let cancelled = false;

    const loadTenantMetadata = async () => {
      try {
        const [brandingResult, siteSettingsResult] =
          await Promise.allSettled([
            instituteSettingsService.getPublicBranding(),
            siteSettingsService.getPublicSettings(),
          ]);

        if (cancelled) return;

        if (brandingResult.status === "rejected") {
          throw brandingResult.reason;
        }

        const branding = brandingResult.value || {};

        const siteSettings =
          siteSettingsResult.status === "fulfilled"
            ? siteSettingsResult.value || {}
            : {};

        const title =
          siteSettings.siteTitle?.trim() ||
          branding.instituteName ||
          DEFAULT_DOCUMENT_TITLE;

        document.title = title;

        updateMetaDescription(
          siteSettings.siteDescription?.trim() ||
            DEFAULT_DESCRIPTION
        );

        updateFavicon(siteSettings.faviconUrl || "");

        setTenantState({
          checkedHost: hostClassification.hostname,
          unavailableVariant: "",
        });
      } catch (error) {
        if (cancelled) return;

        document.title = DEFAULT_DOCUMENT_TITLE;
        updateMetaDescription(DEFAULT_DESCRIPTION);
        updateFavicon("");

        setTenantState({
          checkedHost: hostClassification.hostname,
          unavailableVariant: mapBrandingErrorToVariant(error),
        });
      }
    };

    loadTenantMetadata();

    return () => {
      cancelled = true;
    };
  }, [
    hostClassification,
    shouldLoadInstituteMetadata,
    tenantState.checkedHost,
  ]);

  if (decision.action === "redirect_platform_login") {
    return <Navigate to="/platform/login" replace />;
  }

  if (decision.action === "block_tenant_on_platform_host") {
    return (
      <DomainUnavailablePage variant="tenant_blocked_on_platform" />
    );
  }

  if (decision.action === "block_platform_on_tenant_host") {
    return (
      <DomainUnavailablePage variant="platform_blocked" />
    );
  }

  if (decision.requiresTenantResolution) {
    if (hostClassification.isReservedPlatformHost) {
      return <DomainUnavailablePage variant="not_found" />;
    }

    if (tenantState.checkedHost !== hostClassification.hostname) {
      return (
        <main className="domain-unavailable-page">
          <section
            className="domain-unavailable-card"
            role="status"
          >
            <p>Loading institute portal...</p>
          </section>
        </main>
      );
    }

    if (tenantState.unavailableVariant) {
      return (
        <DomainUnavailablePage
          variant={tenantState.unavailableVariant}
        />
      );
    }
  }

  return children;
};

export default TenantHostGuard;
