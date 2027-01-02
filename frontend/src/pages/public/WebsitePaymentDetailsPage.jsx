
import { useCallback, useEffect, useState } from "react";
import {
  FiCopy,
  FiCheck,
  FiCreditCard,
  FiSmartphone,
  FiGrid,
  FiRefreshCw,
  FiArrowLeft,
} from "react-icons/fi";
import { Link } from "react-router-dom";

import websiteEditorService from "../../services/websiteEditorService";
import instituteSettingsService from "../../services/instituteSettingsService";
import contactUsService from "../../services/contactUsService";

import { getAssetUrl } from "../../utils/assetUrl";
import notification, {
  getApiErrorMessage,
} from "../../utils/notification";

import WebsiteHeaderSection from "../admin/website-editor/components/WebsiteHeaderSection";
import WebsiteFooterSection from "../admin/website-editor/components/WebsiteFooterSection";

import "./WebsitePaymentDetailsPage.css";

function PaymentQrImage({
  qrCodeUrl,
  file = null,
  className = "",
  alt = "Payment QR code",
}) {
  const [imageUrl, setImageUrl] = useState("");
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let active = true;
    let objectUrl = "";

    const loadImage = async () => {
      try {
        setFailed(false);
        setImageUrl("");

        if (file) {
          objectUrl = URL.createObjectURL(file);
        } else if (qrCodeUrl) {
          const blob =
            await websiteEditorService.getPaymentQrImage(
              getAssetUrl(qrCodeUrl)
            );

          if (!blob || !blob.size) {
            throw new Error("QR image is empty.");
          }

          if (!blob.type.startsWith("image/")) {
            throw new Error("Invalid QR image response.");
          }

          objectUrl = URL.createObjectURL(blob);
        } else {
          return;
        }

        if (active) {
          setImageUrl(objectUrl);
        }
      } catch (error) {
        if (active) {
          setFailed(true);
        }
      }
    };

    loadImage();

    return () => {
      active = false;

      if (objectUrl) {
        URL.revokeObjectURL(objectUrl);
      }
    };
  }, [qrCodeUrl, file]);

  if (failed) {
    return (
      <span className={className}>
        QR image unavailable
      </span>
    );
  }

  if (!imageUrl) {
    return (
      <span className={className}>
        Loading QR image...
      </span>
    );
  }

  return (
    <img
      className={className}
      src={imageUrl}
      alt={alt}
      loading="eager"
      decoding="async"
    />
  );
}

export default function WebsitePaymentDetailsPage() {
  const [loading, setLoading] = useState(true);
  const [paymentDetails, setPaymentDetails] = useState([]);
  const [header, setHeader] = useState({});
  const [menu, setMenu] = useState({ items: [] });
  const [institute, setInstitute] = useState({});
  const [footerSettings, setFooterSettings] = useState({});
  const [logoUrl, setLogoUrl] = useState("");
  const [copiedValue, setCopiedValue] = useState("");

  const loadPage = useCallback(async () => {
    setLoading(true);

    try {
      const [
        paymentData,
        headerData,
        menuData,
        brandingData,
        contactData,
        footerData,
      ] = await Promise.all([
        websiteEditorService.getPublicWebsitePaymentDetails(),
        websiteEditorService.getPublicHeaderSettings(),
        websiteEditorService.getPublicMenuSettings(),
        instituteSettingsService.getPublicBranding(),
        contactUsService.getPublicContactData(),
        websiteEditorService.getPublicFooterSettings(),
      ]);

      const instituteData = {
        ...(contactData?.contact || {}),
        ...(footerData?.institute || {}),
        logoUrl:
          brandingData?.logoUrl ||
          footerData?.institute?.logoUrl ||
          "",
      };

      setPaymentDetails(
        Array.isArray(paymentData) ? paymentData : []
      );

      setHeader(headerData || {});
      setMenu(menuData || { items: [] });
      setInstitute(instituteData);
      setFooterSettings(footerData?.settings || {});

      setLogoUrl(
        instituteData.logoUrl
          ? getAssetUrl(instituteData.logoUrl)
          : ""
      );
    } catch (error) {
      notification.error(
        getApiErrorMessage(error) ||
          "Unable to load payment information."
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadPage();
  }, [loadPage]);

  const copyValue = async (value, label) => {
    if (!value) return;

    try {
      await navigator.clipboard.writeText(String(value));

      setCopiedValue(label);

      notification.success(`${label} copied successfully.`);

      window.setTimeout(() => {
        setCopiedValue((current) =>
          current === label ? "" : current
        );
      }, 1800);
    } catch {
      notification.error(
        "Unable to copy. Please select and copy the text manually."
      );
    }
  };

  const renderCopyButton = (value, label) => (
    <button
      type="button"
      className="we-public-payment-copy"
      onClick={() => copyValue(value, label)}
      title={`Copy ${label}`}
      aria-label={`Copy ${label}`}
    >
      {copiedValue === label ? <FiCheck /> : <FiCopy />}
    </button>
  );

  return (
    <main className="we-public-payment-page">
      <WebsiteHeaderSection
        header={header}
        institute={institute}
        logoUrl={logoUrl}
        menu={menu}
        publicSite
      />

      <section className="we-public-payment-hero">
        <span className="we-public-payment-eyebrow">
          PAYMENT INFORMATION
        </span>

        <h1>Payment Details</h1>

        <p>
          Choose your preferred payment method for easy
          transactions.
        </p>
      </section>

      <section className="we-public-payment-content">
        {loading ? (
          <div className="we-public-payment-state">
            <FiRefreshCw className="we-public-payment-spin" />
            <p>Loading payment details...</p>
          </div>
        ) : paymentDetails.length === 0 ? (
          <div className="we-public-payment-state">
            <FiCreditCard />
            <h2>Payment Details Currently Unavailable</h2>
            <p>
              This institute has not added any active payment
              details yet. Please contact the institute for
              payment assistance.
            </p>
            <Link to="/website" className="we-public-payment-back">
              <FiArrowLeft />
              Back to Website
            </Link>
          </div>
        ) : (
          <div className="we-public-payment-grid">
            {paymentDetails.map((record) => (
              <div
                className="we-public-payment-entry"
                key={record._id}
              >
                {record.paymentTypes.includes("bank") && (
                  <article className="we-public-payment-card">
                    <header>
                      <FiCreditCard />
                      <h2>Bank Transfer</h2>
                    </header>

                    <div className="we-public-payment-card-body">
                      {[
                        [
                          "ACCOUNT HOLDER",
                          record.bankDetails?.accountHolderName,
                          false,
                        ],
                        [
                          "BANK NAME",
                          record.bankDetails?.bankName,
                          false,
                        ],
                        [
                          "ACCOUNT NUMBER",
                          record.bankDetails?.accountNumber,
                          true,
                        ],
                        [
                          "IFSC CODE",
                          record.bankDetails?.ifscCode,
                          true,
                        ],
                        [
                          "BRANCH NAME",
                          record.bankDetails?.branchName,
                          false,
                        ],
                      ].map(([label, value, copyable]) => (
                        <div
                          className="we-public-payment-field"
                          key={label}
                        >
                          <label>{label}</label>

                          <div className="we-public-payment-value">
                            <span>{value || "N/A"}</span>

                            {copyable &&
                              value &&
                              renderCopyButton(value, label)}
                          </div>
                        </div>
                      ))}
                    </div>
                  </article>
                )}

                {record.paymentTypes.includes("upi") && (
                  <article className="we-public-payment-card">
                    <header>
                      <FiSmartphone />
                      <h2>UPI Payment</h2>
                    </header>

                    <div className="we-public-payment-card-body">
                      <div className="we-public-payment-field">
                        <label>UPI ID</label>

                        <div className="we-public-payment-value">
                          <span>
                            {record.upiDetails?.upiId || "N/A"}
                          </span>

                          {record.upiDetails?.upiId &&
                            renderCopyButton(
                              record.upiDetails.upiId,
                              "UPI ID"
                            )}
                        </div>
                      </div>
                    </div>
                  </article>
                )}

                {record.paymentTypes.includes("qr") &&
                  record.qrCodeUrl && (
                    <article className="we-public-payment-card">
                      <header>
                        <FiGrid />
                        <h2>QR Code Payment</h2>
                      </header>

                      <div className="we-public-payment-qr-body">
                        <PaymentQrImage
                          qrCodeUrl={record.qrCodeUrl}
                          alt="Institute payment QR code"
                        />
                        <p>
                          Scan this QR code using your payment
                          application.
                        </p>
                      </div>
                    </article>
                  )}
              </div>
            ))}
          </div>
        )}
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
