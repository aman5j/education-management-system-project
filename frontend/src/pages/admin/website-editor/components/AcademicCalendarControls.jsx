import { useCallback, useEffect, useRef, useState } from "react";

import {
  FiCalendar,
  FiUpload,
  FiEye,
  FiTrash2,
  FiRefreshCw,
  FiFileText,
  FiDownload,
  FiX,
  FiImage,
} from "react-icons/fi";

import websiteEditorService from "../../../../services/websiteEditorService";

import notification, {
  getApiErrorMessage,
} from "../../../../utils/notification";

import "./AcademicCalendarControls.css";

const MAX_FILE_SIZE = 10 * 1024 * 1024;

const ALLOWED_TYPES = [
  "application/pdf",
  "image/jpeg",
  "image/png",
  "image/webp",
];

const formatFileSize = (bytes) => {
  if (!bytes) return "0 KB";
  return `${(bytes / 1024 / 1024).toFixed(2)} MB`;
};

const formatDate = (value) => {
  if (!value) return "Not available";

  const date = new Date(value);

  return Number.isNaN(date.getTime())
    ? "Not available"
    : date.toLocaleString();
};

const isImage = (contentType) =>
  typeof contentType === "string" &&
  contentType.startsWith("image/");

const getFileTypeLabel = (contentType) => {
  if (contentType === "application/pdf") return "PDF";
  if (contentType === "image/jpeg") return "JPEG Image";
  if (contentType === "image/png") return "PNG Image";
  if (contentType === "image/webp") return "WEBP Image";
  return "File";
};

export default function AcademicCalendarControls() {
  const fileInputRef = useRef(null);
  const previewUrlRef = useRef("");

  const [calendar, setCalendar] = useState(null);
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [previewing, setPreviewing] = useState(false);
  const [previewUrl, setPreviewUrl] = useState("");

  const hasCalendar = calendar?.available === true;
  const busy = uploading || deleting || previewing;

  const clearPreview = useCallback(() => {
    if (previewUrlRef.current) {
      URL.revokeObjectURL(previewUrlRef.current);
      previewUrlRef.current = "";
    }

    setPreviewUrl("");
  }, []);

  useEffect(() => {
    return () => {
      if (previewUrlRef.current) {
        URL.revokeObjectURL(previewUrlRef.current);
      }
    };
  }, []);

  const loadCalendar = useCallback(async () => {
    setLoading(true);

    try {
      const data =
        await websiteEditorService.getWebsiteAcademicCalendar();

      setCalendar(data || null);
    } catch (error) {
      notification.error(
        getApiErrorMessage(error) ||
          "Unable to load Academic Calendar."
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadCalendar();
  }, [loadCalendar]);

  const handleFileSelection = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = "";

    if (!file) return;

    if (!ALLOWED_TYPES.includes(file.type)) {
      notification.warning(
        "Please select a PDF, JPG, JPEG, PNG or WEBP file."
      );
      return;
    }

    if (file.size > MAX_FILE_SIZE) {
      notification.warning(
        "Academic Calendar file cannot exceed 10 MB."
      );
      return;
    }

    if (!file.size) {
      notification.warning("The selected file is empty.");
      return;
    }

    const confirmed = await notification.confirm({
      title: hasCalendar
        ? "Replace Academic Calendar?"
        : "Upload Academic Calendar?",
      text: hasCalendar
        ? "The existing Academic Calendar will be replaced with this file."
        : "The selected file will become your institute's Academic Calendar.",
      icon: "question",
      confirmText: hasCalendar ? "Replace File" : "Upload File",
      cancelText: "Cancel",
    });

    if (!confirmed) return;

    setUploading(true);

    try {
      const data =
        await websiteEditorService.uploadWebsiteAcademicCalendar(file);

      setCalendar(data);
      clearPreview();

      notification.success(
        hasCalendar
          ? "Academic Calendar replaced successfully."
          : "Academic Calendar uploaded successfully."
      );
    } catch (error) {
      notification.error(
        getApiErrorMessage(error) ||
          "Unable to upload Academic Calendar."
      );
    } finally {
      setUploading(false);
    }
  };

  const handlePreview = async () => {
    setPreviewing(true);

    try {
      clearPreview();

      const blob =
        await websiteEditorService.getWebsiteAcademicCalendarPdf();

      if (!blob || !blob.size) {
        throw new Error("Academic Calendar file is empty.");
      }

      const contentType =
        blob.type || calendar?.contentType || "";

      if (!ALLOWED_TYPES.includes(contentType)) {
        throw new Error("Invalid Academic Calendar file response.");
      }

      const previewBlob = new Blob([blob], { type: contentType });
      const objectUrl = URL.createObjectURL(previewBlob);

      previewUrlRef.current = objectUrl;
      setPreviewUrl(objectUrl);
    } catch (error) {
      notification.error(
        getApiErrorMessage(error) ||
          "Unable to preview Academic Calendar."
      );
    } finally {
      setPreviewing(false);
    }
  };

  const handleDownload = () => {
    if (!previewUrl) return;

    const link = document.createElement("a");

    link.href = previewUrl;
    link.download = calendar?.fileName || "academic-calendar";

    document.body.appendChild(link);
    link.click();
    link.remove();
  };

  const handleDelete = async () => {
    const confirmed = await notification.confirm({
      title: "Delete Academic Calendar?",
      text:
        "This will permanently remove the current Academic Calendar file from your institute.",
      icon: "warning",
      confirmText: "Delete Calendar",
      cancelText: "Cancel",
      confirmButtonColor: "#dc2626",
    });

    if (!confirmed) return;

    setDeleting(true);

    try {
      await websiteEditorService.deleteWebsiteAcademicCalendar();

      clearPreview();
      setCalendar({ available: false });

      notification.success(
        "Academic Calendar deleted successfully."
      );
    } catch (error) {
      notification.error(
        getApiErrorMessage(error) ||
          "Unable to delete Academic Calendar."
      );
    } finally {
      setDeleting(false);
    }
  };

  if (loading) {
    return (
      <div className="we-academic-calendar-loading">
        <FiRefreshCw className="we-academic-calendar-spin" />
        <span>Loading Academic Calendar...</span>
      </div>
    );
  }

  return (
    <div className="we-academic-calendar">
      <div className="we-academic-calendar-intro">
        <div className="we-academic-calendar-icon">
          <FiCalendar />
        </div>

        <div>
          <h3>Academic Calendar</h3>
          <p>
            Upload and manage your institute's academic
            calendar as a PDF or image.
          </p>
        </div>
      </div>

      <div className="we-academic-calendar-card">
        <div className="we-academic-calendar-card-header">
          <div>
            <h4>Calendar Document</h4>
            <p>One current file per institute.</p>
          </div>

          {hasCalendar && (
            <span className="we-academic-calendar-status">
              Available
            </span>
          )}
        </div>

        {hasCalendar ? (
          <>
            <div className="we-academic-calendar-file">
              <div className="we-academic-calendar-file-icon">
                {isImage(calendar.contentType) ? (
                  <FiImage />
                ) : (
                  <FiFileText />
                )}
              </div>

              <div className="we-academic-calendar-file-info">
                <strong title={calendar.fileName}>
                  {calendar.fileName}
                </strong>

                <span>
                  {getFileTypeLabel(calendar.contentType)} ·{" "}
                  {formatFileSize(calendar.fileSizeBytes)}
                </span>
              </div>
            </div>

            <div className="we-academic-calendar-details">
              <div>
                <span>Last updated</span>
                <strong>{formatDate(calendar.updatedAt)}</strong>
              </div>

              <div>
                <span>Maximum file size</span>
                <strong>10 MB</strong>
              </div>
            </div>

            <div className="we-academic-calendar-actions">
              <button
                type="button"
                className="we-academic-calendar-primary"
                onClick={handlePreview}
                disabled={busy}
              >
                {previewing ? (
                  <FiRefreshCw className="we-academic-calendar-spin" />
                ) : (
                  <FiEye />
                )}
                Preview
              </button>

              <button
                type="button"
                className="we-academic-calendar-secondary"
                onClick={() => fileInputRef.current?.click()}
                disabled={busy}
              >
                <FiUpload />
                Replace File
              </button>

              <button
                type="button"
                className="we-academic-calendar-delete"
                onClick={handleDelete}
                disabled={busy}
              >
                {deleting ? (
                  <FiRefreshCw className="we-academic-calendar-spin" />
                ) : (
                  <FiTrash2 />
                )}
                Delete
              </button>
            </div>
          </>
        ) : (
          <div className="we-academic-calendar-empty">
            <FiFileText />

            <h4>No Academic Calendar Uploaded</h4>

            <p>
              Upload your institute's academic calendar in
              PDF, JPG, PNG or WEBP format.
            </p>

            <button
              type="button"
              className="we-academic-calendar-primary"
              onClick={() => fileInputRef.current?.click()}
              disabled={busy}
            >
              <FiUpload />
              Upload Academic Calendar
            </button>
          </div>
        )}

        <input
          ref={fileInputRef}
          type="file"
          accept=".pdf,.jpg,.jpeg,.png,.webp,application/pdf,image/jpeg,image/png,image/webp"
          onChange={handleFileSelection}
          disabled={busy}
          hidden
        />
      </div>

      <div className="we-academic-calendar-note">
        <FiFileText />

        <p>
          Supported formats: PDF, JPG, JPEG, PNG and WEBP.
          Maximum size: 10 MB. Uploading a new file replaces
          the existing Academic Calendar.
        </p>
      </div>

      {previewUrl && (
        <div
          className="we-academic-calendar-modal"
          role="dialog"
          aria-modal="true"
          aria-label="Academic Calendar preview"
        >
          <div className="we-academic-calendar-modal-content">
            <div className="we-academic-calendar-modal-header">
              <div>
                {isImage(calendar?.contentType) ? (
                  <FiImage />
                ) : (
                  <FiFileText />
                )}

                <strong>
                  {calendar?.fileName || "Academic Calendar"}
                </strong>
              </div>

              <div>
                <button
                  type="button"
                  onClick={handleDownload}
                  title="Download file"
                  aria-label="Download file"
                >
                  <FiDownload />
                </button>

                <button
                  type="button"
                  onClick={clearPreview}
                  title="Close preview"
                  aria-label="Close preview"
                >
                  <FiX />
                </button>
              </div>
            </div>

            {isImage(calendar?.contentType) ? (
              <div className="we-academic-calendar-image-preview">
                <img
                  src={previewUrl}
                  alt="Academic Calendar preview"
                />
              </div>
            ) : (
              <iframe
                className="we-academic-calendar-pdf-frame"
                src={previewUrl}
                title="Academic Calendar PDF"
              />
            )}
          </div>
        </div>
      )}
    </div>
  );
}