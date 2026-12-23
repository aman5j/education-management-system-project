
import { useEffect, useRef, useState } from "react";
import {
  FiShield,
  FiSearch,
  FiFileText,
  FiInfo,
  FiCheckCircle,
  FiAlertCircle,
  FiRotateCcw,
} from "react-icons/fi";

import websiteEditorService from "../../services/websiteEditorService";
import instituteSettingsService from "../../services/instituteSettingsService";
import contactUsService from "../../services/contactUsService";
import {
  lookupCertificatesByRollNumber,
  lookupPublicDocumentByNumber,
} from "../../services/documentVerificationService";

import { getAssetUrl } from "../../utils/assetUrl";

import WebsiteHeaderSection from "../admin/website-editor/components/WebsiteHeaderSection";
import WebsiteFooterSection from "../admin/website-editor/components/WebsiteFooterSection";
import VerificationResultPanel from "./components/VerificationResultPanel";

import "./PublicDocumentVerificationPage.css";

const DOCUMENT_TYPES = [
  { value: "certificate", label: "Certificate" },
  { value: "studentIdCard", label: "Student ID Card" },
  { value: "paymentReceipt", label: "Payment Receipt" },
  { value: "admissionForm", label: "Admission Form" },
  { value: "hallTicket", label: "Hall Ticket" },
];

const CERTIFICATE_LOOKUP_MODES = [
  {
    value: "rollNumber",
    label: "Roll Number",
    inputLabel: "Student Roll Number",
    placeholder: "Enter student roll number",
    helper:
      "Displays all officially issued and verified certificates matching this roll number.",
  },
  {
    value: "documentNumber",
    label: "Document Number",
    inputLabel: "Certificate Document Number",
    placeholder: "Enter certificate document number",
    helper:
      "Enter the certificate number printed on your official certificate.",
  },
  {
    value: "issuanceNumber",
    label: "Issuance Number",
    inputLabel: "Certificate Issuance Number",
    placeholder: "Enter certificate issuance number",
    helper:
      "Enter the unique issuance number printed on your official certificate.",
  },
];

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
  socialLinks: [],
};

const getActiveCertificateMode = (mode) =>
  CERTIFICATE_LOOKUP_MODES.find((item) => item.value === mode) ||
  CERTIFICATE_LOOKUP_MODES[0];

export default function PublicDocumentVerificationPage() {
  const [loading, setLoading] = useState(true);

  const [headerSettings, setHeaderSettings] = useState(DEFAULT_HEADER);
  const [menuSettings, setMenuSettings] = useState({ items: [] });
  const [institute, setInstitute] = useState({});
  const [logoUrl, setLogoUrl] = useState("");
  const [footerSettings, setFooterSettings] = useState({});

  const [documentType, setDocumentType] = useState("certificate");
  const [certificateLookupMode, setCertificateLookupMode] =
    useState("rollNumber");
  const [queryValue, setQueryValue] = useState("");
  const [validationError, setValidationError] = useState("");
  const [isVerifying, setIsVerifying] = useState(false);
  const [verificationResult, setVerificationResult] = useState(null);

  const abortControllerRef = useRef(null);
  const requestIdRef = useRef(0);
  const lastQueryRef = useRef(null);
  const inputRef = useRef(null);
  const resultContainerRef = useRef(null);

  useEffect(() => {
    let active = true;

    const loadWebsiteData = async () => {
      const results = await Promise.allSettled([
        websiteEditorService.getPublicHeaderSettings(),
        websiteEditorService.getPublicMenuSettings(),
        instituteSettingsService.getPublicBranding(),
        contactUsService.getPublicContactData(),
        websiteEditorService.getPublicFooterSettings(),
      ]);

      if (!active) return;

      const getValue = (index, fallback = {}) =>
        results[index].status === "fulfilled"
          ? results[index].value || fallback
          : fallback;

      const headerData = getValue(0, DEFAULT_HEADER);
      const menuData = getValue(1, { items: [] });
      const brandingData = getValue(2, {});
      const contactData = getValue(3, {});
      const footerData = getValue(4, {});

      const instituteData = {
        ...(contactData?.contact || {}),
        ...(footerData?.institute || {}),
        logoUrl:
          brandingData?.logoUrl ||
          footerData?.institute?.logoUrl ||
          "",
      };

      setHeaderSettings({
        ...DEFAULT_HEADER,
        ...(headerData || {}),
      });

      setMenuSettings(menuData || { items: [] });
      setInstitute(instituteData);
      setLogoUrl(
        instituteData.logoUrl
          ? getAssetUrl(instituteData.logoUrl)
          : ""
      );
      setFooterSettings(footerData?.settings || {});

      if (brandingData?.instituteName || instituteData.name) {
        document.title =
          brandingData?.instituteName ||
          instituteData.name ||
          "Document Verification";
      }

      setLoading(false);
    };

    loadWebsiteData();

    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    return () => {
      abortControllerRef.current?.abort();
    };
  }, []);

  const cancelInFlightRequest = () => {
    requestIdRef.current += 1;
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }
    setIsVerifying(false);
  };

  const resetFeedback = () => {
    cancelInFlightRequest();
    setValidationError("");
    setVerificationResult(null);
  };

  const executeLookup = async ({ type, mode, value }) => {
    const requestId = requestIdRef.current + 1;
    requestIdRef.current = requestId;

    abortControllerRef.current?.abort();
    const controller = new AbortController();
    abortControllerRef.current = controller;

    lastQueryRef.current = { type, mode, value };
    setValidationError("");
    setVerificationResult(null);
    setIsVerifying(true);

    try {
      const response =
        type === "certificate" && mode === "rollNumber"
          ? await lookupCertificatesByRollNumber(value, {
              signal: controller.signal,
            })
          : await lookupPublicDocumentByNumber(
              {
                documentType: type,
                documentNumber: value,
              },
              { signal: controller.signal }
            );

      if (
        controller.signal.aborted ||
        requestIdRef.current !== requestId
      ) {
        return;
      }

      setVerificationResult(response);
      setIsVerifying(false);

      if (resultContainerRef.current) {
        resultContainerRef.current.scrollIntoView({
          behavior: "smooth",
          block: "nearest",
        });
      }
    } catch (error) {
      if (
        error?.name === "AbortError" ||
        controller.signal.aborted ||
        requestIdRef.current !== requestId
      ) {
        return;
      }

      setVerificationResult({
        state: "NETWORK_ERROR",
        valid: false,
        document: null,
        message:
          "Verification could not be completed due to a connection issue. Please try again.",
      });
      setIsVerifying(false);
    } finally {
      if (abortControllerRef.current === controller) {
        abortControllerRef.current = null;
      }
    }
  };

  const handleSubmit = (event) => {
    event.preventDefault();

    if (isVerifying) return;

    const normalizedValue = queryValue.trim();

    if (!documentType) {
      setValidationError("Please select a document type.");
      return;
    }

    if (!normalizedValue) {
      if (
        documentType === "certificate" &&
        certificateLookupMode === "rollNumber"
      ) {
        setValidationError("Please enter a student roll number.");
      } else if (
        documentType === "certificate" &&
        certificateLookupMode === "documentNumber"
      ) {
        setValidationError("Please enter the certificate document number.");
      } else if (
        documentType === "certificate" &&
        certificateLookupMode === "issuanceNumber"
      ) {
        setValidationError("Please enter the certificate issuance number.");
      } else {
        setValidationError(
          "Please enter your official document number or issuance number."
        );
      }
      inputRef.current?.focus();
      return;
    }

    if (normalizedValue.length > 120) {
      setValidationError("The entered value must be 120 characters or fewer.");
      inputRef.current?.focus();
      return;
    }

    executeLookup({
      type: documentType,
      mode: documentType === "certificate" ? certificateLookupMode : "documentNumber",
      value: normalizedValue,
    });
  };

  const handleRetry = () => {
    if (isVerifying || !lastQueryRef.current) return;
    executeLookup(lastQueryRef.current);
  };

  const handleClear = () => {
    resetFeedback();
    setQueryValue("");
    lastQueryRef.current = null;
    inputRef.current?.focus();
  };

  const handleDocumentTypeChange = (event) => {
    const nextType = event.target.value;
    setDocumentType(nextType);
    if (nextType !== "certificate") {
      setCertificateLookupMode("documentNumber");
    } else {
      setCertificateLookupMode("rollNumber");
    }
    setQueryValue("");
    lastQueryRef.current = null;
    resetFeedback();
  };

  const handleCertificateModeChange = (nextMode) => {
    if (nextMode === certificateLookupMode) return;
    setCertificateLookupMode(nextMode);
    setQueryValue("");
    lastQueryRef.current = null;
    resetFeedback();
    inputRef.current?.focus();
  };

  const handleQueryValueChange = (event) => {
    setQueryValue(event.target.value);
    if (validationError || verificationResult || isVerifying) {
      resetFeedback();
    }
  };

  const isCertificate = documentType === "certificate";
  const activeCertificateMode = getActiveCertificateMode(certificateLookupMode);

  const inputLabel = isCertificate
    ? activeCertificateMode.inputLabel
    : "Document Number / Issuance Number";

  const inputPlaceholder = isCertificate
    ? activeCertificateMode.placeholder
    : "Enter official document or issuance number";

  const inputHelper = isCertificate
    ? activeCertificateMode.helper
    : "Enter either the document number or issuance number printed on your issued document.";

  const socialLinks = Array.isArray(headerSettings.socialLinks)
    ? headerSettings.socialLinks
    : [];

  return (
    <div className="public-document-verification-site">
      {!loading && (
        <WebsiteHeaderSection
          header={headerSettings}
          institute={institute}
          logoUrl={logoUrl}
          menu={menuSettings}
          publicSite
        />
      )}

      <main className="public-document-verification-page">
        <section className="public-document-verification-hero">
          <div className="public-document-verification-hero-content">
            <span className="public-document-verification-eyebrow">
              <FiShield />
              OFFICIAL DOCUMENT AUTHENTICATION
            </span>

            <h1>
              Verify Your Official
              <span> Institute Document</span>
            </h1>

            <p>
              Verify the authenticity of certificates, student ID cards,
              payment receipts, admission forms and hall tickets issued
              by this institute.
            </p>

            <div className="public-document-verification-trust">
              <span>
                <FiShield />
                Secure verification
              </span>
              <span>
                <FiCheckCircle />
                Institute records
              </span>
              <span>
                <FiFileText />
                Official documents
              </span>
            </div>
          </div>
        </section>

        <section className="public-document-verification-content">
          <div className="public-document-verification-card">
            <div className="public-document-verification-card-heading">
              <span className="public-document-verification-icon">
                <FiSearch />
              </span>

              <div>
                <h2>Verify a Document</h2>
                <p>
                  Enter the document details to check its authenticity.
                </p>
              </div>
            </div>

            <form
              className="public-document-verification-form"
              onSubmit={handleSubmit}
              noValidate
              aria-busy={isVerifying}
            >
              <div className="public-document-verification-field">
                <label htmlFor="verification-document-type">
                  Document Type
                </label>

                <select
                  id="verification-document-type"
                  value={documentType}
                  onChange={handleDocumentTypeChange}
                  disabled={false}
                >
                  {DOCUMENT_TYPES.map((item) => (
                    <option key={item.value} value={item.value}>
                      {item.label}
                    </option>
                  ))}
                </select>
              </div>

              {isCertificate && (
                <fieldset className="public-document-verification-mode-group">
                  <legend>Verify Certificate Using</legend>
                  <div className="public-document-verification-mode-options">
                    {CERTIFICATE_LOOKUP_MODES.map((mode) => {
                      const active = certificateLookupMode === mode.value;
                      return (
                        <button
                          key={mode.value}
                          type="button"
                          className={`public-document-verification-mode-btn${
                            active
                              ? " public-document-verification-mode-btn--active"
                              : ""
                          }`}
                          aria-pressed={active}
                          onClick={() => handleCertificateModeChange(mode.value)}
                        >
                          {mode.label}
                        </button>
                      );
                    })}
                  </div>
                </fieldset>
              )}

              <div className="public-document-verification-field">
                <label htmlFor="verification-document-number">
                  {inputLabel}
                </label>

                <input
                  ref={inputRef}
                  id="verification-document-number"
                  type="text"
                  value={queryValue}
                  onChange={handleQueryValueChange}
                  placeholder={inputPlaceholder}
                  autoComplete="off"
                  maxLength={120}
                  aria-invalid={Boolean(validationError)}
                  aria-describedby={
                    validationError
                      ? "verification-input-error verification-input-help"
                      : "verification-input-help"
                  }
                />

                <small id="verification-input-help">{inputHelper}</small>
              </div>

              {validationError && (
                <div
                  id="verification-input-error"
                  className="public-document-verification-message public-document-verification-message--error"
                  role="alert"
                  aria-live="assertive"
                >
                  <FiAlertCircle aria-hidden="true" />
                  <span>{validationError}</span>
                </div>
              )}

              <div className="public-document-verification-actions">
                <button
                  type="submit"
                  className="public-document-verification-submit"
                  disabled={isVerifying}
                >
                  {isVerifying ? (
                    <>
                      <span
                        className="public-document-verification-btn-spinner"
                        aria-hidden="true"
                      />
                      Verifying...
                    </>
                  ) : (
                    <>
                      <FiSearch aria-hidden="true" />
                      Verify Document
                    </>
                  )}
                </button>

                {(queryValue || verificationResult || validationError) && (
                  <button
                    type="button"
                    className="public-document-verification-reset"
                    onClick={handleClear}
                  >
                    <FiRotateCcw aria-hidden="true" />
                    Reset
                  </button>
                )}
              </div>
            </form>

            {isVerifying && (
              <div
                className="pdv-loading-panel"
                role="status"
                aria-live="polite"
              >
                <span className="pdv-loading-spinner" aria-hidden="true" />
                <div>
                  <strong>Checking official institute records...</strong>
                  <p>
                    Please wait while we verify your document details.
                  </p>
                </div>
              </div>
            )}

            {!isVerifying && verificationResult && (
              <div ref={resultContainerRef} className="pdv-result-wrapper">
                <VerificationResultPanel
                  result={verificationResult}
                  onRetry={handleRetry}
                  onClear={handleClear}
                  isRetrying={isVerifying}
                />
              </div>
            )}

            <div className="public-document-verification-qr-note">
              <span className="public-document-verification-qr-icon">
                <FiShield />
              </span>

              <div>
                <strong>Already have a document with a QR code?</strong>
                <p>
                  Scan the QR code printed on your document. It opens
                  the institute's secure verification link directly.
                </p>
              </div>
            </div>
          </div>

          <div className="public-document-verification-help">
            <FiInfo />
            <p>
              Verification results are based on the issuing institute's
              official records. If you have questions about a document,
              contact the issuing institute.
            </p>
          </div>
        </section>
      </main>

      {!loading && (
        <WebsiteFooterSection
          settings={footerSettings}
          institute={institute}
          logoUrl={logoUrl}
          socialLinks={socialLinks}
        />
      )}
    </div>
  );
}
