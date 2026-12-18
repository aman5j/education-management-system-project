import { useEffect, useMemo, useState } from "react";
import { Navigate, useLocation } from "react-router-dom";

import DomainUnavailablePage from "../../pages/public/DomainUnavailablePage";
import instituteSettingsService from "../../services/instituteSettingsService";
import { classifyHost, getRouteAccessDecision } from "../../utils/tenantHost";

const DEFAULT_DOCUMENT_TITLE = "Education Management System";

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

const TenantHostGuard = ({ children }) => {
  const location = useLocation();

  const hostClassification = useMemo(
    () =>
      classifyHost(
        typeof window !== "undefined" ? window.location.hostname : ""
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

  useEffect(() => {
    if (hostClassification.isPlatformHost) {
      document.title = "EMS Platform Administration";
      return;
    }

    if (hostClassification.isReservedPlatformHost) {
      document.title = DEFAULT_DOCUMENT_TITLE;
      return;
    }

    if (
      !decision.requiresTenantResolution ||
      tenantState.checkedHost === hostClassification.hostname
    ) {
      return;
    }

    let cancelled = false;

    instituteSettingsService
      .getPublicBranding()
      .then((branding) => {
        if (cancelled) return;

        document.title = branding?.instituteName
          ? `${branding.instituteName} | EMS`
          : DEFAULT_DOCUMENT_TITLE;

        setTenantState({
          checkedHost: hostClassification.hostname,
          unavailableVariant: "",
        });
      })
      .catch((error) => {
        if (cancelled) return;

        document.title = DEFAULT_DOCUMENT_TITLE;
        setTenantState({
          checkedHost: hostClassification.hostname,
          unavailableVariant: mapBrandingErrorToVariant(error),
        });
      });

    return () => {
      cancelled = true;
    };
  }, [
    hostClassification,
    decision.requiresTenantResolution,
    tenantState.checkedHost,
  ]);

  if (decision.action === "redirect_platform_login") {
    return <Navigate to="/platform/login" replace />;
  }

  if (decision.action === "block_tenant_on_platform_host") {
    return <DomainUnavailablePage variant="tenant_blocked_on_platform" />;
  }

  if (decision.action === "block_platform_on_tenant_host") {
    return <DomainUnavailablePage variant="platform_blocked" />;
  }

  if (decision.requiresTenantResolution) {
    if (hostClassification.isReservedPlatformHost) {
      return <DomainUnavailablePage variant="not_found" />;
    }

    if (tenantState.checkedHost !== hostClassification.hostname) {
      return (
        <main className="domain-unavailable-page">
          <section className="domain-unavailable-card" role="status">
            <p>Loading institute portal...</p>
          </section>
        </main>
      );
    }

    if (tenantState.unavailableVariant) {
      return (
        <DomainUnavailablePage variant={tenantState.unavailableVariant} />
      );
    }
  }

  return children;
};

export default TenantHostGuard;
