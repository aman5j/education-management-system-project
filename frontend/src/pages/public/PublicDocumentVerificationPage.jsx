
import { useEffect, useState } from "react";
import {
  FiShield,
  FiSearch,
  FiFileText,
  FiInfo,
  FiCheckCircle,
  FiAlertCircle,
} from "react-icons/fi";

import websiteEditorService from "../../services/websiteEditorService";
import instituteSettingsService from "../../services/instituteSettingsService";
import contactUsService from "../../services/contactUsService";

import { getAssetUrl } from "../../utils/assetUrl";

import WebsiteHeaderSection from "../admin/website-editor/components/WebsiteHeaderSection";
import WebsiteFooterSection from "../admin/website-editor/components/WebsiteFooterSection";

import "./PublicDocumentVerificationPage.css";

const DOCUMENT_TYPES = [
  { value: "certificate", label: "Certificate" },
  { value: "studentIdCard", label: "Student ID Card" },
  { value: "paymentReceipt", label: "Payment Receipt" },
  { value: "admissionForm", label: "Admission Form" },
  { value: "hallTicket", label: "Hall Ticket" },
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

export default function PublicDocumentVerificationPage() {
  const [loading, setLoading] = useState(true);

  const [headerSettings, setHeaderSettings] = useState(DEFAULT_HEADER);
  const [menuSettings, setMenuSettings] = useState({ items: [] });
  const [institute, setInstitute] = useState({});
  const [logoUrl, setLogoUrl] = useState("");
  const [footerSettings, setFooterSettings] = useState({});

  const [documentType, setDocumentType] = useState("certificate");
  const [documentNumber, setDocumentNumber] = useState("");
  const [formMessage, setFormMessage] = useState(null);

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

  const handleSubmit = (event) => {
    event.preventDefault();

    const normalizedNumber = documentNumber.trim();

    if (!documentType) {
      setFormMessage({
        type: "error",
        text: "Please select a document type.",
      });
      return;
    }

    if (!normalizedNumber) {
      setFormMessage({
        type: "error",
        text: "Please enter your document or issuance number.",
      });
      return;
    }

    // Manual lookup will be connected to the secure backend API
    // in Phase 3. Do not report a document as verified here.
    setFormMessage({
      type: "info",
      text:
        "Document-number verification is being connected. Please use the QR code printed on your document for verification until the manual lookup service is enabled.",
    });
  };

  const handleDocumentTypeChange = (event) => {
    setDocumentType(event.target.value);
    setFormMessage(null);
  };

  const handleDocumentNumberChange = (event) => {
    setDocumentNumber(event.target.value);
    setFormMessage(null);
  };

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
            >
              <div className="public-document-verification-field">
                <label htmlFor="verification-document-type">
                  Document Type
                </label>

                <select
                  id="verification-document-type"
                  value={documentType}
                  onChange={handleDocumentTypeChange}
                  required
                >
                  {DOCUMENT_TYPES.map((item) => (
                    <option key={item.value} value={item.value}>
                      {item.label}
                    </option>
                  ))}
                </select>
              </div>

            <div className="public-document-verification-field">
                <label htmlFor="verification-document-number">
                    {documentType === "certificate"
                    ? "Roll Number / Document Number / Issuance Number"
                    : "Document Number / Issuance Number"}
                </label>

                <input
                    id="verification-document-number"
                    type="text"
                    value={documentNumber}
                    onChange={handleDocumentNumberChange}
                    placeholder={
                    documentType === "certificate"
                        ? "Enter student roll number or certificate number"
                        : "Enter official document or issuance number"
                    }
                    autoComplete="off"
                    maxLength={120}
                    required
                />

                <small>
                    {documentType === "certificate"
                    ? "Enter the student's roll number or either number printed on the certificate."
                    : "Enter either the document number or issuance number printed on your issued document."}
                </small>
            </div>

              <button
                type="submit"
                className="public-document-verification-submit"
              >
                <FiSearch />
                Verify Document
              </button>

              {formMessage && (
                <div
                  className={`public-document-verification-message public-document-verification-message--${formMessage.type}`}
                  role="status"
                  aria-live="polite"
                >
                  {formMessage.type === "error" ? (
                    <FiAlertCircle />
                  ) : (
                    <FiInfo />
                  )}

                  <span>{formMessage.text}</span>
                </div>
              )}
            </form>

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
