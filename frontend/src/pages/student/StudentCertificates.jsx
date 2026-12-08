import { useCallback, useEffect, useState } from "react";
import {
  FiAward,
  FiCalendar,
  FiCheckCircle,
  FiDownload,
  FiEye,
  FiFileText,
  FiRefreshCw,
  FiClock,
  FiPercent,
  FiBookOpen,
} from "react-icons/fi";

import studentPortalService from "../../services/studentPortalService";
// import { getAssetUrl } from "../../utils/assetUrl";
import notification, {
  getApiErrorMessage,
} from "../../utils/notification";
import certificateimage from "../../assets/certificate.png";

import "./StudentCertificates.css";

const dateText = (value) => {
  if (!value) return "—";

  const date = new Date(value);

  if (Number.isNaN(date.getTime())) return "—";

  return date.toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "long",
    year: "numeric",
  });
};

const numberText = (value) =>
  Number(value || 0).toLocaleString("en-IN", {
    maximumFractionDigits: 2,
  });

const errorText = (error) =>
  error?.response?.data?.message ||
  error?.message ||
  "Unable to load your certificates.";

export default function StudentCertificates() {
  const [certificates, setCertificates] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  const [certificateFilter, setCertificateFilter] = useState("all");
  const [openingCertificateId, setOpeningCertificateId] = useState("");

  const loadCertificates = useCallback(async (isRefresh = false) => {
    if (isRefresh) {
      setRefreshing(true);
    } else {
      setLoading(true);
    }

    setError("");

    try {
      const response = await studentPortalService.getMyCertificates();
      const data = response?.data || {};

      setCertificates(
        Array.isArray(data.certificates) ? data.certificates : []
      );
    } catch (err) {
      setError(errorText(err));
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    loadCertificates();
  }, [loadCertificates]);

  const openCertificate = async (certificate, mode = "view") => {
    if (!certificate?.id || openingCertificateId) {
      return;
    }

    // Open a blank tab immediately for View so browser popup blocking
    // does not prevent the authenticated PDF request from opening.
    const newTab =
      mode === "view"
        ? window.open("about:blank", "_blank")
        : null;

    if (mode === "view" && !newTab) {
      notification.warning(
        "Your browser blocked the PDF window. Allow pop-ups and try again."
      );
      return;
    }

    setOpeningCertificateId(certificate.id);

    try {
      const blob = await studentPortalService.getMyCertificatePdf(
        certificate.id
      );

      if (!(blob instanceof Blob) || blob.size === 0) {
        throw new Error("The certificate PDF is empty or unavailable.");
      }

      const pdfBlob = new Blob([blob], {
        type: "application/pdf",
      });

      const objectUrl = URL.createObjectURL(pdfBlob);

      if (mode === "download") {
        const link = document.createElement("a");

        link.href = objectUrl;
        link.download = `${String(
          certificate.certificateNo || "certificate"
        ).replace(/[^a-zA-Z0-9_-]/g, "_")}.pdf`;

        document.body.appendChild(link);
        link.click();
        link.remove();
      } else if (newTab) {
        newTab.location.href = objectUrl;
      }

      window.setTimeout(() => {
        URL.revokeObjectURL(objectUrl);
      }, 60000);
    } catch (error) {
      if (newTab && !newTab.closed) {
        newTab.close();
      }

      notification.error(getApiErrorMessage(error));
    } finally {
      setOpeningCertificateId("");
    }
  };

  const filteredCertificates = certificates.filter((certificate) => {
    if (certificateFilter === "all") return true;

    return (
      String(certificate.status || "").toLowerCase() ===
      certificateFilter
    );
  });

  const verifiedCount = certificates.filter((certificate) => {
    const status = String(certificate.status || "").toLowerCase();
    return status === "verified" || status === "shared" || !status;
  }).length;

  return (
    <main className="student-certificates">
       <div className="page-header"><div><h1>My Certificates</h1></div>

      </div>
      {/* Page heading */}
     

      {/* Error message */}
      {error && (
        <div className="student-certificates__error" role="alert">
          <span>{error}</span>
          <button type="button" onClick={() => setError("")}>
            Dismiss
          </button>
        </div>
      )}

     

      {/* Loading */}
      {loading ? (
        <section className="student-certificates__state">
          <span className="student-certificates__loader" />
          <h2>Loading your certificates</h2>
          <p>Please wait while we retrieve your shared certificates.</p>
        </section>
      ) : filteredCertificates.length === 0 ? (
        <section className="student-certificates__state">
          <span className="student-certificates__empty-icon">
            <FiAward />
          </span>
          <h2>
            {certificates.length === 0
              ? "No certificates available yet"
              : "No certificates found"}
          </h2>
          <p>
            Certificates shared by your institute will appear here.
            Please contact your institute administrator if you believe
            a certificate should already be available.
          </p>
        </section>
      ) : (
        <section className="student-certificates__grid">
          {filteredCertificates.map((certificate) => (
            <article className="common-card" key={certificate.id}>
              {/* Certificate image */}
             
                <div className="certificate-card__image-frame">
                  <img
                    src={certificateimage}
                    alt={`${certificate.courseName || "Course"} certificate`}
                  />
                </div>
             

              {/* Certificate title */}
              <div className="certificate-card__body">
                <div className="certificate-card__heading">
                  <div className="certificate-card__title-wrap">
                    <div>
                      <h2>{certificate.courseName || "Certificate"}</h2>
                      <div className="student-roll">
                        Roll Number : 
                       {certificate.rollNo || "—"}
                      </div>
                    </div>
                  </div>

                  <span className="certificate-card__verified">
                    <FiCheckCircle />
                    Verified
                  </span>
                </div>

                {/* Certificate information */}
                <div className="certificate-card__details">


                       <div className="certificate-detail">
                    <span className="certificate-detail__icon">
                      <FiBookOpen />
                    </span>
                    <div>
                      <span> Certificate No</span>
                      <strong>{certificate.certificateNo || "—"}</strong>
                    </div>
                  </div>


                  <div className="certificate-detail">
                    <span className="certificate-detail__icon">
                      <FiCalendar />
                    </span>
                    <div>
                      <span>Issue Date</span>
                      <strong>{dateText(certificate.issueDate)}</strong>
                    </div>
                  </div>

                  <div className="certificate-detail">
                    <span className="certificate-detail__icon">
                      <FiClock />
                    </span>
                    <div>
                      <span>Duration</span>
                      <strong>{certificate.courseDuration || "—"}</strong>
                    </div>
                  </div>

                  <div className="certificate-detail">
                    <span className="certificate-detail__icon">
                      <FiPercent />
                    </span>
                    <div>
                      <span>Percentage</span>
                      <strong>{numberText(certificate.percentage)}%</strong>
                    </div>
                  </div>

                  <div className="certificate-detail">
                    <span className="certificate-detail__icon">
                      <FiAward />
                    </span>
                    <div>
                      <span>Grade</span>
                      <strong>{certificate.grade || "—"}</strong>
                    </div>
                  </div>

                 

                  <div className="certificate-detail">
                    <span className="certificate-detail__icon">
                      <FiFileText />
                    </span>
                    <div>
                      <span>Exam Result</span>
                      <strong>{certificate.result || "—"}</strong>
                    </div>
                  </div>
                </div>

                {/* Actions */}
                <div className="certificate-card__footer">
                  <button
                    type="button"
                    className="themebtn themebtnline"
                    onClick={() => openCertificate(certificate, "view")}
                    disabled={openingCertificateId === certificate.id}
                  >
                    <FiEye />
                    {openingCertificateId === certificate.id
                      ? "Opening..."
                      : "View Certificate"}
                  </button>

                  <button
                    type="button"
                    className="themebtn"
                    onClick={() => openCertificate(certificate, "download")}
                    disabled={openingCertificateId === certificate.id}
                  >
                    <FiDownload />
                    {openingCertificateId === certificate.id
                      ? "Preparing..."
                      : "Download Certificate"}
                  </button>
                </div>
              </div>
            </article>
          ))}
        </section>
      )}

    </main>
  );
}