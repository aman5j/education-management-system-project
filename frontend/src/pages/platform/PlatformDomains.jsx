
import { useCallback, useEffect, useState } from "react";

import {
  FiActivity,
  FiCheckCircle,
  FiCopy,
  FiGlobe,
  FiRefreshCw,
  FiShield,
  FiAlertCircle,
  FiClock,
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

const statusLabel = (status) => {
  const labels = {
    not_started: "Not verified",
    pending: "Verification pending",
    verified: "Verified",
  };

  return labels[status] || "Unknown";
};

const PlatformDomains = () => {
  const [domains, setDomains] = useState([]);
  const [loading, setLoading] = useState(true);
  const [actionId, setActionId] = useState(null);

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

  const handleRequestVerification = async (institute) => {
    const id = getInstituteId(institute);

    if (!institute.domain) {
      notification.warning(
        "Add a domain to this institute before requesting verification."
      );
      return;
    }

    const confirmed = await notification.confirm({
      title: "Request domain verification?",
      text:
        `EMS will generate a DNS TXT record for ${institute.domain}. ` +
        "You will need access to the domain's DNS settings to publish it.",
      confirmText: "Generate TXT record",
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

      setDomains((previous) =>
        previous.map((item) =>
          getInstituteId(item) === id
            ? {
                ...item,
                domainStatus: {
                  ...item.domainStatus,
                  domain: result.data.domain,
                  verificationStatus: "pending",
                  verificationRequestedAt: new Date().toISOString(),
                  recordName: record.name,
                  dnsRecord: record,
                },
              }
            : item
        )
      );

      notification.success(
        "DNS verification record generated. Copy it and add it to your DNS settings."
      );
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

    const confirmed = await notification.confirm({
      title: "Check domain ownership?",
      text:
        "EMS will look for the verification TXT record in public DNS. " +
        "The domain will only become verified if the record matches.",
      confirmText: "Check DNS record",
      icon: "warning",
    });

    if (!confirmed) return;

    try {
      setActionId(id);

      const result =
        await platformInstituteService.verifyDomain(id);

      notification.success(
        result.message || "Domain verification completed."
      );

      await loadDomains();
    } catch (error) {
      notification.error(
        error?.response?.data?.message ||
          getApiErrorMessage(error)
      );

      // Refresh status so the UI reflects the server's actual state.
      await loadDomains();
    } finally {
      setActionId(null);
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

  const getStatusClass = (status) => {
    if (status === "verified") return "verified";
    if (status === "pending") return "pending";
    return "not-verified";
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
            Manage institute domains and verify domain ownership.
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
          <strong>Domain ownership verification</strong>
          <p>
            A registered domain is not automatically verified.
            The institute must publish the DNS TXT record generated
            by EMS before verification can succeed.
          </p>
        </div>
      </div>

      <section className="platform-domain-summary">
        <article>
          <span>Total institutes</span>
          <strong>{domains.length}</strong>
        </article>

        <article>
          <span>Verified domains</span>
          <strong>
            {
              domains.filter(
                (item) =>
                  item.domainStatus?.verificationStatus === "verified"
              ).length
            }
          </strong>
        </article>

        <article>
          <span>Pending verification</span>
          <strong>
            {
              domains.filter(
                (item) =>
                  item.domainStatus?.verificationStatus === "pending"
              ).length
            }
          </strong>
        </article>

        <article>
          <span>Not verified</span>
          <strong>
            {
              domains.filter(
                (item) =>
                  !item.domainStatus ||
                  item.domainStatus.verificationStatus === "not_started"
              ).length
            }
          </strong>
        </article>
      </section>

      {loading ? (
        <div className="platform-domain-state">
          <FiRefreshCw className="platform-domain-spin" />
          <span>Loading institute domains...</span>
        </div>
      ) : domains.length === 0 ? (
        <div className="platform-domain-state">
          <FiGlobe />
          <strong>No institutes registered</strong>
          <span>Register an institute before managing its domain.</span>
        </div>
      ) : (
        <div className="platform-domain-list">
          {domains.map((institute) => {
            const id = getInstituteId(institute);
            const status =
              institute.domainStatus?.verificationStatus ||
              "not_started";

            const isBusy = actionId === id;
            const hasDomain = Boolean(institute.domain);

            const dnsRecord =
              institute.domainStatus?.dnsRecord || null;

            return (
              <article className="platform-domain-card" key={id}>
                <div className="platform-domain-card-header">
                  <div className="platform-domain-institute">
                    <div className="platform-domain-icon">
                      <FiGlobe />
                    </div>

                    <div>
                      <h2>{institute.name}</h2>
                      <span>{institute.slug}</span>
                    </div>
                  </div>

                  <span
                    className={`platform-domain-status ${getStatusClass(status)}`}
                  >
                    {status === "verified" ? (
                      <FiCheckCircle />
                    ) : status === "pending" ? (
                      <FiClock />
                    ) : (
                      <FiAlertCircle />
                    )}

                    {statusLabel(status)}
                  </span>
                </div>

                <div className="platform-domain-details">
                  <div>
                    <span>Registered domain</span>
                    <strong>
                      {institute.domain || "No domain registered"}
                    </strong>
                  </div>

                  <div>
                    <span>Institute status</span>
                    <strong>{institute.status || "—"}</strong>
                  </div>

                  <div>
                    <span>Verification requested</span>
                    <strong>
                      {formatDate(
                        institute.domainStatus?.verificationRequestedAt
                      )}
                    </strong>
                  </div>

                  <div>
                    <span>Verified at</span>
                    <strong>
                      {formatDate(
                        institute.domainStatus?.verifiedAt
                      )}
                    </strong>
                  </div>
                </div>

                {institute.domainLoadError && (
                  <div className="platform-domain-error">
                    {institute.domainLoadError}
                  </div>
                )}

                {!hasDomain ? (
                  <div className="platform-domain-warning">
                    No domain is registered. Open Institute Management
                    and add a hostname first.
                  </div>
                ) : status === "verified" ? (
                  <div className="platform-domain-success">
                    <FiCheckCircle />
                    Domain ownership has been verified.
                  </div>
                ) : (
                  <div className="platform-domain-actions">
                    {status !== "pending" ? (
                      <button
                        type="button"
                        className="platform-domain-primary"
                        disabled={isBusy || Boolean(actionId)}
                        onClick={() =>
                          handleRequestVerification(institute)
                        }
                      >
                        <FiShield />
                        {isBusy
                          ? "Please wait..."
                          : "Generate verification record"}
                      </button>
                    ) : (
                      <>
                        {dnsRecord && (
                          <div className="platform-domain-dns-record">
                            <div>
                              <span>DNS record type</span>
                              <strong>TXT</strong>
                            </div>

                            <div>
                              <span>DNS record name / host</span>
                              <strong>{dnsRecord.name}</strong>
                              <button
                                type="button"
                                onClick={() =>
                                  copyValue(dnsRecord.name, "Record name")
                                }
                                title="Copy record name"
                              >
                                <FiCopy />
                              </button>
                            </div>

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
                          </div>
                        )}

                        {!dnsRecord && (
                        <div className="platform-domain-warning">
                            The TXT value is not shown again after a page refresh.
                            Generate a fresh verification record before checking DNS.
                            The previous token will no longer be valid.
                        </div>
                        )}

                        {!dnsRecord && (
                        <button
                            type="button"
                            className="platform-domain-primary"
                            disabled={isBusy || Boolean(actionId)}
                            onClick={() => handleRequestVerification(institute)}
                        >
                            <FiRefreshCw />
                            Generate fresh TXT record
                        </button>
                        )}

                        <p className="platform-domain-help">
                          Add this TXT record in your domain DNS provider.
                          After it becomes publicly available, click
                          Check DNS verification.
                        </p>

                        {dnsRecord && (
                        <button
                            type="button"
                            className="platform-domain-primary"
                            disabled={isBusy || Boolean(actionId)}
                            onClick={() => handleVerifyDomain(institute)}
                        >
                            <FiActivity />
                            {isBusy ? "Checking DNS..." : "Check DNS verification"}
                        </button>
                        )}

                      </>
                    )}
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
};

export default PlatformDomains;
