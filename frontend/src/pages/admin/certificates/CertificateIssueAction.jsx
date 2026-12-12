
import { useEffect, useRef, useState } from "react";
import { FiAward, FiRefreshCw, FiX } from "react-icons/fi";

import certificateService from "../../../services/certificateService";
import certificateDesignService from "../../../services/certificateDesignService";
import api from "../../../services/api";

import {
  renderCertificate,
} from "../certificate-designs/certificateCanvasUtils.js";

import {
  createCertificatePdfBlob,
} from "../certificate-designs/certificatePdfRenderer";

import notification, {
  getApiErrorMessage,
} from "../../../utils/notification";

const unwrap = (response) =>
  response?.data?.data ?? response?.data ?? response;

const getApiOrigin = () => {
  const base = api.defaults.baseURL || "";

  if (/^https?:\/\//i.test(base)) {
    return base.replace(/\/api\/?$/i, "").replace(/\/+$/, "");
  }

  return window.location.origin;
};

const CertificateIssueAction = ({
  result,
  onGenerated,
  disabled = false,
}) => {
  const canvasRef = useRef(null);

  const [open, setOpen] = useState(false);
  const [designs, setDesigns] = useState([]);
  const [selectedDesignId, setSelectedDesignId] = useState("");
  const [loadingDesigns, setLoadingDesigns] = useState(false);
  const [generating, setGenerating] = useState(false);

  useEffect(() => {
    if (!open) return undefined;

    const handleEscape = (event) => {
      if (event.key === "Escape" && !generating) {
        setOpen(false);
      }
    };

    window.addEventListener("keydown", handleEscape);

    return () => {
      window.removeEventListener("keydown", handleEscape);
    };
  }, [open, generating]);

  const openDesignPicker = async () => {
    if (!result?.resultId || disabled || generating) return;

    setOpen(true);
    setLoadingDesigns(true);
    setDesigns([]);
    setSelectedDesignId("");

    try {
      const response = await certificateDesignService.getAll({
        status: "Active",
      });

      const data = unwrap(response);
      const activeDesigns = Array.isArray(data)
        ? data.filter(
            (item) =>
              item.status === "Active" &&
              item.hasLayout
          )
        : [];

      setDesigns(activeDesigns);

      const defaultDesign = activeDesigns.find(
        (item) => item.isDefault
      );

      if (defaultDesign) {
        setSelectedDesignId(defaultDesign.id);
      } else if (activeDesigns.length === 1) {
        setSelectedDesignId(activeDesigns[0].id);
      }
    } catch (error) {
      notification.error(getApiErrorMessage(error));
      setOpen(false);
    } finally {
      setLoadingDesigns(false);
    }
  };

  const closeModal = () => {
    if (generating) return;

    setOpen(false);
    setDesigns([]);
    setSelectedDesignId("");
  };

  const handleGenerate = async () => {
    if (
      !result?.resultId ||
      !selectedDesignId ||
      generating
    ) {
      return;
    }

    const selectedDesign = designs.find(
      (item) => item.id === selectedDesignId
    );

    if (!selectedDesign) {
      notification.warning("Please select an active certificate design.");
      return;
    }

    const confirmed = await notification.confirm({
      title: "Generate certificate?",
      text:
        `Generate a certificate for ${result.student?.name || "this student"} ` +
        `using "${selectedDesign.name}"?`,
      confirmText: "Generate",
      cancelText: "Cancel",
      icon: "question",
      confirmButtonColor: "#2563eb",
    });

    if (!confirmed) return;

    setGenerating(true);

    let renderedCanvas = null;
    let reservation = null;

    try {
      // Step 1: Reserve generation and obtain the immutable design snapshot.
      const reserveResponse =
        await certificateService.reserveCertificateGeneration(
          result.resultId,
          selectedDesignId
        );

        reservation = unwrap(reserveResponse);

      if (
        !reservation?.certificateId ||
        !reservation?.reservationToken ||
        !reservation?.design?.designConfiguration?.fabric ||
        !reservation?.tokenValues
      ) {
        throw new Error(
          "The server returned incomplete certificate reservation data."
        );
      }

      // Step 2: Render the exact saved design snapshot in the browser.
      const canvasElement = document.createElement("canvas");

      const rendered = await renderCertificate({
        canvasElement,
        design: reservation.design,
        tokenValues: reservation.tokenValues,
        apiOrigin: getApiOrigin(),
        retina: true,
      });

      renderedCanvas = rendered.canvas;

      if (rendered.warnings?.length) {
        notification.warning(
          rendered.warnings.join(" ")
        );
      }

      // Step 3: Convert the rendered design into a PDF Blob.
      const safeCertificateNo = String(
        reservation.certificateNo || "certificate"
      ).replace(/[^a-zA-Z0-9_-]/g, "_");

      const pdfBlob = await createCertificatePdfBlob({
        canvas: renderedCanvas,
        fileName: `${safeCertificateNo}.pdf`,
        multiplier: 3,
        qrOverlays: rendered.qrPlacements,
      });

      // Step 4: Upload PDF and finalize the reservation.
      const finalizeResponse =
        await certificateService.finalizeCertificatePdf(
          reservation.certificateId,
          pdfBlob,
          reservation.reservationToken
        );

      const finalized = unwrap(finalizeResponse);

      if (
        finalized?.generationState !== "Generated" ||
        !finalized?.certificateUrl
      ) {
        throw new Error(
          "The PDF upload completed without a confirmed generated certificate."
        );
      }

      notification.success(
        "Certificate generated and saved successfully."
      );

      setOpen(false);
      setSelectedDesignId("");

      if (onGenerated) {
        try {
          await onGenerated();
        } catch (refreshError) {
          console.error(
            "Certificate was generated, but the list could not be refreshed:",
            refreshError
          );
        }
      }
    } catch (error) {
      const errorMessage = getApiErrorMessage(error);

      // Release only the reservation created by this browser request.
      if (
        reservation?.certificateId &&
        reservation?.reservationToken
      ) {
        try {
          await certificateService.failCertificateGeneration(
            reservation.certificateId,
            reservation.reservationToken,
            errorMessage
          );
        } catch (releaseError) {
          console.error(
            "Could not release certificate generation reservation:",
            releaseError
          );
        }
      }

      notification.error(errorMessage);

      // Refresh the list so the Failed state and retry eligibility appear.
      if (onGenerated) {
        try {
          await onGenerated();
        } catch (refreshError) {
          console.error("Certificate list refresh failed:", refreshError);
        }
      }
    } finally {
      if (renderedCanvas) {
        renderedCanvas.dispose();
      }

      setGenerating(false);
    }
  };

  return (
    <>
      <button
        type="button"
        className="cg-btn cg-btn-primary cg-btn-generate"
        onClick={openDesignPicker}
        disabled={disabled || generating}
      >
        {generating ? (
          <FiRefreshCw className="cg-spin" />
        ) : (
          <FiAward />
        )}
        Generate
      </button>

      {open && (
        <div
          className="cg-modal-overlay"
          onMouseDown={(event) => {
            if (
              event.target === event.currentTarget &&
              !generating
            ) {
              closeModal();
            }
          }}
        >
          <section
            className="cg-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="certificate-design-picker-title"
          >
            <div className="cg-modal-header">
              <div>
                <h2 id="certificate-design-picker-title">
                  Select Certificate Design
                </h2>
                <p>
                  Choose an active design for this student's certificate.
                </p>
              </div>

              <button
                type="button"
                className="cg-modal-close"
                onClick={closeModal}
                disabled={generating}
                aria-label="Close"
              >
                <FiX />
              </button>
            </div>

            <div className="cg-modal-body">
              <div className="cg-detail-grid">
                <div className="cg-detail-item">
                  <span>Student</span>
                  <strong>
                    {result.student?.name || "Student"}
                  </strong>
                </div>

                <div className="cg-detail-item">
                  <span>Roll Number</span>
                  <strong>
                    {result.student?.rollNo || "—"}
                  </strong>
                </div>

                <div className="cg-detail-item">
                  <span>Course</span>
                  <strong>
                    {result.course?.name || "—"}
                  </strong>
                </div>

                <div className="cg-detail-item">
                  <span>Result</span>
                  <strong>
                    {result.result?.passStatus || "—"}
                  </strong>
                </div>
              </div>

              <div style={{ marginTop: 20 }}>
                <label
                  htmlFor="certificate-design-select"
                  style={{
                    display: "block",
                    marginBottom: 8,
                    fontWeight: 600,
                  }}
                >
                  Certificate design
                </label>

                {loadingDesigns ? (
                  <p>Loading active certificate designs...</p>
                ) : (
                  <select
                    id="certificate-design-select"
                    value={selectedDesignId}
                    onChange={(event) =>
                      setSelectedDesignId(event.target.value)
                    }
                    disabled={generating || designs.length === 0}
                    style={{
                      width: "100%",
                      minHeight: 44,
                      padding: "10px 12px",
                      borderRadius: 8,
                    }}
                  >
                    <option value="">
                      Select certificate design
                    </option>

                    {designs.map((design) => (
                      <option
                        key={design.id}
                        value={design.id}
                      >
                        {design.name}
                        {design.isDefault ? " (Default)" : ""}
                        {` · Version ${design.version || 1}`}
                      </option>
                    ))}
                  </select>
                )}
              </div>

              {!loadingDesigns && designs.length === 0 && (
                <p
                  role="alert"
                  style={{
                    marginTop: 14,
                    color: "#b45309",
                  }}
                >
                  No active designs with a saved layout were found.
                  Create and activate a design in Certificate Designs first.
                </p>
              )}

              {!loadingDesigns &&
                designs.length > 0 &&
                !designs.some((item) => item.isDefault) && (
                  <p style={{ marginTop: 10 }}>
                    No default design is configured. Select an active design
                    manually or set one as default in Certificate Designs.
                  </p>
                )}
            </div>

            <div className="cg-modal-footer">
              <button
                type="button"
                className="cg-btn cg-btn-light"
                onClick={closeModal}
                disabled={generating}
              >
                Cancel
              </button>

              <button
                type="button"
                className="cg-btn cg-btn-primary"
                onClick={handleGenerate}
                disabled={
                  loadingDesigns ||
                  generating ||
                  !selectedDesignId
                }
              >
                {generating ? (
                  <>
                    <FiRefreshCw className="cg-spin" />
                    Generating PDF...
                  </>
                ) : (
                  <>
                    <FiAward />
                    Generate Certificate
                  </>
                )}
              </button>
            </div>
          </section>
        </div>
      )}
    </>
  );
};

export default CertificateIssueAction;
