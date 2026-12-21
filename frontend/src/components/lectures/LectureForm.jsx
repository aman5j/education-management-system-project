import { useCallback, useEffect, useState } from "react";
import {
  FiAlertTriangle,
  FiCheckCircle,
  FiFilm,
  FiLock,
  FiRefreshCw,
  FiSave,
} from "react-icons/fi";

import { getCourse, getCourses } from "../../services/courseService";
import { getSubjects } from "../../services/subjectService";
import { getBatches } from "../../services/batchService";
import {
  getGoogleDriveFolderStatus,
  listGoogleDriveFiles,
} from "../../services/googleDriveService";
import {
  extractApiArray,
  formatBytes,
  getEntityId,
  validateLectureForm,
} from "../../utils/lectureUtils";
import { getApiErrorMessage } from "../../utils/notification";

const EMPTY_FORM = {
  title: "",
  description: "",
  chapterTitle: "",
  displayOrder: 0,
  durationSeconds: "",
  course_id: "",
  subject_id: "",
  batch_ids: [],
  driveFileId: "",
  driveSourceType: "library",
  uploadRecordId: "",
  importRecordId: "",
};

const LectureForm = ({
  mode = "create",
  initialLecture = null,
  isAdmin = false,
  submitting = false,
  onSubmit,
  onCancel,
}) => {
  const isEdit = mode === "edit";
  const isPublished = isEdit && initialLecture?.status === "Published";
  const isArchived = isEdit && initialLecture?.status === "Archived";
  const lockCoreFields = isPublished || isArchived;

  const [form, setForm] = useState(() =>
    initialLecture
      ? {
          title: initialLecture.title || "",
          description: initialLecture.description || "",
          chapterTitle: initialLecture.chapterTitle || "",
          displayOrder: initialLecture.displayOrder ?? 0,
          durationSeconds:
            initialLecture.durationSeconds === null ||
            initialLecture.durationSeconds === undefined
              ? ""
              : initialLecture.durationSeconds,
          course_id: getEntityId(initialLecture.course),
          subject_id: getEntityId(initialLecture.subject),
          batch_ids: Array.isArray(initialLecture.batches)
            ? initialLecture.batches.map(getEntityId).filter(Boolean)
            : [],
          driveFileId: initialLecture.driveFileId || "",
          driveSourceType: initialLecture.driveSourceType || "library",
          uploadRecordId: initialLecture.uploadRecordId || "",
          importRecordId: initialLecture.importRecordId || "",
        }
      : { ...EMPTY_FORM }
  );

  const [errors, setErrors] = useState({});
  const [courses, setCourses] = useState([]);
  const [subjects, setSubjects] = useState([]);
  const [batches, setBatches] = useState([]);
  const [loadingCourses, setLoadingCourses] = useState(true);
  const [loadingRelations, setLoadingRelations] = useState(false);

  const [driveFiles, setDriveFiles] = useState([]);
  const [driveNextPageToken, setDriveNextPageToken] = useState("");
  const [driveReady, setDriveReady] = useState(false);
  const [driveError, setDriveError] = useState("");
  const [loadingDrive, setLoadingDrive] = useState(false);
  const [selectedVideoMeta, setSelectedVideoMeta] = useState(
    initialLecture?.videoMeta?.originalFileName
      ? {
          id: initialLecture.driveFileId,
          name: initialLecture.videoMeta.originalFileName,
          mimeType: initialLecture.videoMeta.mimeType,
          size: initialLecture.videoMeta.sizeBytes,
        }
      : null
  );

  // Load courses once.
  useEffect(() => {
    let active = true;

    const load = async () => {
      try {
        const res = await getCourses({ page: 1, limit: 200 });
        if (!active) return;
        setCourses(extractApiArray(res, "courses"));
      } catch {
        if (!active) return;
        setCourses([]);
      } finally {
        if (active) setLoadingCourses(false);
      }
    };

    load();
    return () => {
      active = false;
    };
  }, []);

  // Load subjects and batches linked to the selected course.
  useEffect(() => {
    if (!form.course_id) {
      return undefined;
    }

    let active = true;

    const loadRelations = async () => {
      setLoadingRelations(true);
      try {
        const [courseRes, batchRes] = await Promise.all([
          getCourse(form.course_id),
          getBatches({ page: 1, limit: 200, course_id: form.course_id }),
        ]);

        if (!active) return;

        const root = courseRes?.data?.data ?? courseRes?.data ?? {};
        const courseDoc = root.course || root;
        const linkedSubjects = Array.isArray(courseDoc?.subjects)
          ? courseDoc.subjects
          : [];

        let resolvedSubjects = linkedSubjects.filter(
          (item) => item && typeof item === "object" && item.status !== "Inactive"
        );

        if (
          linkedSubjects.length > 0 &&
          linkedSubjects.some((item) => typeof item !== "object")
        ) {
          const subjectRes = await getSubjects({
            page: 1,
            limit: 200,
            status: "Active",
          });
          if (!active) return;
          const allSubjects = extractApiArray(subjectRes, "subjects");
          const linkedIds = new Set(linkedSubjects.map(getEntityId));
          resolvedSubjects = allSubjects.filter((s) =>
            linkedIds.has(getEntityId(s))
          );
        }

        const resolvedBatches = extractApiArray(batchRes, "batches");

        setSubjects(resolvedSubjects);
        setBatches(resolvedBatches);
      } catch {
        if (!active) return;
        setSubjects([]);
        setBatches([]);
      } finally {
        if (active) setLoadingRelations(false);
      }
    };

    loadRelations();
    return () => {
      active = false;
    };
  }, [form.course_id]);

  // Load Google Drive Lecture Library files (admin-only API).
  const fetchDriveFiles = useCallback(
    async ({ pageToken = "", append = false } = {}) => {
      if (!isAdmin) return;

      setLoadingDrive(true);
      setDriveError("");

      try {
        const status = await getGoogleDriveFolderStatus();
        if (
          !status?.connected ||
          status?.folderProvisioningStatus !== "ready"
        ) {
          setDriveReady(false);
          setDriveFiles([]);
          setDriveNextPageToken("");
          setDriveError(
            "Google Drive Lecture Library is not connected or provisioned yet. Configure it under Administration → Integrations → Google Drive Integration."
          );
          return;
        }

        setDriveReady(true);
        const list = await listGoogleDriveFiles({ pageSize: 25, pageToken });
        setDriveFiles((prev) =>
          append ? [...prev, ...list.files] : list.files
        );
        setDriveNextPageToken(list.nextPageToken || "");
      } catch (err) {
        setDriveError(getApiErrorMessage(err));
      } finally {
        setLoadingDrive(false);
      }
    },
    [isAdmin]
  );

  useEffect(() => {
    if (!isAdmin || lockCoreFields) {
      return undefined;
    }

    let active = true;

    const loadInitialDrive = async () => {
      setLoadingDrive(true);
      try {
        const status = await getGoogleDriveFolderStatus();
        if (!active) return;

        if (
          !status?.connected ||
          status?.folderProvisioningStatus !== "ready"
        ) {
          setDriveReady(false);
          setDriveFiles([]);
          setDriveError(
            "Google Drive Lecture Library is not connected or provisioned yet. Configure it under Administration → Integrations → Google Drive Integration."
          );
          return;
        }

        setDriveReady(true);
        const list = await listGoogleDriveFiles({ pageSize: 25 });
        if (!active) return;
        setDriveFiles(list.files);
        setDriveNextPageToken(list.nextPageToken || "");
        setDriveError("");
      } catch (err) {
        if (!active) return;
        setDriveError(getApiErrorMessage(err));
      } finally {
        if (active) setLoadingDrive(false);
      }
    };

    loadInitialDrive();
    return () => {
      active = false;
    };
  }, [isAdmin, lockCoreFields]);

  const handleFieldChange = (event) => {
    const { name, value } = event.target;
    setForm((prev) => ({ ...prev, [name]: value }));
    setErrors((prev) => ({ ...prev, [name]: "" }));
  };

  const handleCourseChange = (event) => {
    const nextCourseId = event.target.value;
    setSubjects([]);
    setBatches([]);
    setForm((prev) => ({
      ...prev,
      course_id: nextCourseId,
      subject_id: "",
      batch_ids: [],
    }));
    setErrors((prev) => ({
      ...prev,
      course_id: "",
      subject_id: "",
      batch_ids: "",
    }));
  };

  const handleToggleBatch = (batchId) => {
    if (lockCoreFields) return;
    setForm((prev) => {
      const exists = prev.batch_ids.includes(batchId);
      return {
        ...prev,
        batch_ids: exists
          ? prev.batch_ids.filter((id) => id !== batchId)
          : [...prev.batch_ids, batchId],
      };
    });
  };

  const handleSelectDriveVideo = (file) => {
    if (lockCoreFields || !file?.isSupportedVideo) return;

    setForm((prev) => ({
      ...prev,
      driveFileId: file.id,
      driveSourceType: "library",
      uploadRecordId: "",
      importRecordId: "",
    }));
    setSelectedVideoMeta({
      id: file.id,
      name: file.name,
      mimeType: file.mimeType,
      size: file.size,
    });
    setErrors((prev) => ({ ...prev, driveFileId: "" }));
  };

  const handleSubmit = (event) => {
    event.preventDefault();
    if (submitting || isArchived) return;

    const validationErrors = validateLectureForm(form, { isPublished });
    if (Object.keys(validationErrors).length > 0) {
      setErrors(validationErrors);
      return;
    }

    onSubmit?.(form);
  };

  return (
    <form className="lec-form" onSubmit={handleSubmit} noValidate>
      {isArchived && (
        <div className="lec-banner lec-banner-warning" role="status">
          <FiLock aria-hidden="true" />
          <span>
            This lecture is archived and read-only. Archived lectures cannot be
            edited or restored.
          </span>
        </div>
      )}

      {isPublished && (
        <div className="lec-banner lec-banner-info" role="status">
          <FiAlertTriangle aria-hidden="true" />
          <span>
            This lecture is currently Published. You can update its title,
            description, chapter, display order, and duration. Unpublish it
            first to change the course, subject, batches, or linked Google
            Drive video.
          </span>
        </div>
      )}

      {/* A. Lecture Information */}
      <section className="lec-card">
        <div className="lec-card-header">
          <div>
            <h2>Lecture Information</h2>
            <p>Core details displayed inside the EMS Lecture Library.</p>
          </div>
        </div>

        <div className="lec-card-body">
          <div className="lec-form-grid">
            <div className="lec-field lec-field-full">
              <label htmlFor="lecture-title">Lecture Title *</label>
              <input
                id="lecture-title"
                name="title"
                type="text"
                className={`lec-input ${errors.title ? "lec-input-error" : ""}`}
                value={form.title}
                onChange={handleFieldChange}
                placeholder="e.g., Chapter 1 — Introduction to React"
                maxLength={200}
                disabled={submitting || isArchived}
                required
              />
              {errors.title && (
                <span className="lec-error-text">{errors.title}</span>
              )}
            </div>

            <div className="lec-field lec-field-full">
              <label htmlFor="lecture-description">Description</label>
              <textarea
                id="lecture-description"
                name="description"
                className={`lec-textarea ${errors.description ? "lec-input-error" : ""}`}
                value={form.description}
                onChange={handleFieldChange}
                placeholder="Optional summary of topics covered in this lecture."
                maxLength={5000}
                disabled={submitting || isArchived}
              />
              {errors.description && (
                <span className="lec-error-text">{errors.description}</span>
              )}
            </div>

            <div className="lec-field">
              <label htmlFor="lecture-chapter">Chapter Title</label>
              <input
                id="lecture-chapter"
                name="chapterTitle"
                type="text"
                className={`lec-input ${errors.chapterTitle ? "lec-input-error" : ""}`}
                value={form.chapterTitle}
                onChange={handleFieldChange}
                placeholder="e.g., Module 1: Fundamentals"
                maxLength={150}
                disabled={submitting || isArchived}
              />
              {errors.chapterTitle && (
                <span className="lec-error-text">{errors.chapterTitle}</span>
              )}
            </div>

            <div className="lec-field">
              <label htmlFor="lecture-order">Display Order</label>
              <input
                id="lecture-order"
                name="displayOrder"
                type="number"
                min="0"
                step="1"
                className={`lec-input ${errors.displayOrder ? "lec-input-error" : ""}`}
                value={form.displayOrder}
                onChange={handleFieldChange}
                disabled={submitting || isArchived}
              />
              {errors.displayOrder && (
                <span className="lec-error-text">{errors.displayOrder}</span>
              )}
            </div>

            <div className="lec-field">
              <label htmlFor="lecture-duration">Duration (seconds)</label>
              <input
                id="lecture-duration"
                name="durationSeconds"
                type="number"
                min="0"
                step="1"
                className={`lec-input ${errors.durationSeconds ? "lec-input-error" : ""}`}
                value={form.durationSeconds}
                onChange={handleFieldChange}
                placeholder="Optional, e.g., 1800"
                disabled={submitting || isArchived}
              />
              {errors.durationSeconds && (
                <span className="lec-error-text">{errors.durationSeconds}</span>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* B. Academic Mapping */}
      <section className="lec-card">
        <div className="lec-card-header">
          <div>
            <h2>Academic Mapping</h2>
            <p>
              Assign this lecture to a course, optional subject, and target
              batches.
            </p>
          </div>
        </div>

        <div className="lec-card-body">
          <div className="lec-form-grid">
            <div className="lec-field">
              <label htmlFor="lecture-course">Course *</label>
              <select
                id="lecture-course"
                name="course_id"
                className={`lec-select ${errors.course_id ? "lec-input-error" : ""}`}
                value={form.course_id}
                onChange={handleCourseChange}
                disabled={submitting || lockCoreFields || loadingCourses}
                required
              >
                <option value="">
                  {loadingCourses ? "Loading courses..." : "Select a course"}
                </option>
                {courses.map((course) => {
                  const id = getEntityId(course);
                  return (
                    <option key={id} value={id}>
                      {course.courseTitle || course.title || "Untitled Course"}
                    </option>
                  );
                })}
              </select>
              {errors.course_id && (
                <span className="lec-error-text">{errors.course_id}</span>
              )}
            </div>

            <div className="lec-field">
              <label htmlFor="lecture-subject">Subject (Optional)</label>
              <select
                id="lecture-subject"
                name="subject_id"
                className="lec-select"
                value={form.subject_id}
                onChange={handleFieldChange}
                disabled={
                  submitting ||
                  lockCoreFields ||
                  !form.course_id ||
                  loadingRelations
                }
              >
                <option value="">
                  {!form.course_id
                    ? "Select a course first"
                    : loadingRelations
                      ? "Loading subjects..."
                      : "All / General Course"}
                </option>
                {subjects.map((subject) => {
                  const id = getEntityId(subject);
                  return (
                    <option key={id} value={id}>
                      {subject.subjectName}
                      {subject.subjectCode ? ` (${subject.subjectCode})` : ""}
                    </option>
                  );
                })}
              </select>
            </div>

            <div className="lec-field lec-field-full">
              <label>Batch Audience (Optional)</label>
              <p className="lec-hint">
                No selected batches means all eligible batches in the selected
                course.
              </p>

              {!form.course_id ? (
                <p className="lec-hint">Select a course to view its batches.</p>
              ) : loadingRelations ? (
                <p className="lec-hint">Loading batches...</p>
              ) : batches.length === 0 ? (
                <p className="lec-hint">
                  No batches found for this course. Lecture will apply to all
                  eligible students in the course.
                </p>
              ) : (
                <div className="lec-batch-grid">
                  {batches.map((batch) => {
                    const id = getEntityId(batch);
                    const checked = form.batch_ids.includes(id);
                    return (
                      <label
                        key={id}
                        className={`lec-batch-option ${checked ? "selected" : ""}`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => handleToggleBatch(id)}
                          disabled={submitting || lockCoreFields}
                        />
                        <span>{batch.batch_name || batch.name}</span>
                      </label>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* C. Video Selection */}
      <section className="lec-card">
        <div className="lec-card-header">
          <div>
            <h2>Google Drive Video</h2>
            <p>
              Select one verified video from this institute&apos;s Google Drive
              Lecture Library. Final verification happens securely on the
              backend.
            </p>
          </div>

          {isAdmin && !lockCoreFields && (
            <button
              type="button"
              className="lec-btn lec-btn-secondary"
              onClick={() => fetchDriveFiles({ pageToken: "", append: false })}
              disabled={loadingDrive || submitting}
            >
              <FiRefreshCw
                className={loadingDrive ? "lec-spin" : ""}
                aria-hidden="true"
              />
              Refresh Videos
            </button>
          )}
        </div>

        <div className="lec-card-body">
          {selectedVideoMeta && (
            <div className="lec-selected-video" role="status">
              <div>
                <strong>Selected Video: {selectedVideoMeta.name}</strong>
                <div className="lec-cell-sub">
                  {selectedVideoMeta.mimeType || "video"} ·{" "}
                  {formatBytes(selectedVideoMeta.size)} · ID:{" "}
                  {selectedVideoMeta.id}
                </div>
              </div>
              <span className="lec-badge lec-badge-published">
                <FiCheckCircle aria-hidden="true" />
                Selected
              </span>
            </div>
          )}

          {errors.driveFileId && (
            <p className="lec-error-text" style={{ marginTop: 8 }}>
              {errors.driveFileId}
            </p>
          )}

          {lockCoreFields ? (
            <p className="lec-hint" style={{ marginTop: 10 }}>
              Video replacement is disabled while the lecture is{" "}
              {initialLecture?.status}.
            </p>
          ) : !isAdmin ? (
            <div className="lec-field" style={{ marginTop: 12 }}>
              <label htmlFor="lecture-drive-file-id">
                Verified Google Drive File ID *
              </label>
              <input
                id="lecture-drive-file-id"
                name="driveFileId"
                type="text"
                className={`lec-input ${errors.driveFileId ? "lec-input-error" : ""}`}
                value={form.driveFileId}
                onChange={handleFieldChange}
                placeholder="Paste verified Drive file ID provided by your admin"
                disabled={submitting}
              />
              <p className="lec-hint">
                Browsing Google Drive directly is restricted to institute
                administrators. The backend strictly verifies ownership and MIME
                type when saving.
              </p>
            </div>
          ) : loadingDrive && driveFiles.length === 0 ? (
            <p className="lec-hint" style={{ marginTop: 12 }}>
              Loading videos from Google Drive Lecture Library...
            </p>
          ) : driveError ? (
            <div
              className="lec-banner lec-banner-warning"
              style={{ marginTop: 12, marginBottom: 0 }}
              role="alert"
            >
              <FiAlertTriangle aria-hidden="true" />
              <span>{driveError}</span>
            </div>
          ) : driveReady && driveFiles.length === 0 ? (
            <p className="lec-hint" style={{ marginTop: 12 }}>
              No files found in the Lecture Library yet. Upload or import a
              video from Administration → Integrations → Google Drive
              Integration.
            </p>
          ) : (
            <>
              <div className="lec-video-list">
                {driveFiles.map((file) => {
                  const isSelected = form.driveFileId === file.id;
                  const selectable = Boolean(file.isSupportedVideo);

                  return (
                    <label
                      key={file.id}
                      className={`lec-video-item ${
                        isSelected ? "selected" : ""
                      } ${!selectable ? "disabled" : ""}`}
                    >
                      <div className="lec-video-left">
                        <input
                          type="radio"
                          name="selectedDriveVideo"
                          checked={isSelected}
                          disabled={!selectable || submitting}
                          onChange={() => handleSelectDriveVideo(file)}
                        />
                        <FiFilm aria-hidden="true" />
                        <div className="lec-video-meta">
                          <strong>{file.name}</strong>
                          <span>
                            {file.mimeType} · {formatBytes(file.size)}
                          </span>
                        </div>
                      </div>

                      <span
                        className={`lec-badge ${
                          selectable
                            ? "lec-badge-published"
                            : "lec-badge-draft"
                        }`}
                      >
                        {selectable ? "Supported Video" : "Unsupported"}
                      </span>
                    </label>
                  );
                })}
              </div>

              {driveNextPageToken && (
                <div style={{ marginTop: 12 }}>
                  <button
                    type="button"
                    className="lec-btn lec-btn-secondary"
                    onClick={() =>
                      fetchDriveFiles({
                        pageToken: driveNextPageToken,
                        append: true,
                      })
                    }
                    disabled={loadingDrive}
                  >
                    {loadingDrive ? "Loading..." : "Load More Videos"}
                  </button>
                </div>
              )}
            </>
          )}
        </div>
      </section>

      <div className="lec-form-footer">
        <button
          type="button"
          className="lec-btn lec-btn-secondary"
          onClick={onCancel}
          disabled={submitting}
        >
          Cancel
        </button>

        {!isArchived && (
          <button
            type="submit"
            className="lec-btn lec-btn-primary"
            disabled={submitting}
          >
            <FiSave aria-hidden="true" />
            {submitting
              ? isEdit
                ? "Saving Changes..."
                : "Saving Draft..."
              : isEdit
                ? "Save Changes"
                : "Save as Draft"}
          </button>
        )}
      </div>
    </form>
  );
};

export default LectureForm;
