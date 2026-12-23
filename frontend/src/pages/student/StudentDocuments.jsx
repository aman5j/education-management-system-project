
import { useCallback, useEffect, useRef, useState } from "react";
import {
  FiDownload,
  FiFile,
  FiFileText,
  FiFolder,
  FiImage,
  FiRefreshCw,
  FiShield,
} from "react-icons/fi";

import OfficialDocumentsSection from "../../components/student/OfficialDocumentsSection";
import studentPortalService from "../../services/studentPortalService";
import notification, {
  getApiErrorMessage,
} from "../../utils/notification";
import {
  formatDocumentDate,
  formatDocumentSize,
  sanitizeDownloadFileName,
} from "./studentDocumentsHelpers";

import "./StudentDocuments.css";

// !!!!! INSERTION START: DOCUMENT HELPERS !!!!!

const getExtension = (name = "") => {
  const parts = String(name).split(".");
  return parts.length > 1 ? parts.pop().toLowerCase() : "";
};

const isPdf = (doc) =>
  String(doc?.mimeType || "").toLowerCase() === "application/pdf" ||
  getExtension(doc?.originalName) === "pdf";

const isImage = (doc) =>
  String(doc?.mimeType || "").toLowerCase().startsWith("image/") ||
  ["jpg", "jpeg", "png", "gif", "webp", "bmp", "svg"].includes(
    getExtension(doc?.originalName)
  );

const formatDate = (value) => formatDocumentDate(value);

const formatSize = (bytes) => formatDocumentSize(bytes) || "0 B";

const getErrorMessage = (error, fallback) =>
  getApiErrorMessage(error) ||
  fallback ||
  "Something went wrong. Please try again.";

const getDocumentId = (doc) =>
  String(doc?.id || doc?._id || "");

// !!!!! INSERTION END: DOCUMENT HELPERS !!!!!

export default function StudentDocuments() {
  const [activeTab, setActiveTab] = useState("official");

  const [documents, setDocuments] = useState([]);
  const [previews, setPreviews] = useState({});
  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [uploadedError, setUploadedError] = useState("");
  const [actionId, setActionId] = useState("");
  const [uploadedLoaded, setUploadedLoaded] = useState(false);

  const uploadedLoadedOnceRef = useRef(false);

  // !!!!! INSERTION START: LOAD STUDENT DOCUMENTS WITH TOAST ERRORS !!!!!
  const loadDocuments = useCallback(async (refresh = false) => {
    if (refresh) {
      setRefreshing(true);
    } else {
      setLoading(true);
    }
    setUploadedError("");

    try {
      const response = await studentPortalService.getMyDocuments();

      if (!response?.success) {
        throw new Error(
          response?.message || "Unable to load documents."
        );
      }

      const data = response.data || {};

      setDocuments(
        Array.isArray(data.documents) ? data.documents : []
      );
      uploadedLoadedOnceRef.current = true;
      setUploadedLoaded(true);
    } catch (err) {
      const message = getErrorMessage(
        err,
        "Unable to load your documents."
      );

      setUploadedError(message);
      notification.error(message);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);
  // !!!!! INSERTION END: LOAD STUDENT DOCUMENTS WITH TOAST ERRORS !!!!!

  useEffect(() => {
    if (activeTab === "uploaded" && !uploadedLoadedOnceRef.current) {
      loadDocuments();
    }
  }, [activeTab, loadDocuments]);

  // !!!!! INSERTION START: LOAD AUTHENTICATED DOCUMENT PREVIEWS !!!!!
  useEffect(() => {
    if (documents.length === 0) {
      setPreviews({});
      return undefined;
    }

    let cancelled = false;
    const objectUrls = [];

    const loadPreviews = async () => {
      const previewDocuments = documents.filter(
        (doc) => isImage(doc) || isPdf(doc)
      );

      const entries = await Promise.all(
        previewDocuments.map(async (doc) => {
          const id = getDocumentId(doc);

          try {
            const blob =
              await studentPortalService.viewMyDocument(id);

            if (!(blob instanceof Blob) || blob.size === 0) {
              throw new Error("The preview file is empty.");
            }

            const url = URL.createObjectURL(blob);
            objectUrls.push(url);

            return [id, url];
          } catch {
            // Preview failures use the file fallback.
            // Do not show duplicate Toasts for background previews.
            return [id, ""];
          }
        })
      );

      if (!cancelled) {
        setPreviews(Object.fromEntries(entries));
      } else {
        objectUrls.forEach((url) =>
          URL.revokeObjectURL(url)
        );
      }
    };

    setPreviews({});
    loadPreviews();

    return () => {
      cancelled = true;

      objectUrls.forEach((url) =>
        URL.revokeObjectURL(url)
      );
    };
  }, [documents]);
  // !!!!! INSERTION END: LOAD AUTHENTICATED DOCUMENT PREVIEWS !!!!!

  // !!!!! INSERTION START: OPEN DOCUMENT WITH TOAST ERROR !!!!!
  const openDocument = async (doc) => {
    const id = getDocumentId(doc);
    if (!id || actionId === id) return;

    setActionId(id);

    try {
      const blob =
        await studentPortalService.viewMyDocument(id);

      if (!(blob instanceof Blob) || blob.size === 0) {
        throw new Error("The document could not be opened.");
      }

      const url = URL.createObjectURL(blob);
      const link = window.document.createElement("a");

      link.href = url;
      link.target = "_blank";
      link.rel = "noopener noreferrer";

      window.document.body.appendChild(link);
      link.click();
      link.remove();

      window.setTimeout(() => {
        URL.revokeObjectURL(url);
      }, 60000);
    } catch (err) {
      notification.error(
        getErrorMessage(
          err,
          "Unable to open this document."
        )
      );
    } finally {
      setActionId("");
    }
  };
  // !!!!! INSERTION END: OPEN DOCUMENT WITH TOAST ERROR !!!!!

  // !!!!! INSERTION START: DOWNLOAD DOCUMENT WITH TOAST NOTIFICATIONS !!!!!
  const downloadDocument = async (doc) => {
    const id = getDocumentId(doc);
    if (!id || actionId === id) return;

    setActionId(id);

    try {
      const blob =
        await studentPortalService.downloadMyDocument(id);

      if (!(blob instanceof Blob) || blob.size === 0) {
        throw new Error(
          "The document download returned an empty file."
        );
      }

      const url = URL.createObjectURL(blob);
      const link = window.document.createElement("a");

      const rawName = String(doc.originalName || "document")
        .replace(/[\r\n"\\/]+/g, "_")
        .trim();
      link.href = url;
      link.download = rawName || sanitizeDownloadFileName("document.pdf");

      window.document.body.appendChild(link);
      link.click();
      link.remove();

      notification.success(
        "Document downloaded successfully."
      );

      window.setTimeout(() => {
        URL.revokeObjectURL(url);
      }, 1500);
    } catch (err) {
      notification.error(
        getErrorMessage(
          err,
          "Unable to download this document."
        )
      );
    } finally {
      setActionId("");
    }
  };
  // !!!!! INSERTION END: DOWNLOAD DOCUMENT WITH TOAST NOTIFICATIONS !!!!!

  const handlePreviewKeyDown = (event, doc) => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      openDocument(doc);
    }
  };

  return (
    <main className="student-documents">
      <div className="common-card">
        <div className="panel-header">
          <div>
            <h3>My Documents</h3>
            <p>
              View and download your official issued documents and institute uploaded files.
            </p>
          </div>

          {activeTab === "uploaded" && uploadedLoaded && (
            <div className="student-documents__total">
              <strong>{documents.length}</strong>
              <span>Documents</span>
            </div>
          )}
        </div>

        <div
          className="student-documents__tabs"
          role="tablist"
          aria-label="Document categories"
        >
          <button
            type="button"
            role="tab"
            id="student-docs-tab-official"
            aria-selected={activeTab === "official"}
            aria-controls="student-docs-panel-official"
            className={`student-documents__tab ${
              activeTab === "official" ? "student-documents__tab--active" : ""
            }`}
            onClick={() => setActiveTab("official")}
          >
            <FiShield aria-hidden="true" />
            <span>Official Issued Documents</span>
          </button>

          <button
            type="button"
            role="tab"
            id="student-docs-tab-uploaded"
            aria-selected={activeTab === "uploaded"}
            aria-controls="student-docs-panel-uploaded"
            className={`student-documents__tab ${
              activeTab === "uploaded" ? "student-documents__tab--active" : ""
            }`}
            onClick={() => setActiveTab("uploaded")}
          >
            <FiFolder aria-hidden="true" />
            <span>Institute Uploaded Documents</span>
          </button>
        </div>

        <div className="cardbody">
          {activeTab === "official" && (
            <div
              role="tabpanel"
              id="student-docs-panel-official"
              aria-labelledby="student-docs-tab-official"
            >
              <OfficialDocumentsSection />
            </div>
          )}

          {activeTab === "uploaded" && (
            <div
              role="tabpanel"
              id="student-docs-panel-uploaded"
              aria-labelledby="student-docs-tab-uploaded"
            >
              {loading ? (
                <section className="student-documents__state">
                  <FiRefreshCw className="student-documents__spin" />
                  <h2>Loading your documents</h2>
                  <p>
                    Please wait while we retrieve your files.
                  </p>
                </section>
              ) : uploadedError ? (
                <section className="student-documents__state" role="alert">
                  <span className="student-documents__empty-icon">
                    <FiFolder />
                  </span>
                  <h2>Unable to load documents</h2>
                  <p>{uploadedError}</p>
                  <button
                    type="button"
                    className="themebtn"
                    onClick={() => loadDocuments(true)}
                    disabled={refreshing}
                  >
                    <FiRefreshCw
                      className={refreshing ? "student-documents__spin" : ""}
                    />
                    {refreshing ? "Refreshing..." : "Try Again"}
                  </button>
                </section>
              ) : documents.length === 0 ? (
                <section className="student-documents__state">
                  <span className="student-documents__empty-icon">
                    <FiFolder />
                  </span>

                  <h2>No documents available</h2>

                  <p>
                    Documents uploaded by your institute will appear
                    here. Please contact your institute administrator
                    if you expect to see a document.
                  </p>

                  <button
                    type="button"
                    className="themebtn"
                    onClick={() => loadDocuments(true)}
                    disabled={refreshing}
                  >
                    {refreshing ? (
                      <FiRefreshCw className="student-documents__spin" />
                    ) : (
                      <FiRefreshCw />
                    )}
                    {refreshing ? "Refreshing..." : "Refresh"}
                  </button>
                </section>
              ) : (
                <>
                  <div className="student-documents__uploaded-toolbar">
                    <button
                      type="button"
                      className="student-documents__refresh"
                      onClick={() => loadDocuments(true)}
                      disabled={refreshing}
                    >
                      <FiRefreshCw
                        className={refreshing ? "student-documents__spin" : ""}
                        aria-hidden="true"
                      />
                      <span>{refreshing ? "Refreshing..." : "Refresh"}</span>
                    </button>
                  </div>

                  <section className="student-documents__grid">
                    {documents.map((doc) => {
                      const id = getDocumentId(doc);
                      const pdf = isPdf(doc);
                      const image = isImage(doc);
                      const previewUrl = previews[id];

                      return (
                        <article
                          className="student-document-card"
                          key={id}
                        >
                          <div
                            className="student-document-card__preview"
                            role="button"
                            tabIndex={0}
                            onClick={() => openDocument(doc)}
                            onKeyDown={(event) =>
                              handlePreviewKeyDown(event, doc)
                            }
                            title={`Open ${doc.originalName || "document"}`}
                            aria-label={`Open ${
                              doc.originalName || "document"
                            }`}
                          >
                            {previewUrl && image ? (
                              <img
                                className="student-document-card__image"
                                src={previewUrl}
                                alt={
                                  doc.originalName || "Document preview"
                                }
                              />
                            ) : previewUrl && pdf ? (
                              <iframe
                                className="student-document-card__pdf"
                                src={`${previewUrl}#toolbar=0&navpanes=0&scrollbar=0`}
                                title={`${
                                  doc.originalName || "PDF"
                                } preview`}
                                tabIndex={-1}
                              />
                            ) : (
                              <div className="student-document-card__file-fallback">
                                {image ? (
                                  <FiImage />
                                ) : pdf ? (
                                  <FiFileText />
                                ) : (
                                  <FiFile />
                                )}

                                <strong>
                                  {getExtension(
                                    doc.originalName
                                  ).toUpperCase() || "FILE"}
                                </strong>

                                <span>
                                  {previewUrl === "" && (image || pdf)
                                    ? "Preview unavailable"
                                    : "Loading preview…"}
                                </span>
                              </div>
                            )}
                          </div>

                          <div className="student-document-card__footer">
                            <div className="student-document-card__details">
                              <h2 title={doc.originalName}>
                                {doc.originalName || "Untitled document"}
                              </h2>

                              <p>
                                {formatDate(doc.uploadedAt)}
                                <span>•</span>
                                {formatSize(doc.fileSize)}
                              </p>
                            </div>

                            <button
                              type="button"
                              className="student-document-card__download"
                              onClick={() => downloadDocument(doc)}
                              disabled={actionId === id}
                              aria-label={`Download ${doc.originalName}`}
                              title="Download document"
                            >
                              {actionId === id ? (
                                <FiRefreshCw className="student-documents__spin" />
                              ) : (
                                <FiDownload />
                              )}
                            </button>
                          </div>
                        </article>
                      );
                    })}
                  </section>
                </>
              )}
            </div>
          )}
        </div>
      </div>
    </main>
  );
}
