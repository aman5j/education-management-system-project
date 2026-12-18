import { useCallback, useEffect, useMemo, useState } from "react";

import {
  FiActivity,
  FiAlertCircle,
  FiCheckCircle,
  FiClock,
  FiCopy,
  FiEdit2,
  FiGlobe,
  FiLink,
  FiList,
  FiLock,
  FiPlus,
  FiRefreshCw,
  FiSearch,
  FiShield,
  FiTrash2,
  FiX,
} from "react-icons/fi";

import platformInstituteService from "../../services/platformInstituteService";
import notification, {
  getApiErrorMessage,
} from "../../utils/notification";

import "./PlatformDomains.css";

const getInstituteId = (institute) =>
  institute?._id || institute?.id;

const formatDate = (value) => {
  if (!value) return "—";

  const date = new Date(value);

  return Number.isNaN(date.getTime())
    ? "—"
    : date.toLocaleString();
};

const ownershipLabel = (status) => {
  const labels = {
    not_started: "Not verified",
    pending: "Pending",
    verified: "Verified",
  };

  return labels[status] || "Unknown";
};

const routingLabel = (status) => {
  const labels = {
    not_configured: "Not configured",
    pending: "Pending",
    verified: "Verified",
    failed: "Failed",
  };

  return labels[status] || "Not configured";
};

const sslLabel = (status) => {
  const labels = {
    not_configured: "Not configured",
    pending: "Pending",
    active: "Active",
    failed: "Failed",
  };

  return labels[status] || "Not configured";
};

const attachLabel = (status) => {
  const labels = {
    not_attached: "Not attached",
    attaching: "Attaching",
    attached: "Attached",
    detach_pending: "Detach pending",
    failed: "Attach failed",
  };

  return labels[status] || "Not attached";
};

const auditActionLabel = (action) => {
  const labels = {
    domain_added: "Domain added",
    domain_edited: "Domain edited",
    domain_removed: "Domain removed",
    verification_requested: "TXT verification requested",
    verification_succeeded: "Ownership verified",
    verification_failed: "Ownership check failed",
    verification_expired: "Verification token expired",
    routing_check_performed: "Routing check performed",
    routing_verified: "Routing verified",
    netlify_attach_succeeded: "Attached to Netlify",
    netlify_attach_failed: "Netlify attachment failed",
    netlify_detach_succeeded: "Detached from Netlify",
    netlify_detach_failed: "Netlify detachment failed",
    ssl_provision_requested: "SSL provisioning requested",
    ssl_sync_checked: "SSL status synchronized",
    ssl_activated: "SSL certificate activated",
    ssl_failed: "SSL check failed",
  };

  return labels[action] || action || "Activity";
};

const badgeTone = (status) => {
  if (["verified", "active", "ready", "attached"].includes(status)) {
    return "verified";
  }
  if (["pending", "provisioning", "suspended", "attaching", "detach_pending"].includes(status)) {
    return "pending";
  }
  if (["failed", "deactivated"].includes(status)) return "failed";
  return "not-verified";
};

const PlatformDomains = () => {
  const [domains, setDomains] = useState([]);
  const [loading, setLoading] = useState(true);
  const [actionId, setActionId] = useState(null);
  const [generatedRecords, setGeneratedRecords] = useState({});

  const [search, setSearch] = useState("");
  const [filterMode, setFilterMode] = useState("all");

  const [domainModal, setDomainModal] = useState(null);
  const [domainInput, setDomainInput] = useState("");
  const [savingDomain, setSavingDomain] = useState(false);

  const [historyModal, setHistoryModal] = useState(null);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyItems, setHistoryItems] = useState([]);
  const [historyError, setHistoryError] = useState("");

  const loadDomains = useCallback(async () => {
    try {
      setLoading(true);

      const result =
        await platformInstituteService.getInstitutes({
          page: 1,
          limit: 100,
          sortOrder: "desc",
        });

      const institutes = result.institutes || [];

      const domainResults = await Promise.all(
        institutes.map(async (institute) => {
          const id = getInstituteId(institute);

          try {
            const domainStatus =
              await platformInstituteService.getDomainStatus(id);

            return {
              ...institute,
              domainStatus,
              domainLoadError: "",
            };
          } catch (error) {
            return {
              ...institute,
              domainStatus: null,
              domainLoadError: getApiErrorMessage(error),
            };
          }
        })
      );

      setDomains(domainResults);
    } catch (error) {
      notification.error(getApiErrorMessage(error));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadDomains();
  }, [loadDomains]);

  const summary = useMemo(() => {
    const total = domains.length;
    const freeSubdomains = domains.filter((item) => Boolean(item.slug)).length;
    const customDomains = domains.filter(
      (item) => Boolean(item.domainStatus?.domain ?? item.domain)
    ).length;
    const ownershipVerified = domains.filter(
      (item) => item.domainStatus?.verificationStatus === "verified"
    ).length;
    const ownershipPending = domains.filter(
      (item) => item.domainStatus?.verificationStatus === "pending"
    ).length;
    const routingVerified = domains.filter(
      (item) => item.domainStatus?.routingStatus === "verified"
    ).length;
    const routingPending = domains.filter(
      (item) => item.domainStatus?.routingStatus === "pending"
    ).length;
    const sslActive = domains.filter(
      (item) => item.domainStatus?.sslStatus === "active"
    ).length;

    return {
      total,
      freeSubdomains,
      customDomains,
      ownershipVerified,
      ownershipPending,
      routingVerified,
      routingPending,
      sslActive,
    };
  }, [domains]);

  const filteredDomains = useMemo(() => {
    const q = search.trim().toLowerCase();

    return domains.filter((institute) => {
      const ds = institute.domainStatus;
      const customDomain = (ds?.domain ?? institute.domain ?? "").toLowerCase();
      const freeSubdomain = (ds?.freeSubdomain ?? institute.freeSubdomain ?? "").toLowerCase();
      const verificationStatus = ds?.verificationStatus || "not_started";
      const routingStatus = ds?.routingStatus || "not_configured";

      if (q) {
        const hay = [
          institute.name || "",
          institute.slug || "",
          customDomain,
          freeSubdomain,
        ]
          .join(" ")
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }

      if (filterMode === "has-custom" && !customDomain) return false;
      if (filterMode === "subdomain-only" && customDomain) return false;
      if (filterMode === "ownership-verified" && verificationStatus !== "verified") {
        return false;
      }
      if (filterMode === "ownership-pending" && verificationStatus !== "pending") {
        return false;
      }
      if (filterMode === "routing-verified" && routingStatus !== "verified") {
        return false;
      }
      if (filterMode === "routing-failed" && routingStatus !== "failed") {
        return false;
      }

      return true;
    });
  }, [domains, search, filterMode]);

  const openDomainEditor = (institute) => {
    const currentDomain =
      institute.domainStatus?.domain ?? institute.domain ?? "";
    setDomainModal(institute);
    setDomainInput(currentDomain);
  };

  const closeDomainEditor = () => {
    if (savingDomain) return;
    setDomainModal(null);
    setDomainInput("");
  };

  const handleSaveCustomDomain = async (event) => {
    event.preventDefault();
    if (!domainModal) return;

    const id = getInstituteId(domainModal);
    const trimmed = domainInput.trim().toLowerCase();
    if (!trimmed) {
      notification.warning("Enter a valid custom domain hostname.");
      return;
    }

    try {
      setSavingDomain(true);
      const result = await platformInstituteService.updateDomain(id, trimmed);

      setGeneratedRecords((prev) => {
        const next = { ...prev };
        delete next[id];
        return next;
      });

      notification.success(
        result.message || "Custom domain saved successfully."
      );
      closeDomainEditor();
      await loadDomains();
    } catch (error) {
      notification.error(
        error?.response?.data?.message || getApiErrorMessage(error)
      );
    } finally {
      setSavingDomain(false);
    }
  };

  const handleRemoveCustomDomain = async (institute) => {
    const id = getInstituteId(institute);
    const domain = institute.domainStatus?.domain ?? institute.domain;
    if (!domain) return;

    const confirmed = await notification.confirm({
      title: "Remove custom domain?",
      text:
        `Removing ${domain} will clear its ownership verification, routing check, ` +
        "and SSL status. The institute's free platform subdomain, accounts, and data will remain active.",
      confirmText: "Remove domain",
      icon: "warning",
      confirmButtonColor: "#dc2626",
    });

    if (!confirmed) return;

    try {
      setActionId(id);
      const result = await platformInstituteService.removeDomain(id);

      setGeneratedRecords((prev) => {
        const next = { ...prev };
        delete next[id];
        return next;
      });

      notification.success(
        result.message || "Custom domain removed safely."
      );
      await loadDomains();
    } catch (error) {
      notification.error(
        error?.response?.data?.message || getApiErrorMessage(error)
      );
    } finally {
      setActionId(null);
    }
  };

  const handleRequestVerification = async (institute, isRegenerate = false) => {
    const id = getInstituteId(institute);
    const domain = institute.domainStatus?.domain ?? institute.domain;

    if (!domain) {
      notification.warning(
        "Add a custom domain to this institute before requesting verification."
      );
      return;
    }

    const confirmed = await notification.confirm({
      title: isRegenerate
        ? "Generate fresh verification TXT record?"
        : "Generate domain verification TXT record?",
      text: isRegenerate
        ? `Generating a new TXT record for ${domain} will immediately invalidate the previous verification token.`
        : `EMS will generate a DNS TXT record for ${domain}. Publish it at your domain registrar to verify ownership.`,
      confirmText: isRegenerate ? "Regenerate TXT record" : "Generate TXT record",
      icon: "warning",
    });

    if (!confirmed) return;

    try {
      setActionId(id);

      const result =
        await platformInstituteService.requestDomainVerification(id);

      const record = result?.data?.dnsRecord;

      if (!record?.name || !record?.value) {
        throw new Error(
          "The server did not return the DNS verification record."
        );
      }

      setGeneratedRecords((prev) => ({
        ...prev,
        [id]: record,
      }));

      notification.success(
        "DNS verification record generated. Publish it in your DNS provider before checking."
      );
      await loadDomains();
    } catch (error) {
      notification.error(
        error?.response?.data?.message ||
          error.message ||
          getApiErrorMessage(error)
      );
    } finally {
      setActionId(null);
    }
  };

  const handleVerifyDomain = async (institute) => {
    const id = getInstituteId(institute);
    const domain = institute.domainStatus?.domain ?? institute.domain;

    const confirmed = await notification.confirm({
      title: "Check domain ownership?",
      text:
        `EMS will query public DNS TXT records for _ems-verification.${domain}. ` +
        "Ownership will be marked verified only if a matching active token is found.",
      confirmText: "Check ownership",
      icon: "warning",
    });

    if (!confirmed) return;

    try {
      setActionId(id);

      const result = await platformInstituteService.verifyDomain(id);

      setGeneratedRecords((prev) => {
        const next = { ...prev };
        delete next[id];
        return next;
      });

      notification.success(
        result.message || "Domain ownership verified successfully."
      );

      await loadDomains();
    } catch (error) {
      notification.error(
        error?.response?.data?.message || getApiErrorMessage(error)
      );

      await loadDomains();
    } finally {
      setActionId(null);
    }
  };

  const handleCheckRouting = async (institute) => {
    const id = getInstituteId(institute);
    const domain = institute.domainStatus?.domain ?? institute.domain;

    try {
      setActionId(id);
      const result = await platformInstituteService.checkDomainRouting(id);

      notification.success(
        result.message || `DNS routing verified for ${domain}.`
      );
      await loadDomains();
    } catch (error) {
      notification.error(
        error?.response?.data?.message || getApiErrorMessage(error)
      );
      await loadDomains();
    } finally {
      setActionId(null);
    }
  };

  const handleAttachNetlify = async (institute) => {
    const id = getInstituteId(institute);
    const domain = institute.domainStatus?.domain ?? institute.domain;

    try {
      setActionId(id);
      const result = await platformInstituteService.attachDomainToNetlify(id);

      notification.success(
        result.message || `Attached ${domain} to Netlify.`
      );
      await loadDomains();
    } catch (error) {
      notification.error(
        error?.response?.data?.message || getApiErrorMessage(error)
      );
      await loadDomains();
    } finally {
      setActionId(null);
    }
  };

  const handleProvisionSsl = async (institute) => {
    const id = getInstituteId(institute);

    try {
      setActionId(id);
      const result = await platformInstituteService.provisionDomainSsl(id);

      notification.success(
        result.message || "SSL provisioning status updated from Netlify."
      );
      await loadDomains();
    } catch (error) {
      notification.error(
        error?.response?.data?.message || getApiErrorMessage(error)
      );
      await loadDomains();
    } finally {
      setActionId(null);
    }
  };

  const handleSyncSsl = async (institute) => {
    const id = getInstituteId(institute);

    try {
      setActionId(id);
      const result = await platformInstituteService.syncDomainSsl(id);

      notification.success(
        result.message || "Synchronized SSL status from Netlify."
      );
      await loadDomains();
    } catch (error) {
      notification.error(
        error?.response?.data?.message || getApiErrorMessage(error)
      );
      await loadDomains();
    } finally {
      setActionId(null);
    }
  };

  const openHistory = async (institute) => {
    const id = getInstituteId(institute);
    setHistoryModal(institute);
    setHistoryItems([]);
    setHistoryError("");
    setHistoryLoading(true);

    try {
      const data = await platformInstituteService.getDomainHistory(id, {
        limit: 50,
      });
      setHistoryItems(data?.history || []);
    } catch (error) {
      setHistoryError(getApiErrorMessage(error));
    } finally {
      setHistoryLoading(false);
    }
  };

  const copyValue = async (value, label) => {
    if (!value) return;

    try {
      await navigator.clipboard.writeText(value);
      notification.success(`${label} copied.`);
    } catch {
      notification.error(
        "Unable to copy automatically. Select and copy the value manually."
      );
    }
  };

  return (
    <div className="platform-page platform-domains-page">
      <div className="platform-page-heading">
        <div>
          <span className="platform-eyebrow">
            PLATFORM MANAGEMENT
          </span>

          <h1>Domain Management</h1>

          <p>
            Manage free institute subdomains, custom domains, DNS ownership TXT
            verification, DNS routing checks, and domain audit history.
          </p>
        </div>

        <button
          type="button"
          className="platform-outline-button"
          onClick={loadDomains}
          disabled={loading}
        >
          <FiRefreshCw className={loading ? "platform-domain-spin" : ""} />
          Refresh
        </button>
      </div>

      <div className="platform-domain-info">
        <FiShield />

        <div>
          <strong>Separated domain lifecycle stages</strong>
          <p>
            Every institute automatically receives a free subdomain from its unique
            slug. Optional custom domains require independent stages: (1) Ownership TXT
            verification, (2) DNS routing verification (CNAME / A / AAAA), and (3) SSL
            certificate activation (Phase 4). Ownership verification alone does not
            mark routing or SSL ready.
          </p>
        </div>
      </div>

      <section className="platform-domain-summary platform-domain-summary--8">
        <article>
          <span>Total institutes</span>
          <strong>{summary.total}</strong>
        </article>

        <article>
          <span>Free subdomains</span>
          <strong>{summary.freeSubdomains}</strong>
        </article>

        <article>
          <span>Custom domains</span>
          <strong>{summary.customDomains}</strong>
        </article>

        <article>
          <span>Ownership verified</span>
          <strong>{summary.ownershipVerified}</strong>
        </article>

        <article>
          <span>Ownership pending</span>
          <strong>{summary.ownershipPending}</strong>
        </article>

        <article>
          <span>Routing verified</span>
          <strong>{summary.routingVerified}</strong>
        </article>

        <article>
          <span>Routing pending</span>
          <strong>{summary.routingPending}</strong>
        </article>

        <article>
          <span>SSL active</span>
          <strong>{summary.sslActive}</strong>
        </article>
      </section>

      <div className="platform-domain-toolbar">
        <div className="platform-domain-search">
          <FiSearch />
          <input
            type="search"
            placeholder="Search by institute name, slug, subdomain, or custom domain..."
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
        </div>

        <select
          value={filterMode}
          onChange={(event) => setFilterMode(event.target.value)}
          aria-label="Filter domains"
        >
          <option value="all">All institutes</option>
          <option value="has-custom">Has custom domain</option>
          <option value="subdomain-only">Free subdomain only</option>
          <option value="ownership-verified">Ownership verified</option>
          <option value="ownership-pending">Ownership pending</option>
          <option value="routing-verified">Routing verified</option>
          <option value="routing-failed">Routing failed</option>
        </select>
      </div>

      {loading ? (
        <div className="platform-domain-state">
          <FiRefreshCw className="platform-domain-spin" />
          <span>Loading institute domains...</span>
        </div>
      ) : filteredDomains.length === 0 ? (
        <div className="platform-domain-state">
          <FiGlobe />
          <strong>
            {domains.length === 0
              ? "No institutes registered"
              : "No matching institutes"}
          </strong>
          <span>
            {domains.length === 0
              ? "Register an institute in Institute Management first."
              : "Adjust your search or status filter."}
          </span>
        </div>
      ) : (
        <div className="platform-domain-list">
          {filteredDomains.map((institute) => {
            const id = getInstituteId(institute);
            const ds = institute.domainStatus;
            const customDomain = ds?.domain ?? institute.domain ?? "";
            const freeSubdomainUrl =
              ds?.freeSubdomainUrl ?? institute.freeSubdomainUrl ?? "";
            const freeSubdomain =
              ds?.freeSubdomain ?? institute.freeSubdomain ?? "";

            const verificationStatus =
              ds?.verificationStatus || "not_started";
            const routingStatus = ds?.routingStatus || "not_configured";
            const sslStatus = ds?.sslStatus || "not_configured";
            const netlifyAttachStatus = ds?.netlifyAttachStatus || "not_attached";
            const isDomainOperational = Boolean(ds?.domainOperational);
            const isExpired = Boolean(ds?.verificationExpired);

            const isBusy = actionId === id;
            const hasDomain = Boolean(customDomain);
            const dnsRecord = generatedRecords[id] || null;
            const expectedRouting = ds?.expectedRouting;
            const recordName =
              ds?.recordName ||
              (customDomain ? `_ems-verification.${customDomain}` : "");
            const netlifySiteLabel = ds?.netlifySiteDefaultDomain
              ? `${ds.netlifySiteDefaultDomain} (${ds.netlifySiteId})`
              : ds?.netlifySiteId || "Not assigned";

            return (
              <article className="platform-domain-card" key={id}>
                <div className="platform-domain-card-header">
                  <div className="platform-domain-institute">
                    <div className="platform-domain-icon">
                      <FiGlobe />
                    </div>

                    <div>
                      <h2>{institute.name}</h2>
                      <span>Slug: {institute.slug}</span>
                    </div>
                  </div>

                  <div className="platform-domain-badges">
                    <span
                      className={`platform-domain-status ${badgeTone(
                        verificationStatus
                      )}`}
                      title="DNS TXT ownership status"
                    >
                      {verificationStatus === "verified" ? (
                        <FiCheckCircle />
                      ) : verificationStatus === "pending" ? (
                        <FiClock />
                      ) : (
                        <FiAlertCircle />
                      )}
                      Ownership: {ownershipLabel(verificationStatus)}
                    </span>

                    <span
                      className={`platform-domain-status ${badgeTone(
                        netlifyAttachStatus
                      )}`}
                      title="Netlify custom-domain site attachment status"
                    >
                      <FiGlobe />
                      Netlify: {attachLabel(netlifyAttachStatus)}
                    </span>

                    <span
                      className={`platform-domain-status ${badgeTone(
                        routingStatus
                      )}`}
                      title="DNS CNAME/A/AAAA routing status"
                    >
                      <FiLink />
                      Routing: {routingLabel(routingStatus)}
                    </span>

                    <span
                      className={`platform-domain-status ${badgeTone(
                        sslStatus
                      )}`}
                      title="Netlify TLS/SSL certificate status"
                    >
                      <FiLock />
                      SSL: {sslLabel(sslStatus)}
                    </span>

                    {hasDomain && (
                      <span
                        className={`platform-domain-status ${
                          isDomainOperational ? "verified" : "pending"
                        }`}
                        title="Combined custom-domain readiness (ownership + routing + active SSL)"
                      >
                        {isDomainOperational ? <FiCheckCircle /> : <FiClock />}
                        {isDomainOperational ? "Ready" : "Incomplete"}
                      </span>
                    )}
                  </div>
                </div>

                <div className="platform-domain-details platform-domain-details--grid3">
                  <div>
                    <span>Free platform subdomain</span>
                    <div className="platform-domain-copy-row">
                      <strong>
                        {freeSubdomainUrl ||
                          (freeSubdomain
                            ? `https://${freeSubdomain}`
                            : `${institute.slug} (PLATFORM_BASE_DOMAIN not set)`)}
                      </strong>
                      {freeSubdomainUrl && (
                        <button
                          type="button"
                          className="platform-domain-icon-btn"
                          onClick={() =>
                            copyValue(freeSubdomainUrl, "Free subdomain URL")
                          }
                          title="Copy free subdomain URL"
                        >
                          <FiCopy />
                        </button>
                      )}
                    </div>
                  </div>

                  <div>
                    <span>Purchased custom domain</span>
                    <div className="platform-domain-copy-row">
                      <strong>
                        {hasDomain
                          ? `https://${customDomain}`
                          : "No custom domain configured"}
                      </strong>
                      {hasDomain && (
                        <button
                          type="button"
                          className="platform-domain-icon-btn"
                          onClick={() =>
                            copyValue(`https://${customDomain}`, "Custom domain URL")
                          }
                          title="Copy custom domain URL"
                        >
                          <FiCopy />
                        </button>
                      )}
                    </div>
                  </div>

                  <div>
                    <span>Institute / Provisioning</span>
                    <strong>
                      {institute.status || "—"} /{" "}
                      {institute.provisioningStatus || "—"}
                    </strong>
                  </div>

                  <div>
                    <span>Ownership requested / expires</span>
                    <strong>
                      {ds?.verificationRequestedAt
                        ? `${formatDate(ds.verificationRequestedAt)}${
                            ds.verificationExpiresAt
                              ? ` (expires ${formatDate(ds.verificationExpiresAt)})`
                              : ""
                          }`
                        : "—"}
                    </strong>
                  </div>

                  <div>
                    <span>Ownership verified at</span>
                    <strong>{formatDate(ds?.verifiedAt)}</strong>
                  </div>

                  <div>
                    <span>Last routing check</span>
                    <strong>
                      {ds?.routingCheckedAt
                        ? `${formatDate(ds.routingCheckedAt)}${
                            ds.routingTarget ? ` — ${ds.routingTarget}` : ""
                          }`
                        : "Never checked"}
                    </strong>
                  </div>

                  <div>
                    <span>Assigned Netlify site</span>
                    <strong>{hasDomain ? netlifySiteLabel : "Wildcard Site A"}</strong>
                  </div>

                  <div>
                    <span>Provider SSL / expiry</span>
                    <strong>
                      {hasDomain
                        ? `${ds?.netlifySslStatus || sslLabel(sslStatus)}${
                            ds?.netlifySslExpiresAt
                              ? ` (exp. ${formatDate(ds.netlifySslExpiresAt)})`
                              : ""
                          }`
                        : "Managed by wildcard SSL"}
                    </strong>
                  </div>

                  <div>
                    <span>Last Netlify sync</span>
                    <strong>{formatDate(ds?.netlifyLastSyncedAt)}</strong>
                  </div>
                </div>

                {institute.domainLoadError && (
                  <div className="platform-domain-error">
                    {institute.domainLoadError}
                  </div>
                )}

                <div className="platform-domain-toolbar-actions">
                  <button
                    type="button"
                    className="platform-domain-secondary"
                    disabled={isBusy || Boolean(actionId)}
                    onClick={() => openDomainEditor(institute)}
                  >
                    {hasDomain ? <FiEdit2 /> : <FiPlus />}
                    {hasDomain ? "Edit custom domain" : "Add custom domain"}
                  </button>

                  {hasDomain && (
                    <button
                      type="button"
                      className="platform-domain-danger"
                      disabled={isBusy || Boolean(actionId)}
                      onClick={() => handleRemoveCustomDomain(institute)}
                    >
                      <FiTrash2 />
                      Remove custom domain
                    </button>
                  )}

                  <button
                    type="button"
                    className="platform-domain-secondary"
                    disabled={isBusy}
                    onClick={() => openHistory(institute)}
                  >
                    <FiList />
                    View verification history
                  </button>
                </div>

                {!hasDomain ? (
                  <div className="platform-domain-info-subtle">
                    <FiCheckCircle />
                    <span>
                      This institute uses its free platform subdomain. Add a
                      custom domain above only if the institute has purchased its
                      own domain.
                    </span>
                  </div>
                ) : (
                  <div className="platform-domain-actions">
                    {/* Stage 1: DNS TXT Ownership Verification */}
                    <div className="platform-domain-stage">
                      <h3>1. Ownership Verification (DNS TXT)</h3>

                      {verificationStatus === "verified" ? (
                        <div className="platform-domain-success">
                          <FiCheckCircle />
                          <span>
                            Domain ownership verified on{" "}
                            {formatDate(ds?.verifiedAt)}.
                          </span>
                        </div>
                      ) : verificationStatus !== "pending" ? (
                        <>
                          <p className="platform-domain-help">
                            Generate a cryptographic TXT token and add it at the
                            domain registrar to prove ownership before routing
                            traffic.
                          </p>
                          <button
                            type="button"
                            className="platform-domain-primary"
                            disabled={isBusy || Boolean(actionId)}
                            onClick={() =>
                              handleRequestVerification(institute, false)
                            }
                          >
                            <FiShield />
                            {isBusy
                              ? "Please wait..."
                              : "Generate verification record"}
                          </button>
                        </>
                      ) : (
                        <>
                          {isExpired && (
                            <div className="platform-domain-error">
                              <FiAlertCircle />
                              <span>
                                This verification token has expired. Generate a
                                fresh TXT record to continue.
                              </span>
                            </div>
                          )}

                          <div className="platform-domain-dns-record">
                            <div>
                              <span>DNS record type</span>
                              <strong>TXT</strong>
                            </div>

                            <div>
                              <span>DNS record host / name</span>
                              <strong>{dnsRecord?.name || recordName}</strong>
                              <button
                                type="button"
                                onClick={() =>
                                  copyValue(
                                    dnsRecord?.name || recordName,
                                    "Record name"
                                  )
                                }
                                title="Copy record name"
                              >
                                <FiCopy />
                              </button>
                            </div>

                            {dnsRecord?.value && (
                              <div>
                                <span>DNS record value</span>
                                <strong className="platform-domain-token">
                                  {dnsRecord.value}
                                </strong>
                                <button
                                  type="button"
                                  onClick={() =>
                                    copyValue(dnsRecord.value, "Record value")
                                  }
                                  title="Copy record value"
                                >
                                  <FiCopy />
                                </button>
                              </div>
                            )}
                          </div>

                          {!dnsRecord && (
                            <div className="platform-domain-warning">
                              <FiClock />
                              <span>
                                Plaintext TXT values are only shown once when
                                generated. If you already published the TXT record
                                at your DNS provider, click Check ownership
                                verification below. If you lost the value,
                                regenerate a fresh TXT record.
                              </span>
                            </div>
                          )}

                          <p className="platform-domain-help">
                            DNS provider tip: Many registrars automatically append{" "}
                            <code>.{customDomain.split(".").slice(-2).join(".")}</code>{" "}
                            to TXT host names—avoid entering the domain suffix twice
                            (for example, enter <code>_ems-verification</code> or{" "}
                            <code>_ems-verification.www</code> if your provider
                            auto-appends the root domain). Changes can take several
                            minutes to propagate.
                          </p>

                          <div className="platform-domain-btn-row">
                            {!isExpired && (
                              <button
                                type="button"
                                className="platform-domain-primary"
                                disabled={isBusy || Boolean(actionId)}
                                onClick={() => handleVerifyDomain(institute)}
                              >
                                <FiActivity />
                                {isBusy
                                  ? "Checking DNS..."
                                  : "Check ownership verification"}
                              </button>
                            )}

                            <button
                              type="button"
                              className="platform-domain-secondary"
                              disabled={isBusy || Boolean(actionId)}
                              onClick={() =>
                                handleRequestVerification(institute, true)
                              }
                            >
                              <FiRefreshCw />
                              Regenerate TXT record
                            </button>
                          </div>
                        </>
                      )}
                    </div>

                    {/* Stage 2: DNS Routing Diagnostics */}
                    <div className="platform-domain-stage">
                      <h3>2. DNS Routing Verification (CNAME / A / AAAA)</h3>

                      {expectedRouting?.configured ? (
                        <div className="platform-domain-dns-record">
                          {expectedRouting.cnameTargets?.length > 0 && (
                            <div>
                              <span>Expected CNAME target (for www / subdomains)</span>
                              <strong>
                                {expectedRouting.cnameTargets.join(", ")}
                              </strong>
                              <button
                                type="button"
                                onClick={() =>
                                  copyValue(
                                    expectedRouting.cnameTargets[0],
                                    "CNAME routing target"
                                  )
                                }
                                title="Copy CNAME target"
                              >
                                <FiCopy />
                              </button>
                            </div>
                          )}

                          {expectedRouting.ipAddresses?.length > 0 && (
                            <div>
                              <span>Expected A / AAAA IP (for apex / root domains)</span>
                              <strong>
                                {expectedRouting.ipAddresses.join(", ")}
                              </strong>
                              <button
                                type="button"
                                onClick={() =>
                                  copyValue(
                                    expectedRouting.ipAddresses[0],
                                    "Routing IP address"
                                  )
                                }
                                title="Copy routing IP"
                              >
                                <FiCopy />
                              </button>
                            </div>
                          )}
                        </div>
                      ) : (
                        <div className="platform-domain-warning">
                          <FiAlertCircle />
                          <span>
                            Routing destination is not yet configured on the
                            platform backend (
                            <code>DOMAIN_ROUTING_EXPECTED_CNAME</code> /{" "}
                            <code>DOMAIN_ROUTING_EXPECTED_IPS</code>). Routing
                            cannot be marked connected until production Phase 4
                            targets are configured.
                          </span>
                        </div>
                      )}

                      {ds?.routingDetails && (
                        <div
                          className={
                            routingStatus === "verified"
                              ? "platform-domain-success"
                              : routingStatus === "failed"
                                ? "platform-domain-error"
                                : "platform-domain-warning"
                          }
                        >
                          {routingStatus === "verified" ? (
                            <FiCheckCircle />
                          ) : (
                            <FiAlertCircle />
                          )}
                          <span>
                            {ds.routingDetails}
                            {ds.routingErrorCode
                              ? ` (${ds.routingErrorCode})`
                              : ""}
                          </span>
                        </div>
                      )}

                      <p className="platform-domain-help">
                        Configure DNS records at the institute&apos;s domain
                        registrar. Apex/root domains (without <code>www.</code>)
                        typically cannot use standard CNAME records unless the
                        DNS provider supports ALIAS/ANAME flattening or A/AAAA
                        records.
                      </p>

                      <button
                        type="button"
                        className="platform-domain-secondary"
                        disabled={isBusy || Boolean(actionId)}
                        onClick={() => handleCheckRouting(institute)}
                      >
                        <FiLink />
                        {isBusy ? "Checking routing..." : "Check DNS routing"}
                      </button>
                    </div>

                    {/* Stage 3: Netlify Custom Domain Attachment & SSL */}
                    <div className="platform-domain-stage">
                      <h3>3. Netlify Hosting &amp; SSL Certificate</h3>

                      <p className="platform-domain-help">
                        After TXT ownership verification succeeds, attach{" "}
                        <code>{customDomain}</code> to a custom-domain Netlify
                        site, point DNS CNAME/A records to that site, then
                        provision and sync the Netlify TLS certificate.
                      </p>

                      {ds?.netlifyLastErrorDetails && (
                        <div className="platform-domain-error">
                          <FiAlertCircle />
                          <span>
                            {ds.netlifyLastErrorDetails}
                            {ds.netlifyLastErrorCode
                              ? ` (${ds.netlifyLastErrorCode})`
                              : ""}
                          </span>
                        </div>
                      )}

                      {sslStatus === "active" && !ds?.netlifyLastErrorDetails && (
                        <div className="platform-domain-success">
                          <FiCheckCircle />
                          <span>
                            Active Netlify SSL certificate covers{" "}
                            <code>{customDomain}</code>
                            {ds?.netlifySslExpiresAt
                              ? ` until ${formatDate(ds.netlifySslExpiresAt)}.`
                              : "."}
                          </span>
                        </div>
                      )}

                      <div className="platform-domain-btn-row">
                        <button
                          type="button"
                          className="platform-domain-primary"
                          disabled={
                            isBusy ||
                            Boolean(actionId) ||
                            verificationStatus !== "verified"
                          }
                          onClick={() => handleAttachNetlify(institute)}
                        >
                          <FiGlobe />
                          {netlifyAttachStatus === "attached"
                            ? "Re-sync Netlify attachment"
                            : netlifyAttachStatus === "failed"
                              ? "Retry Netlify attachment"
                              : "Attach hostname to Netlify"}
                        </button>

                        <button
                          type="button"
                          className="platform-domain-secondary"
                          disabled={
                            isBusy ||
                            Boolean(actionId) ||
                            netlifyAttachStatus !== "attached"
                          }
                          onClick={() => handleProvisionSsl(institute)}
                        >
                          <FiLock />
                          {sslStatus === "failed"
                            ? "Retry SSL provisioning"
                            : "Provision SSL"}
                        </button>

                        <button
                          type="button"
                          className="platform-domain-secondary"
                          disabled={
                            isBusy ||
                            Boolean(actionId) ||
                            netlifyAttachStatus !== "attached"
                          }
                          onClick={() => handleSyncSsl(institute)}
                        >
                          <FiRefreshCw />
                          Sync SSL status
                        </button>
                      </div>
                    </div>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}

      {/* Add / Edit Custom Domain Modal */}
      {domainModal && (
        <div
          className="platform-institute-modal-backdrop"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) closeDomainEditor();
          }}
        >
          <section
            className="platform-institute-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="domain-editor-title"
          >
            <div className="platform-institute-modal-header">
              <div>
                <span className="platform-eyebrow">DOMAIN MANAGEMENT</span>
                <h2 id="domain-editor-title">
                  {domainModal.domainStatus?.domain || domainModal.domain
                    ? "Edit Custom Domain"
                    : "Add Custom Domain"}
                </h2>
              </div>

              <button
                type="button"
                onClick={closeDomainEditor}
                disabled={savingDomain}
                aria-label="Close"
              >
                <FiX />
              </button>
            </div>

            <form
              className="platform-institute-form"
              onSubmit={handleSaveCustomDomain}
            >
              <div className="platform-domain-modal-note">
                <strong>{domainModal.name}</strong>
                <span>
                  Free subdomain ({domainModal.slug}) stays active regardless of
                  custom domain changes.
                </span>
              </div>

              <label>
                Custom domain hostname *
                <input
                  name="domain"
                  value={domainInput}
                  onChange={(event) => setDomainInput(event.target.value)}
                  placeholder="www.abcschool.com"
                  maxLength={253}
                  required
                />
                <small>
                  Enter a hostname only (for example <code>www.abcschool.com</code>),
                  without <code>https://</code>, port, or path. Reserved
                  platform domains and platform subdomains are not allowed.
                </small>
              </label>

              {(domainModal.domainStatus?.domain || domainModal.domain) && (
                <div className="platform-domain-warning">
                  <FiAlertCircle />
                  <span>
                    Changing the custom domain will reset ownership verification,
                    invalidate active TXT tokens, and reset routing and SSL
                    statuses.
                  </span>
                </div>
              )}

              <div className="platform-institute-modal-actions">
                <button
                  type="button"
                  className="platform-institute-cancel"
                  onClick={closeDomainEditor}
                  disabled={savingDomain}
                >
                  Cancel
                </button>

                <button
                  type="submit"
                  className="platform-institute-primary-button"
                  disabled={savingDomain}
                >
                  <FiGlobe />
                  {savingDomain ? "Saving..." : "Save custom domain"}
                </button>
              </div>
            </form>
          </section>
        </div>
      )}

      {/* Verification & Audit History Modal */}
      {historyModal && (
        <div
          className="platform-institute-modal-backdrop"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget && !historyLoading) {
              setHistoryModal(null);
            }
          }}
        >
          <section
            className="platform-institute-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="domain-history-title"
          >
            <div className="platform-institute-modal-header">
              <div>
                <span className="platform-eyebrow">DOMAIN AUDIT LOG</span>
                <h2 id="domain-history-title">
                  {historyModal.name} — Domain History
                </h2>
              </div>

              <button
                type="button"
                onClick={() => setHistoryModal(null)}
                aria-label="Close"
              >
                <FiX />
              </button>
            </div>

            <div className="platform-domain-history-body">
              {historyLoading ? (
                <div className="platform-domain-state">
                  <FiRefreshCw className="platform-domain-spin" />
                  <span>Loading verification history...</span>
                </div>
              ) : historyError ? (
                <div className="platform-domain-error">{historyError}</div>
              ) : historyItems.length === 0 ? (
                <div className="platform-domain-state">
                  <FiList />
                  <strong>No domain history recorded yet</strong>
                  <span>
                    Domain additions, edits, removals, TXT checks, and routing
                    checks appear here.
                  </span>
                </div>
              ) : (
                <div className="platform-domain-history-list">
                  {historyItems.map((entry) => (
                    <div className="platform-domain-history-item" key={entry._id}>
                      <div className="platform-domain-history-top">
                        <strong>{auditActionLabel(entry.action)}</strong>
                        <span>{formatDate(entry.createdAt)}</span>
                      </div>

                      <div className="platform-domain-history-meta">
                        <span>
                          Domain: {entry.domain || entry.previousDomain || "—"}
                        </span>
                        {(entry.previousStatus || entry.newStatus) && (
                          <span>
                            Status: {entry.previousStatus || "—"} →{" "}
                            {entry.newStatus || "—"}
                          </span>
                        )}
                        {entry.errorCode && (
                          <span className="platform-domain-history-code">
                            Code: {entry.errorCode}
                          </span>
                        )}
                        {entry.actorEmail && (
                          <span>Actor: {entry.actorEmail}</span>
                        )}
                      </div>

                      {entry.details && <p>{entry.details}</p>}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </section>
        </div>
      )}
    </div>
  );
};

export default PlatformDomains;
