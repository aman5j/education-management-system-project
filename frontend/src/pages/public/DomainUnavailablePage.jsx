import { Link } from "react-router-dom";
import { FiAlertTriangle, FiGlobe, FiShield } from "react-icons/fi";

import "./DomainUnavailablePage.css";

const VARIANTS = {
  not_found: {
    title: "Domain Not Configured",
    message:
      "This address is not linked to an active institute portal. Check the URL or contact your institute administrator.",
    tone: "default",
    Icon: FiGlobe,
  },
  unavailable: {
    title: "Institute Portal Unavailable",
    message:
      "This institute portal is currently suspended or still completing provisioning. Contact your institute administrator for assistance.",
    tone: "warning",
    Icon: FiAlertTriangle,
  },
  not_ready: {
    title: "Domain Setup In Progress",
    message:
      "Custom domain routing or HTTPS certificate activation is not complete yet. Please try again later.",
    tone: "warning",
    Icon: FiGlobe,
  },
  platform_blocked: {
    title: "Page Not Available",
    message:
      "Platform administration routes are only accessible from the dedicated platform administration domain.",
    tone: "default",
    Icon: FiShield,
  },
  tenant_blocked_on_platform: {
    title: "Platform Administration Host",
    message:
      "This domain is reserved for Platform Super Admin management. Institute portals must be opened from an institute subdomain or custom domain.",
    tone: "default",
    Icon: FiShield,
    ctaLabel: "Go to Platform Login",
    ctaTo: "/platform/login",
  },
  service_error: {
    title: "Service Temporarily Unavailable",
    message:
      "We could not verify this domain right now. Refresh the page or try again shortly.",
    tone: "warning",
    Icon: FiAlertTriangle,
  },
};

const DomainUnavailablePage = ({ variant = "not_found" }) => {
  const copy = VARIANTS[variant] || VARIANTS.not_found;
  const Icon = copy.Icon;

  return (
    <main className="domain-unavailable-page">
      <section className="domain-unavailable-card" role="status">
        <div
          className={`domain-unavailable-icon ${
            copy.tone === "warning" ? "is-warning" : ""
          }`}
        >
          <Icon />
        </div>

        <h1>{copy.title}</h1>
        <p>{copy.message}</p>

        {copy.ctaTo && (
          <Link className="domain-unavailable-action" to={copy.ctaTo}>
            {copy.ctaLabel}
          </Link>
        )}
      </section>
    </main>
  );
};

export default DomainUnavailablePage;
