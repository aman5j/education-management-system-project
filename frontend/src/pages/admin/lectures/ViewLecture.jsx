import { useEffect, useState } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router-dom";
import {
  FiArchive,
  FiArrowLeft,
  FiEdit2,
  FiFilm,
  FiPlayCircle,
  FiRefreshCw,
  FiRotateCcw,
  FiTrash2,
  FiUpload,
} from "react-icons/fi";

import Breadcrumb from "../../../common/Breadcrumb";
import { useAuth } from "../../../context/AuthContext";
import {
  archiveLecture,
  deleteLecture,
  enqueueLectureTranscode,
  getLectureById,
  getLectureTranscodeStatus,
  publishLecture,
  unpublishLecture,
} from "../../../services/lectureService";
import {
  canArchiveLecture,
  canDeleteLecture,
  canEditLecture,
  canPublishLecture,
  canUnpublishLecture,
  formatBatchAudience,
  formatBytes,
  formatDuration,
  formatLectureDate,
  getLectureBasePath,
} from "../../../utils/lectureUtils";
import notification, {
  getApiErrorMessage,
} from "../../../utils/notification";

import "./Lectures.css";

const statusBadge = (status) => {
  if (status === "Published") return "lec-badge lec-badge-published";
  if (status === "Archived") return "lec-badge lec-badge-archived";
  return "lec-badge lec-badge-draft";
};

const mediaBadge = (mediaStatus) => {
  if (mediaStatus === "active") return "lec-badge lec-badge-active";
  if (mediaStatus === "missing" || mediaStatus === "trashed") {
    return "lec-badge lec-badge-missing";
  }
  return "lec-badge lec-badge-unverified";
};

const formatUser = (userRef) => {
  if (!userRef) return "—";
  if (typeof userRef === "object") {
    if (userRef.name && userRef.email) {
      return `${userRef.name} (${userRef.email})`;
    }
    return userRef.name || userRef.email || userRef.id || "—";
  }
  return String(userRef);
};

const ViewLecture = () => {
  const { id } = useParams();
  const { user } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const basePath = getLectureBasePath(location.pathname);

  const [lecture, setLecture] = useState(null);
  const [transcodeStatus, setTranscodeStatus] = useState(null);
  const [transcodeBusy, setTranscodeBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let active = true;

    const load = async () => {
      try {
        const doc = await getLectureById(id);
        if (!active) return;
        setLecture(doc);
        setError("");
        getLectureTranscodeStatus(id)
          .then((statusDoc) => {
            if (active && statusDoc) setTranscodeStatus(statusDoc);
          })
          .catch(() => {});
      } catch (err) {
        if (!active) return;
        setError(getApiErrorMessage(err));
      } finally {
        if (active) setLoading(false);
      }
    };

    load();
    return () => {
      active = false;
    };
  }, [id]);

  const handleLifecycle = async (action) => {
    if (!lecture || busy) return;

    const configs = {
      publish: {
        title: "Publish lecture?",
        text: `"${lecture.title}" will be re-verified against Google Drive and marked Published.`,
        confirmText: "Publish",
        icon: "question",
        confirmButtonColor: "#16a34a",
        fn: () => publishLecture(lecture.id),
        success: "Lecture published successfully.",
      },
      unpublish: {
        title: "Unpublish lecture?",
        text: `"${lecture.title}" will return to Draft. Its video link stays intact.`,
        confirmText: "Unpublish",
        icon: "warning",
        confirmButtonColor: "#d97706",
        fn: () => unpublishLecture(lecture.id),
        success: "Lecture moved back to Draft.",
      },
      archive: {
        title: "Archive lecture?",
        text: `"${lecture.title}" will be archived and become read-only.`,
        confirmText: "Archive",
        icon: "warning",
        confirmButtonColor: "#475569",
        fn: () => archiveLecture(lecture.id),
        success: "Lecture archived successfully.",
      },
      delete: {
        title: "Delete draft lecture?",
        text: `Are you sure you want to delete "${lecture.title}"? The Google Drive video file will NOT be deleted.`,
        confirmText: "Delete Draft",
        icon: "warning",
        confirmButtonColor: "#dc2626",
        fn: () => deleteLecture(lecture.id),
        success: "Draft lecture deleted. The Drive video file was preserved.",
      },
    };

    const cfg = configs[action];
    if (!cfg) return;

    const confirmed = await notification.confirm({
      title: cfg.title,
      text: cfg.text,
      confirmText: cfg.confirmText,
      cancelText: "Cancel",
      icon: cfg.icon,
      confirmButtonColor: cfg.confirmButtonColor,
    });

    if (!confirmed) return;

    setBusy(true);
    try {
      const updated = await cfg.fn();
      notification.success(cfg.success);

      if (action === "delete") {
        navigate(basePath, { replace: true });
      } else {
        setLecture(updated);
      }
    } catch (err) {
      notification.error(getApiErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const handleQueueTranscode = async () => {
    if (!lecture || transcodeBusy) return;
    setTranscodeBusy(true);
    try {
      const result = await enqueueLectureTranscode(lecture.id);
      if (result) setTranscodeStatus(result);
      notification.success(
        result?.alreadyQueued
          ? "Adaptive HLS transcoding is already queued."
          : "Adaptive HLS transcoding job queued."
      );
    } catch (err) {
      notification.error(getApiErrorMessage(err));
    } finally {
      setTranscodeBusy(false);
    }
  };

  return (
    <div className="lec-page">
      <Breadcrumb currentPage={lecture?.title || "Lecture Details"} />

      <header className="lec-header">
        <div className="lec-title-group">
          <span className="lec-header-icon" aria-hidden="true">
            <FiPlayCircle />
          </span>
          <div>
            <h1>{lecture?.title || "Lecture Details"}</h1>
            {lecture && (
              <div className="lec-actions-row" style={{ marginTop: 6 }}>
                <span className={statusBadge(lecture.status)}>
                  {lecture.status}
                </span>
                <span className={mediaBadge(lecture.mediaStatus)}>
                  Media: {lecture.mediaStatus}
                </span>
              </div>
            )}
          </div>
        </div>

        <div className="lec-header-actions">
          <Link to={basePath} className="lec-btn lec-btn-secondary">
            <FiArrowLeft aria-hidden="true" />
            Back to Library
          </Link>

          {lecture && canEditLecture(lecture, user) && (
            <Link
              to={`${basePath}/${lecture.id}/edit`}
              className="lec-btn lec-btn-primary"
            >
              <FiEdit2 aria-hidden="true" />
              Edit
            </Link>
          )}

          {lecture && canPublishLecture(lecture, user) && (
            <button
              type="button"
              className="lec-btn lec-btn-success"
              onClick={() => handleLifecycle("publish")}
              disabled={busy}
            >
              <FiUpload aria-hidden="true" />
              Publish
            </button>
          )}

          {lecture && canUnpublishLecture(lecture, user) && (
            <button
              type="button"
              className="lec-btn lec-btn-warning"
              onClick={() => handleLifecycle("unpublish")}
              disabled={busy}
            >
              <FiRotateCcw aria-hidden="true" />
              Unpublish
            </button>
          )}

          {lecture && canArchiveLecture(lecture, user) && (
            <button
              type="button"
              className="lec-btn lec-btn-secondary"
              onClick={() => handleLifecycle("archive")}
              disabled={busy}
            >
              <FiArchive aria-hidden="true" />
              Archive
            </button>
          )}

          {lecture && canDeleteLecture(lecture, user) && (
            <button
              type="button"
              className="lec-btn lec-btn-danger"
              onClick={() => handleLifecycle("delete")}
              disabled={busy}
            >
              <FiTrash2 aria-hidden="true" />
              Delete Draft
            </button>
          )}
        </div>
      </header>

      {loading ? (
        <section className="lec-card">
          <div className="lec-state" role="status">
            <FiRefreshCw size={24} className="lec-spin" aria-hidden="true" />
            <p>Loading lecture details...</p>
          </div>
        </section>
      ) : error || !lecture ? (
        <section className="lec-card">
          <div className="lec-state" role="alert">
            <h3>Could not load lecture</h3>
            <p>{error || "Lecture not found."}</p>
            <Link to={basePath} className="lec-btn lec-btn-secondary">
              Return to Library
            </Link>
          </div>
        </section>
      ) : (
        <>
          <section className="lec-card">
            <div className="lec-card-header">
              <h2>Lecture &amp; Academic Details</h2>
            </div>

            <div className="lec-card-body">
              <div className="lec-detail-grid">
                <div className="lec-detail-item">
                  <span className="lec-detail-label">Course</span>
                  <span className="lec-detail-value">
                    {lecture.course?.title || "—"}
                  </span>
                </div>

                <div className="lec-detail-item">
                  <span className="lec-detail-label">Subject</span>
                  <span className="lec-detail-value">
                    {lecture.subject
                      ? `${lecture.subject.name}${
                          lecture.subject.code
                            ? ` (${lecture.subject.code})`
                            : ""
                        }`
                      : "General Course"}
                  </span>
                </div>

                <div className="lec-detail-item">
                  <span className="lec-detail-label">Batch Audience</span>
                  <span className="lec-detail-value">
                    {formatBatchAudience(lecture.batches)}
                  </span>
                </div>

                <div className="lec-detail-item">
                  <span className="lec-detail-label">Chapter</span>
                  <span className="lec-detail-value">
                    {lecture.chapterTitle || "—"}
                  </span>
                </div>

                <div className="lec-detail-item">
                  <span className="lec-detail-label">Display Order</span>
                  <span className="lec-detail-value">
                    {lecture.displayOrder ?? 0}
                  </span>
                </div>

                <div className="lec-detail-item">
                  <span className="lec-detail-label">Duration</span>
                  <span className="lec-detail-value">
                    {formatDuration(lecture.durationSeconds)}
                  </span>
                </div>

                <div className="lec-detail-item full">
                  <span className="lec-detail-label">Description</span>
                  <span className="lec-detail-value multiline">
                    {lecture.description || "No description provided."}
                  </span>
                </div>
              </div>
            </div>
          </section>

          <section className="lec-card">
            <div className="lec-card-header">
              <div>
                <h2>
                  <FiFilm
                    aria-hidden="true"
                    style={{ marginRight: 6, verticalAlign: "text-bottom" }}
                  />
                  Verified Video Metadata
                </h2>
                <p>
                  Private institute Google Drive asset metadata. No public
                  download or streaming URL is exposed in Phase 5.
                </p>
              </div>
            </div>

            <div className="lec-card-body">
              <div className="lec-detail-grid">
                <div className="lec-detail-item">
                  <span className="lec-detail-label">Original Filename</span>
                  <span className="lec-detail-value">
                    {lecture.videoMeta?.originalFileName || "—"}
                  </span>
                </div>

                <div className="lec-detail-item">
                  <span className="lec-detail-label">MIME Type</span>
                  <span className="lec-detail-value">
                    {lecture.videoMeta?.mimeType || "—"}
                  </span>
                </div>

                <div className="lec-detail-item">
                  <span className="lec-detail-label">File Size</span>
                  <span className="lec-detail-value">
                    {formatBytes(lecture.videoMeta?.sizeBytes)}
                  </span>
                </div>

                <div className="lec-detail-item">
                  <span className="lec-detail-label">Source Type</span>
                  <span className="lec-detail-value">
                    {lecture.driveSourceType || "—"}
                  </span>
                </div>

                <div className="lec-detail-item">
                  <span className="lec-detail-label">Google Drive File ID</span>
                  <span className="lec-detail-value">
                    {lecture.driveFileId || "—"}
                  </span>
                </div>

                <div className="lec-detail-item">
                  <span className="lec-detail-label">Last Verified</span>
                  <span className="lec-detail-value">
                    {formatLectureDate(lecture.videoMeta?.lastVerifiedAt)}
                  </span>
                </div>
              </div>
            </div>
          </section>

          <section className="lec-card">
            <div className="lec-card-header">
              <h2>Adaptive Video Qualities (HLS)</h2>
              {transcodeStatus?.storageConfigured &&
                lecture.status !== "Archived" &&
                canEditLecture(lecture, user) && (
                  <button
                    type="button"
                    className="lec-btn lec-btn-secondary"
                    onClick={handleQueueTranscode}
                    disabled={
                      transcodeBusy ||
                      transcodeStatus.status === "queued" ||
                      transcodeStatus.status === "processing"
                    }
                  >
                    <FiRefreshCw
                      className={transcodeBusy ? "lec-spin" : ""}
                      aria-hidden="true"
                    />
                    {transcodeStatus.status === "failed"
                      ? "Retry HLS Processing"
                      : transcodeStatus.status === "ready"
                        ? "Reprocess HLS"
                        : "Generate HLS Qualities"}
                  </button>
                )}
            </div>

            <div className="lec-card-body">
              <div className="lec-detail-grid">
                <div className="lec-detail-item">
                  <span className="lec-detail-label">Processing Status</span>
                  <span className="lec-detail-value">
                    {transcodeStatus?.status || "not_started"}
                  </span>
                </div>

                <div className="lec-detail-item">
                  <span className="lec-detail-label">Private HLS Storage</span>
                  <span className="lec-detail-value">
                    {transcodeStatus?.storageConfigured
                      ? "Configured"
                      : "Not configured (using secure original MP4)"}
                  </span>
                </div>

                <div className="lec-detail-item">
                  <span className="lec-detail-label">Source Resolution</span>
                  <span className="lec-detail-value">
                    {transcodeStatus?.sourceWidth && transcodeStatus?.sourceHeight
                      ? `${transcodeStatus.sourceWidth}×${transcodeStatus.sourceHeight}`
                      : "—"}
                  </span>
                </div>

                <div className="lec-detail-item">
                  <span className="lec-detail-label">Available Qualities</span>
                  <span className="lec-detail-value">
                    {transcodeStatus?.availableRenditions?.length
                      ? transcodeStatus.availableRenditions
                          .map((r) => r.label)
                          .join(", ")
                      : "Original source only"}
                  </span>
                </div>

                {transcodeStatus?.readyAt && (
                  <div className="lec-detail-item">
                    <span className="lec-detail-label">HLS Ready At</span>
                    <span className="lec-detail-value">
                      {formatLectureDate(transcodeStatus.readyAt)}
                    </span>
                  </div>
                )}

                {transcodeStatus?.errorMessage && (
                  <div className="lec-detail-item full">
                    <span className="lec-detail-label">Last Processing Note</span>
                    <span className="lec-detail-value">
                      {transcodeStatus.errorMessage}
                    </span>
                  </div>
                )}
              </div>
            </div>
          </section>

          <section className="lec-card">
            <div className="lec-card-header">
              <h2>Audit &amp; Lifecycle History</h2>
            </div>

            <div className="lec-card-body">
              <div className="lec-detail-grid">
                <div className="lec-detail-item">
                  <span className="lec-detail-label">Created By</span>
                  <span className="lec-detail-value">
                    {formatUser(lecture.createdBy)}
                  </span>
                </div>

                <div className="lec-detail-item">
                  <span className="lec-detail-label">Created Date</span>
                  <span className="lec-detail-value">
                    {formatLectureDate(lecture.createdAt)}
                  </span>
                </div>

                <div className="lec-detail-item">
                  <span className="lec-detail-label">Last Updated</span>
                  <span className="lec-detail-value">
                    {formatLectureDate(lecture.updatedAt)}
                  </span>
                </div>

                <div className="lec-detail-item">
                  <span className="lec-detail-label">Published Date</span>
                  <span className="lec-detail-value">
                    {formatLectureDate(lecture.publishedAt)}
                  </span>
                </div>

                {lecture.archivedAt && (
                  <div className="lec-detail-item">
                    <span className="lec-detail-label">Archived Date</span>
                    <span className="lec-detail-value">
                      {formatLectureDate(lecture.archivedAt)}
                    </span>
                  </div>
                )}
              </div>
            </div>
          </section>
        </>
      )}
    </div>
  );
};

export default ViewLecture;
