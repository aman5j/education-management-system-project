import { useEffect, useState } from "react";
import { FiCalendar, FiSave, FiSend, FiX } from "react-icons/fi";

import { getBatches } from "../../../services/batchService";
import { getCourse } from "../../../services/courseService";
import {
  EMPTY_LIVE_CLASS_FORM,
  getId,
  getResponseData,
  toDateTimeLocal,
} from "./liveClassHelpers";

export default function LiveClassFormModal({
  open,
  editingClass,
  courses,
  facultyOptions,
  canAssignOthers,
  currentUserId,
  saving,
  onClose,
  onSubmit,
}) {
  const [form, setForm] = useState(EMPTY_LIVE_CLASS_FORM);
  const [subjects, setSubjects] = useState([]);
  const [batches, setBatches] = useState([]);
  const [loadingDependencies, setLoadingDependencies] = useState(false);
  const [validationError, setValidationError] = useState("");

  const loadCourseDependencies = async (courseId) => {
    if (!courseId) {
      setSubjects([]);
      setBatches([]);
      return { loadedSubjects: [], loadedBatches: [] };
    }

    setLoadingDependencies(true);
    try {
      const [courseResponse, batchResponse] = await Promise.all([
        getCourse(courseId),
        getBatches({ course_id: courseId, limit: 100 }),
      ]);

      const courseData = getResponseData(courseResponse);
      const rawSubjects = Array.isArray(courseData?.subjects)
        ? courseData.subjects
        : [];
      const activeSubjects = rawSubjects.filter(
        (subject) => !subject.status || subject.status === "Active"
      );

      const batchData = getResponseData(batchResponse);
      const batchList = Array.isArray(batchData?.batches)
        ? batchData.batches
        : [];

      setSubjects(activeSubjects);
      setBatches(batchList);

      return { loadedSubjects: activeSubjects, loadedBatches: batchList };
    } catch {
      setSubjects([]);
      setBatches([]);
      return { loadedSubjects: [], loadedBatches: [] };
    } finally {
      setLoadingDependencies(false);
    }
  };

  useEffect(() => {
    if (!open) return;

    setValidationError("");

    if (editingClass) {
      const courseId = editingClass.course?.id || "";
      setForm({
        title: editingClass.title || "",
        description: editingClass.description || "",
        course_id: courseId,
        subject_id: editingClass.subject?.id || "",
        batch_id: editingClass.batch?.id || "",
        facultyId: editingClass.faculty?.id || "",
        scheduledStartAt: toDateTimeLocal(editingClass.scheduledStartAt),
        scheduledEndAt: toDateTimeLocal(editingClass.scheduledEndAt),
      });
      loadCourseDependencies(courseId);
    } else {
      setForm({
        ...EMPTY_LIVE_CLASS_FORM,
        facultyId:
          !canAssignOthers && currentUserId
            ? String(currentUserId)
            : facultyOptions.length === 1
              ? facultyOptions[0].id
              : "",
      });
      setSubjects([]);
      setBatches([]);
    }
  }, [open, editingClass, canAssignOthers, currentUserId, facultyOptions]);

  if (!open) return null;

  const handleCourseChange = async (nextCourseId) => {
    setValidationError("");
    setForm((prev) => ({
      ...prev,
      course_id: nextCourseId,
      subject_id: "",
      batch_id: "",
    }));

    const { loadedSubjects, loadedBatches } =
      await loadCourseDependencies(nextCourseId);

    setForm((prev) => {
      if (prev.course_id !== nextCourseId) return prev;

      const subjectValid = loadedSubjects.some(
        (subject) => getId(subject) === prev.subject_id
      );
      const batchValid = loadedBatches.some(
        (batch) => getId(batch) === prev.batch_id
      );

      return {
        ...prev,
        subject_id: subjectValid ? prev.subject_id : "",
        batch_id: batchValid ? prev.batch_id : "",
      };
    });
  };

  const validateAndSubmit = (targetStatus) => {
    const title = form.title.trim();
    if (title.length < 2 || title.length > 200) {
      setValidationError("Class title must contain between 2 and 200 characters.");
      return;
    }

    if (!form.course_id) {
      setValidationError("Please select a course.");
      return;
    }

    if (!form.batch_id) {
      setValidationError("Please select a batch belonging to the selected course.");
      return;
    }

    if (!form.facultyId) {
      setValidationError("Please select an assigned faculty member.");
      return;
    }

    if (!form.scheduledStartAt || !form.scheduledEndAt) {
      setValidationError("Scheduled start and end date/time are required.");
      return;
    }

    const startDate = new Date(form.scheduledStartAt);
    const endDate = new Date(form.scheduledEndAt);

    if (Number.isNaN(startDate.getTime()) || Number.isNaN(endDate.getTime())) {
      setValidationError("Please enter valid start and end date/time values.");
      return;
    }

    if (endDate <= startDate) {
      setValidationError("Scheduled end date/time must be after start date/time.");
      return;
    }

    setValidationError("");

    onSubmit({
      title,
      description: form.description.trim(),
      course_id: form.course_id,
      subject_id: form.subject_id || null,
      batch_id: form.batch_id,
      facultyId: form.facultyId,
      scheduledStartAt: startDate.toISOString(),
      scheduledEndAt: endDate.toISOString(),
      ...(targetStatus ? { status: targetStatus } : {}),
    });
  };

  return (
    <div
      className="lc-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !saving) {
          onClose();
        }
      }}
    >
      <div
        className="lc-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="lc-form-title"
      >
        <div className="lc-modal-head">
          <div>
            <h2 id="lc-form-title">
              {editingClass ? "Edit Live Class" : "Create Live Class"}
            </h2>
            <p>
              {editingClass
                ? "Update class details, assignment, or schedule."
                : "Save as draft or schedule immediately for the selected batch."}
            </p>
          </div>
          <button
            type="button"
            className="lc-close"
            onClick={onClose}
            disabled={saving}
            aria-label="Close modal"
          >
            <FiX />
          </button>
        </div>

        <div className="lc-modal-body">
          {validationError && (
            <div className="lc-error-box" role="alert">
              {validationError}
            </div>
          )}

          <div className="lc-field">
            <label htmlFor="lc-title">
              Class Title <span>*</span>
            </label>
            <input
              id="lc-title"
              type="text"
              maxLength={200}
              placeholder="e.g. React State & Hooks Workshop"
              value={form.title}
              onChange={(event) =>
                setForm((prev) => ({ ...prev, title: event.target.value }))
              }
            />
          </div>

          <div className="lc-field">
            <label htmlFor="lc-description">Description</label>
            <textarea
              id="lc-description"
              maxLength={5000}
              placeholder="Optional session agenda or preparation instructions"
              value={form.description}
              onChange={(event) =>
                setForm((prev) => ({
                  ...prev,
                  description: event.target.value,
                }))
              }
            />
          </div>

          <div className="lc-grid-2">
            <div className="lc-field">
              <label htmlFor="lc-course">
                Course <span>*</span>
              </label>
              <select
                id="lc-course"
                value={form.course_id}
                onChange={(event) => handleCourseChange(event.target.value)}
              >
                <option value="">Select course</option>
                {courses.map((course) => (
                  <option key={getId(course)} value={getId(course)}>
                    {course.courseTitle}
                  </option>
                ))}
              </select>
            </div>

            <div className="lc-field">
              <label htmlFor="lc-subject">Subject (Optional)</label>
              <select
                id="lc-subject"
                value={form.subject_id}
                disabled={!form.course_id || loadingDependencies}
                onChange={(event) =>
                  setForm((prev) => ({
                    ...prev,
                    subject_id: event.target.value,
                  }))
                }
              >
                <option value="">
                  {!form.course_id
                    ? "Select course first"
                    : loadingDependencies
                      ? "Loading subjects..."
                      : "All subjects / General"}
                </option>
                {subjects.map((subject) => (
                  <option key={getId(subject)} value={getId(subject)}>
                    {subject.subjectName}
                    {subject.subjectCode ? ` (${subject.subjectCode})` : ""}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="lc-grid-2">
            <div className="lc-field">
              <label htmlFor="lc-batch">
                Batch <span>*</span>
              </label>
              <select
                id="lc-batch"
                value={form.batch_id}
                disabled={!form.course_id || loadingDependencies}
                onChange={(event) =>
                  setForm((prev) => ({ ...prev, batch_id: event.target.value }))
                }
              >
                <option value="">
                  {!form.course_id
                    ? "Select course first"
                    : loadingDependencies
                      ? "Loading batches..."
                      : batches.length === 0
                        ? "No batches found for this course"
                        : "Select batch"}
                </option>
                {batches.map((batch) => (
                  <option key={getId(batch)} value={getId(batch)}>
                    {batch.batch_name} ({batch.status})
                  </option>
                ))}
              </select>
            </div>

            <div className="lc-field">
              <label htmlFor="lc-faculty">
                Assigned Faculty <span>*</span>
              </label>
              <select
                id="lc-faculty"
                value={form.facultyId}
                disabled={!canAssignOthers && facultyOptions.length <= 1}
                onChange={(event) =>
                  setForm((prev) => ({
                    ...prev,
                    facultyId: event.target.value,
                  }))
                }
              >
                <option value="">Select faculty / staff</option>
                {facultyOptions.map((faculty) => (
                  <option key={faculty.id} value={faculty.id}>
                    {faculty.name} ({faculty.roleLabel})
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="lc-grid-2">
            <div className="lc-field">
              <label htmlFor="lc-start">
                Scheduled Start Date &amp; Time <span>*</span>
              </label>
              <input
                id="lc-start"
                type="datetime-local"
                value={form.scheduledStartAt}
                onChange={(event) =>
                  setForm((prev) => ({
                    ...prev,
                    scheduledStartAt: event.target.value,
                  }))
                }
              />
            </div>

            <div className="lc-field">
              <label htmlFor="lc-end">
                Scheduled End Date &amp; Time <span>*</span>
              </label>
              <input
                id="lc-end"
                type="datetime-local"
                value={form.scheduledEndAt}
                onChange={(event) =>
                  setForm((prev) => ({
                    ...prev,
                    scheduledEndAt: event.target.value,
                  }))
                }
              />
            </div>
          </div>
        </div>

        <div className="lc-modal-foot">
          <button
            type="button"
            className="lc-btn"
            onClick={onClose}
            disabled={saving}
          >
            Cancel
          </button>

          {!editingClass ? (
            <>
              <button
                type="button"
                className="lc-btn"
                disabled={saving}
                onClick={() => validateAndSubmit("Draft")}
              >
                <FiSave /> {saving ? "Saving..." : "Save as Draft"}
              </button>
              <button
                type="button"
                className="lc-btn lc-primary"
                disabled={saving}
                onClick={() => validateAndSubmit("Scheduled")}
              >
                <FiSend /> {saving ? "Scheduling..." : "Schedule Class"}
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                className="lc-btn"
                disabled={saving}
                onClick={() => validateAndSubmit(editingClass.status)}
              >
                <FiSave /> {saving ? "Saving..." : "Save Changes"}
              </button>
              {editingClass.status === "Draft" && (
                <button
                  type="button"
                  className="lc-btn lc-primary"
                  disabled={saving}
                  onClick={() => validateAndSubmit("Scheduled")}
                >
                  <FiCalendar />{" "}
                  {saving ? "Scheduling..." : "Save & Schedule"}
                </button>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
