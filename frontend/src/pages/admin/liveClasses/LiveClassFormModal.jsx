import { useEffect, useMemo, useState } from "react";
import {
  FiCalendar,
  FiPlay,
  FiSave,
  FiSearch,
  FiSend,
  FiUsers,
  FiX,
} from "react-icons/fi";

import {
  getLiveClassFacultyAudienceOptions,
  getLiveClassStudentOptions,
} from "../../../services/liveClassService";
import {
  EMPTY_LIVE_CLASS_FORM,
  FACULTY_AUDIENCE_MODE_OPTIONS,
  STUDENT_AUDIENCE_MODE_OPTIONS,
  buildFormStateFromLiveClass,
  getAvailableBatchOptions,
  getAvailableSubjectOptions,
  getId,
  reconcileCourseDependentSelections,
  uniqueIds,
  validateAndBuildLiveClassPayload,
} from "./liveClassHelpers";

const formatStudentDisplayName = (student) => {
  const fullName = [student?.firstName, student?.surname]
    .filter(Boolean)
    .join(" ")
    .trim();
  if (fullName && student?.rollNo) {
    return `${fullName} (${student.rollNo})`;
  }
  return fullName || student?.name || student?.email || `Student ${getId(student).slice(-6)}`;
};

export default function LiveClassFormModal({
  open,
  editingClass,
  courses = [],
  batches: allBatches = [],
  facultyOptions = [],
  canAssignOthers = false,
  canAssignCohosts = false,
  canConduct = false,
  currentUserId = "",
  currentUserName = "",
  saving = false,
  onClose,
  onSubmit,
  onStartNow,
}) {
  const [form, setForm] = useState(EMPTY_LIVE_CLASS_FORM);
  const [audienceTouched, setAudienceTouched] = useState(false);
  const [validationError, setValidationError] = useState("");

  const [courseSearch, setCourseSearch] = useState("");
  const [conductorSearch, setConductorSearch] = useState("");
  const [facultyAudienceSearch, setFacultyAudienceSearch] = useState("");
  const [debouncedFacultyAudienceSearch, setDebouncedFacultyAudienceSearch] =
    useState("");
  const [facultyAudienceResults, setFacultyAudienceResults] = useState([]);
  const [facultyAudienceLoading, setFacultyAudienceLoading] = useState(false);
  const [facultyAudienceError, setFacultyAudienceError] = useState("");
  const [facultyAudienceDirectoryById, setFacultyAudienceDirectoryById] =
    useState({});

  const [studentSearch, setStudentSearch] = useState("");
  const [debouncedStudentSearch, setDebouncedStudentSearch] = useState("");
  const [studentResults, setStudentResults] = useState([]);
  const [studentLoading, setStudentLoading] = useState(false);
  const [studentLookupError, setStudentLookupError] = useState("");
  const [studentDirectoryById, setStudentDirectoryById] = useState({});

  useEffect(() => {
    if (!open) return;

    setValidationError("");
    setCourseSearch("");
    setConductorSearch("");
    setFacultyAudienceSearch("");
    setDebouncedFacultyAudienceSearch("");
    setFacultyAudienceError("");
    setStudentSearch("");
    setDebouncedStudentSearch("");
    setStudentLookupError("");
    setAudienceTouched(Boolean(editingClass?.audience));

    setForm(
      buildFormStateFromLiveClass(editingClass, {
        canAssignOthers,
        canAssignCohosts,
        currentUserId,
        facultyOptions,
      })
    );
  }, [
    open,
    editingClass,
    canAssignOthers,
    canAssignCohosts,
    currentUserId,
    facultyOptions,
  ]);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedStudentSearch(studentSearch.trim());
    }, 300);
    return () => clearTimeout(timer);
  }, [studentSearch]);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedFacultyAudienceSearch(facultyAudienceSearch.trim());
    }, 300);
    return () => clearTimeout(timer);
  }, [facultyAudienceSearch]);

  useEffect(() => {
    if (!open || form.studentMode !== "selected") return;

    let cancelled = false;
    const loadStudents = async () => {
      setStudentLoading(true);
      setStudentLookupError("");
      try {
        const params = {
          limit: 20,
        };
        if (debouncedStudentSearch) {
          params.search = debouncedStudentSearch;
        }

        const res = await getLiveClassStudentOptions(params);
        const list = Array.isArray(res?.data?.data?.students)
          ? res.data.data.students
          : [];

        if (cancelled) return;
        setStudentResults(list);
        setStudentDirectoryById((prev) => {
          const next = { ...prev };
          for (const student of list) {
            const id = getId(student);
            if (id) next[id] = student;
          }
          return next;
        });
      } catch (error) {
        if (cancelled) return;
        const status = error?.response?.status;
        setStudentResults([]);
        if (status === 403) {
          setStudentLookupError(
            "Your role does not have permission to search Live Class student options."
          );
        } else {
          setStudentLookupError(
            error?.response?.data?.message ||
              "Unable to load student options right now."
          );
        }
      } finally {
        if (!cancelled) setStudentLoading(false);
      }
    };

    loadStudents();
    return () => {
      cancelled = true;
    };
  }, [open, form.studentMode, debouncedStudentSearch]);

  useEffect(() => {
    if (!open || form.studentMode !== "selected") return;
    const missingIds = (form.studentIds || []).filter(
      (id) => !studentDirectoryById[id]
    );
    if (missingIds.length === 0) return;

    let cancelled = false;
    const resolveMissing = async () => {
      try {
        const res = await getLiveClassStudentOptions({
          ids: missingIds.slice(0, 50).join(","),
          limit: 50,
        });
        if (cancelled) return;
        const list = Array.isArray(res?.data?.data?.students)
          ? res.data.data.students
          : [];
        if (list.length === 0) return;
        setStudentDirectoryById((prev) => {
          const next = { ...prev };
          for (const student of list) {
            const id = getId(student);
            if (id) next[id] = student;
          }
          return next;
        });
      } catch {
        // Keep fallback Student ID chips if label lookup fails
      }
    };

    resolveMissing();
    return () => {
      cancelled = true;
    };
  }, [open, form.studentMode, form.studentIds, studentDirectoryById]);

  useEffect(() => {
    if (!open || form.facultyMode !== "selected") return;

    let cancelled = false;
    const loadFacultyAudience = async () => {
      setFacultyAudienceLoading(true);
      setFacultyAudienceError("");
      try {
        const params = {
          limit: 20,
        };
        if (debouncedFacultyAudienceSearch) {
          params.search = debouncedFacultyAudienceSearch;
        }
        const res = await getLiveClassFacultyAudienceOptions(params);
        const list = Array.isArray(res?.data?.data?.faculty)
          ? res.data.data.faculty
          : [];
        if (cancelled) return;
        setFacultyAudienceResults(list);
        setFacultyAudienceDirectoryById((prev) => {
          const next = { ...prev };
          for (const member of list) {
            const id = getId(member);
            if (id) next[id] = member;
          }
          return next;
        });
      } catch (error) {
        if (cancelled) return;
        setFacultyAudienceResults([]);
        setFacultyAudienceError(
          error?.response?.data?.message ||
            "Unable to load faculty audience options right now."
        );
      } finally {
        if (!cancelled) setFacultyAudienceLoading(false);
      }
    };

    loadFacultyAudience();
    return () => {
      cancelled = true;
    };
  }, [open, form.facultyMode, debouncedFacultyAudienceSearch]);

  useEffect(() => {
    if (!open || form.facultyMode !== "selected") return;
    const missingIds = (form.facultyIds || []).filter(
      (id) => !facultyAudienceDirectoryById[id]
    );
    if (missingIds.length === 0) return;

    let cancelled = false;
    const resolveMissingFaculty = async () => {
      try {
        const res = await getLiveClassFacultyAudienceOptions({
          ids: missingIds.slice(0, 50).join(","),
          limit: 50,
        });
        if (cancelled) return;
        const list = Array.isArray(res?.data?.data?.faculty)
          ? res.data.data.faculty
          : [];
        if (list.length === 0) return;
        setFacultyAudienceDirectoryById((prev) => {
          const next = { ...prev };
          for (const member of list) {
            const id = getId(member);
            if (id) next[id] = member;
          }
          return next;
        });
      } catch {
        // Fallback to existing facultyMap or ID label
      }
    };

    resolveMissingFaculty();
    return () => {
      cancelled = true;
    };
  }, [open, form.facultyMode, form.facultyIds, facultyAudienceDirectoryById]);

  const selectableCourses = useMemo(() => {
    const selectedSet = new Set(form.courseIds);
    return courses.filter(
      (course) =>
        course?.status !== "Archived" || selectedSet.has(getId(course))
    );
  }, [courses, form.courseIds]);

  const filteredCourses = useMemo(() => {
    const q = courseSearch.trim().toLowerCase();
    if (!q) return selectableCourses;
    return selectableCourses.filter((course) =>
      (course.courseTitle || "").toLowerCase().includes(q)
    );
  }, [selectableCourses, courseSearch]);

  const subjectOptions = useMemo(
    () => getAvailableSubjectOptions(courses, form.courseIds, editingClass),
    [courses, form.courseIds, editingClass]
  );

  const batchOptions = useMemo(
    () => getAvailableBatchOptions(allBatches, form.courseIds, editingClass),
    [allBatches, form.courseIds, editingClass]
  );

  const courseMap = useMemo(() => {
    const map = new Map();
    for (const course of courses) {
      map.set(getId(course), course);
    }
    return map;
  }, [courses]);

  const facultyMap = useMemo(() => {
    const map = new Map();
    for (const faculty of facultyOptions) {
      map.set(String(faculty.id), faculty);
    }
    return map;
  }, [facultyOptions]);

  const filteredConductors = useMemo(() => {
    const q = conductorSearch.trim().toLowerCase();
    if (!q) return facultyOptions;
    return facultyOptions.filter((faculty) =>
      `${faculty.name || ""} ${faculty.email || ""} ${faculty.roleLabel || ""}`
        .toLowerCase()
        .includes(q)
    );
  }, [facultyOptions, conductorSearch]);

  if (!open) return null;

  const toggleCourseId = (courseId) => {
    setValidationError("");
    setForm((prev) => {
      const exists = prev.courseIds.includes(courseId);
      const nextCourseIds = exists
        ? prev.courseIds.filter((id) => id !== courseId)
        : uniqueIds([...prev.courseIds, courseId]);

      const reconciled = reconcileCourseDependentSelections({
        nextCourseIds,
        courses,
        allBatches,
        currentSubjectId: prev.subject_id,
        currentBatchId: prev.batch_id,
        editingClass,
      });

      return {
        ...prev,
        courseIds: nextCourseIds,
        subject_id: reconciled.subject_id,
        batch_id: reconciled.batch_id,
      };
    });
  };

  const clearAllCourses = () => {
    setValidationError("");
    setForm((prev) => ({
      ...prev,
      courseIds: [],
    }));
  };

  const toggleConductorId = (userId) => {
    if (!canAssignCohosts) return;
    setValidationError("");
    setForm((prev) => {
      const exists = prev.conductorIds.includes(userId);
      const nextConductorIds = exists
        ? prev.conductorIds.filter((id) => id !== userId)
        : uniqueIds([...prev.conductorIds, userId]);
      return {
        ...prev,
        conductorIds: nextConductorIds,
      };
    });
  };

  const toggleStudentId = (studentId) => {
    setValidationError("");
    setAudienceTouched(true);
    setForm((prev) => {
      const exists = prev.studentIds.includes(studentId);
      const nextStudentIds = exists
        ? prev.studentIds.filter((id) => id !== studentId)
        : uniqueIds([...prev.studentIds, studentId]);
      return {
        ...prev,
        studentIds: nextStudentIds,
      };
    });
  };

  const toggleFacultyAudienceId = (userId) => {
    setValidationError("");
    setAudienceTouched(true);
    setForm((prev) => {
      const exists = prev.facultyIds.includes(userId);
      const nextFacultyIds = exists
        ? prev.facultyIds.filter((id) => id !== userId)
        : uniqueIds([...prev.facultyIds, userId]);
      return {
        ...prev,
        facultyIds: nextFacultyIds,
      };
    });
  };

  const handleAction = (targetStatus, { startNow = false } = {}) => {
    if (saving) return;

    const { error, payload } = validateAndBuildLiveClassPayload(form, {
      editingClass,
      canAssignOthers,
      canAssignCohosts,
      currentUserId,
      targetStatus,
      audienceTouched,
    });

    if (error) {
      setValidationError(error);
      return;
    }

    setValidationError("");
    if (startNow && onStartNow) {
      onStartNow(payload);
      return;
    }
    onSubmit(payload);
  };

  const selfId = String(currentUserId || "");
  const selfFacultyLabel =
    facultyOptions[0]?.name || currentUserName || "Your Account";
  const isLegacyAudienceUntouched =
    Boolean(editingClass) && !editingClass.audience && !audienceTouched;
  const userCanStartEditedClass =
    canConduct &&
    (!editingClass || ["Draft", "Scheduled"].includes(editingClass.status)) &&
    (canAssignOthers || !selfId || form.conductorIds.includes(selfId));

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
        className="lc-modal lc-modal-lg"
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
                ? "Update academic scope, conductors, audience targeting, or schedule."
                : canAssignCohosts
                  ? "Configure courses, Google Meet co-host conductors, and audience, then save draft, schedule, or start."
                  : "Configure your session details. Classes you create are assigned to your account."}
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

          {/* 1. Basic Information */}
          <section className="lc-form-section">
            <h3 className="lc-section-title">Basic Information</h3>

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

            <div className="lc-field" style={{ marginBottom: 0 }}>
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
          </section>

          {/* 2. Academic Selection */}
          <section className="lc-form-section">
            <div className="lc-section-head">
              <h3 className="lc-section-title">Academic Selection</h3>
              <span className="lc-section-hint">
                Courses, subject, and batch are all optional
              </span>
            </div>

            <div className="lc-field">
              <div className="lc-label-row">
                <label htmlFor="lc-course-search">
                  Courses ({form.courseIds.length} selected)
                </label>
                {form.courseIds.length > 0 && (
                  <button
                    type="button"
                    className="lc-link-btn"
                    onClick={clearAllCourses}
                  >
                    Clear courses
                  </button>
                )}
              </div>

              {form.courseIds.length > 0 && (
                <div className="lc-chip-list">
                  {form.courseIds.map((courseId) => {
                    const course = courseMap.get(courseId);
                    return (
                      <span key={courseId} className="lc-chip">
                        {course?.courseTitle || courseId}
                        <button
                          type="button"
                          onClick={() => toggleCourseId(courseId)}
                          aria-label={`Remove ${course?.courseTitle || "course"}`}
                        >
                          <FiX />
                        </button>
                      </span>
                    );
                  })}
                </div>
              )}

              <div className="lc-picker">
                <div className="lc-picker-search">
                  <FiSearch />
                  <input
                    id="lc-course-search"
                    type="search"
                    placeholder="Search courses (leave empty for no course restriction)"
                    value={courseSearch}
                    onChange={(event) => setCourseSearch(event.target.value)}
                  />
                </div>
                <div className="lc-picker-list">
                  {filteredCourses.length === 0 ? (
                    <div className="lc-picker-empty">
                      {selectableCourses.length === 0
                        ? "No active courses available in this institute."
                        : "No courses match your search."}
                    </div>
                  ) : (
                    filteredCourses.map((course) => {
                      const cid = getId(course);
                      const checked = form.courseIds.includes(cid);
                      return (
                        <label
                          key={cid}
                          className={`lc-picker-item ${checked ? "is-selected" : ""}`}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleCourseId(cid)}
                          />
                          <span>{course.courseTitle}</span>
                          {course.status && course.status !== "Published" && (
                            <small>({course.status})</small>
                          )}
                        </label>
                      );
                    })
                  )}
                </div>
              </div>
            </div>

            <div className="lc-grid-2">
              <div className="lc-field" style={{ marginBottom: 0 }}>
                <label htmlFor="lc-subject">Subject (Optional)</label>
                <select
                  id="lc-subject"
                  value={form.subject_id}
                  onChange={(event) =>
                    setForm((prev) => ({
                      ...prev,
                      subject_id: event.target.value,
                    }))
                  }
                >
                  <option value="">
                    {subjectOptions.length === 0
                      ? form.courseIds.length > 0
                        ? "No active subjects linked to selected courses"
                        : "No active subjects available"
                      : "All subjects / Optional"}
                  </option>
                  {subjectOptions.map((subject) => (
                    <option key={getId(subject)} value={getId(subject)}>
                      {subject.subjectName}
                      {subject.subjectCode ? ` (${subject.subjectCode})` : ""}
                    </option>
                  ))}
                </select>
              </div>

              <div className="lc-field" style={{ marginBottom: 0 }}>
                <label htmlFor="lc-batch">Batch (Optional)</label>
                <select
                  id="lc-batch"
                  value={form.batch_id}
                  onChange={(event) =>
                    setForm((prev) => ({
                      ...prev,
                      batch_id: event.target.value,
                    }))
                  }
                >
                  <option value="">
                    {batchOptions.length === 0
                      ? form.courseIds.length > 0
                        ? "No active batches in selected courses"
                        : "No active batches available"
                      : "No specific batch (Optional)"}
                  </option>
                  {batchOptions.map((batch) => (
                    <option key={getId(batch)} value={getId(batch)}>
                      {batch.batch_name} ({batch.status})
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </section>

          {/* 3. Conductors */}
          <section className="lc-form-section">
            <div className="lc-section-head">
              <h3 className="lc-section-title">
                {canAssignCohosts ? "Conductors & Google Meet Co-Hosts" : "Conductors"}{" "}
                <span>*</span>
              </h3>
              <span className="lc-section-hint">
                {canAssignCohosts
                  ? "Selected conductors will receive Google Meet co-host privileges"
                  : "Authorized host for this class"}
              </span>
            </div>

            {canAssignCohosts ? (
              <>
                <div className="lc-info-box" style={{ marginBottom: 12 }}>
                  <div>
                    <strong>Google Meet Co-Host Assignment:</strong> Selected
                    conductors will receive Google Meet co-host (<code>COHOST</code>)
                    privileges using their registered institute user email when
                    the meeting is provisioned. The institute Google account
                    remains the organizer.
                  </div>
                </div>

                {form.conductorIds.length > 0 && (
                  <div className="lc-chip-list">
                    {form.conductorIds.map((uid, index) => {
                      const person = facultyMap.get(uid);
                      return (
                        <span key={uid} className="lc-chip is-conductor">
                          {person?.name || uid}
                          {index === 0 && (
                            <em className="lc-chip-tag">Primary</em>
                          )}
                          <button
                            type="button"
                            onClick={() => toggleConductorId(uid)}
                            aria-label={`Remove conductor ${person?.name || uid}`}
                          >
                            <FiX />
                          </button>
                        </span>
                      );
                    })}
                  </div>
                )}

                <div className="lc-picker">
                  <div className="lc-picker-search">
                    <FiSearch />
                    <input
                      type="search"
                      placeholder="Search eligible faculty or admin conductors..."
                      value={conductorSearch}
                      onChange={(event) =>
                        setConductorSearch(event.target.value)
                      }
                    />
                  </div>
                  <div className="lc-picker-list">
                    {filteredConductors.length === 0 ? (
                      <div className="lc-picker-empty">
                        No matching active faculty/staff found.
                      </div>
                    ) : (
                      filteredConductors.map((faculty) => {
                        const checked = form.conductorIds.includes(faculty.id);
                        return (
                          <label
                            key={faculty.id}
                            className={`lc-picker-item ${checked ? "is-selected" : ""}`}
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => toggleConductorId(faculty.id)}
                            />
                            <span>
                              {faculty.name} ({faculty.roleLabel})
                            </span>
                            {faculty.email && <small>{faculty.email}</small>}
                          </label>
                        );
                      })
                    )}
                  </div>
                </div>
              </>
            ) : canAssignOthers && editingClass?.status === "Scheduled" ? (
              <div className="lc-field" style={{ marginBottom: 0 }}>
                <input
                  type="text"
                  readOnly
                  value={
                    (editingClass.conductors || [])
                      .map((c) => c.name)
                      .filter(Boolean)
                      .join(", ") ||
                    editingClass.faculty?.name ||
                    selfFacultyLabel
                  }
                />
                <small className="lc-help-text">
                  Assigning or delegating Google Meet co-hosts requires{" "}
                  <code>live_classes.assign_cohosts</code> permission.
                </small>
              </div>
            ) : (
              <div className="lc-field" style={{ marginBottom: 0 }}>
                <input
                  type="text"
                  readOnly
                  value={`${selfFacultyLabel} (Assigned to your account)`}
                />
                <small className="lc-help-text">
                  Delegating Google Meet co-host privileges to other conductors
                  requires <code>live_classes.assign_cohosts</code> permission.
                </small>
              </div>
            )}
          </section>

          {/* 4. Student Audience */}
          <section className="lc-form-section">
            <div className="lc-section-head">
              <h3 className="lc-section-title">Student Audience</h3>
              {form.studentMode === "selected" && (
                <span className="lc-count-pill">
                  <FiUsers /> {form.studentIds.length} selected
                </span>
              )}
            </div>

            {isLegacyAudienceUntouched && (
              <div className="lc-info-box">
                <div>
                  <strong>Legacy audience preserved:</strong> This class has
                  no explicit audience configuration and uses course/batch
                  admission rules. Choose a mode below only if you want to
                  migrate it to explicit audience targeting.
                </div>
                <button
                  type="button"
                  className="lc-link-btn"
                  onClick={() => {
                    setAudienceTouched(true);
                    setForm((prev) => ({
                      ...prev,
                      studentMode: prev.studentMode || "academic",
                      facultyMode: prev.facultyMode || "none",
                    }));
                  }}
                >
                  Configure audience
                </button>
              </div>
            )}

            <div className="lc-mode-grid">
              {STUDENT_AUDIENCE_MODE_OPTIONS.map((option) => {
                const active = form.studentMode === option.value;
                return (
                  <button
                    key={option.value}
                    type="button"
                    className={`lc-mode-card ${active ? "is-active" : ""}`}
                    onClick={() => {
                      setValidationError("");
                      setAudienceTouched(true);
                      setForm((prev) => ({
                        ...prev,
                        studentMode: option.value,
                        facultyMode: prev.facultyMode || "none",
                      }));
                    }}
                  >
                    <strong>{option.label}</strong>
                    <span>{option.description}</span>
                  </button>
                );
              })}
            </div>

            {form.studentMode === "academic" && (
              <div
                className={
                  form.courseIds.length === 0 && !form.batch_id
                    ? "lc-warn-box"
                    : "lc-info-box"
                }
              >
                {form.courseIds.length === 0 && !form.batch_id
                  ? "Select at least one course or a batch above to define the academic student audience."
                  : "Students with an active admission in the selected courses and/or batch will automatically be included."}
              </div>
            )}

            {form.studentMode === "selected" && (
              <div className="lc-subpicker">
                {form.studentIds.length > 0 && (
                  <div className="lc-chip-list">
                    {form.studentIds.map((studentId) => {
                      const stu = studentDirectoryById[studentId];
                      return (
                        <span key={studentId} className="lc-chip">
                          {stu
                            ? formatStudentDisplayName(stu)
                            : `Student ${studentId.slice(-6)}`}
                          <button
                            type="button"
                            onClick={() => toggleStudentId(studentId)}
                            aria-label="Remove student"
                          >
                            <FiX />
                          </button>
                        </span>
                      );
                    })}
                  </div>
                )}

                {studentLookupError ? (
                  <div className="lc-warn-box">{studentLookupError}</div>
                ) : (
                  <div className="lc-picker">
                    <div className="lc-picker-search">
                      <FiSearch />
                      <input
                        type="search"
                        placeholder="Search active students by name or roll number..."
                        value={studentSearch}
                        onChange={(event) =>
                          setStudentSearch(event.target.value)
                        }
                      />
                    </div>
                    <div className="lc-picker-list">
                      {studentLoading ? (
                        <div className="lc-picker-empty">
                          Searching active students...
                        </div>
                      ) : studentResults.length === 0 ? (
                        <div className="lc-picker-empty">
                          {debouncedStudentSearch
                            ? "No active students match your search."
                            : "No active admitted students found."}
                        </div>
                      ) : (
                        studentResults.map((student) => {
                          const sid = getId(student);
                          const checked = form.studentIds.includes(sid);
                          const academicLabel = [
                            ...(student.courses || []),
                            ...(student.batches || []),
                          ]
                            .filter(Boolean)
                            .join(" • ");
                          return (
                            <label
                              key={sid}
                              className={`lc-picker-item ${checked ? "is-selected" : ""}`}
                            >
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={() => toggleStudentId(sid)}
                              />
                              <span>{formatStudentDisplayName(student)}</span>
                              {academicLabel && <small>{academicLabel}</small>}
                            </label>
                          );
                        })
                      )}
                    </div>
                  </div>
                )}
              </div>
            )}
          </section>

          {/* 5. Faculty Audience */}
          <section className="lc-form-section">
            <div className="lc-section-head">
              <h3 className="lc-section-title">Faculty Audience (Attendees)</h3>
              {form.facultyMode === "selected" && (
                <span className="lc-count-pill">
                  <FiUsers /> {form.facultyIds.length} selected
                </span>
              )}
            </div>

            <div className="lc-mode-grid">
              {FACULTY_AUDIENCE_MODE_OPTIONS.map((option) => {
                const active = form.facultyMode === option.value;
                return (
                  <button
                    key={option.value}
                    type="button"
                    className={`lc-mode-card ${active ? "is-active" : ""}`}
                    onClick={() => {
                      setValidationError("");
                      setAudienceTouched(true);
                      setForm((prev) => ({
                        ...prev,
                        facultyMode: option.value,
                        studentMode: prev.studentMode || "all",
                      }));
                    }}
                  >
                    <strong>{option.label}</strong>
                    <span>{option.description}</span>
                  </button>
                );
              })}
            </div>

            {form.facultyMode === "selected" && (
              <div className="lc-subpicker">
                {form.facultyIds.length > 0 && (
                  <div className="lc-chip-list">
                    {form.facultyIds.map((uid) => {
                      const person =
                        facultyAudienceDirectoryById[uid] || facultyMap.get(uid);
                      return (
                        <span key={uid} className="lc-chip">
                          {person?.name || uid}
                          <button
                            type="button"
                            onClick={() => toggleFacultyAudienceId(uid)}
                            aria-label="Remove faculty attendee"
                          >
                            <FiX />
                          </button>
                        </span>
                      );
                    })}
                  </div>
                )}

                {facultyAudienceError ? (
                  <div className="lc-warn-box">{facultyAudienceError}</div>
                ) : (
                  <div className="lc-picker">
                    <div className="lc-picker-search">
                      <FiSearch />
                      <input
                        type="search"
                        placeholder="Search eligible faculty/staff attendees..."
                        value={facultyAudienceSearch}
                        onChange={(event) =>
                          setFacultyAudienceSearch(event.target.value)
                        }
                      />
                    </div>
                    <div className="lc-picker-list">
                      {facultyAudienceLoading ? (
                        <div className="lc-picker-empty">
                          Loading eligible faculty/staff...
                        </div>
                      ) : facultyAudienceResults.length === 0 ? (
                        <div className="lc-picker-empty">
                          No matching faculty/staff available.
                        </div>
                      ) : (
                        facultyAudienceResults.map((faculty) => {
                          const checked = form.facultyIds.includes(faculty.id);
                          return (
                            <label
                              key={faculty.id}
                              className={`lc-picker-item ${checked ? "is-selected" : ""}`}
                            >
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={() =>
                                  toggleFacultyAudienceId(faculty.id)
                                }
                              />
                              <span>
                                {faculty.name} ({faculty.roleLabel})
                              </span>
                            </label>
                          );
                        })
                      )}
                    </div>
                  </div>
                )}

                <small className="lc-help-text">
                  Faculty audience members join as attendees only (via{" "}
                  <code>live_classes.join</code>) and do not receive conductor
                  privileges.
                  {!canAssignOthers &&
                    " Note: Selecting other faculty members requires live_classes.manage permission."}
                </small>
              </div>
            )}
          </section>

          {/* 6. Schedule */}
          <section className="lc-form-section" style={{ marginBottom: 0 }}>
            <h3 className="lc-section-title">Schedule</h3>
            <div className="lc-grid-2">
              <div className="lc-field" style={{ marginBottom: 0 }}>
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

              <div className="lc-field" style={{ marginBottom: 0 }}>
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
          </section>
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
                onClick={() => handleAction("Draft")}
              >
                <FiSave /> {saving ? "Saving..." : "Save as Draft"}
              </button>
              <button
                type="button"
                className="lc-btn lc-primary"
                disabled={saving}
                onClick={() => handleAction("Scheduled")}
              >
                <FiSend /> {saving ? "Scheduling..." : "Schedule Class"}
              </button>
              {userCanStartEditedClass && onStartNow && (
                <button
                  type="button"
                  className="lc-btn lc-success"
                  disabled={saving}
                  onClick={() => handleAction("Scheduled", { startNow: true })}
                >
                  <FiPlay /> {saving ? "Starting..." : "Start Now"}
                </button>
              )}
            </>
          ) : (
            <>
              <button
                type="button"
                className="lc-btn"
                disabled={saving}
                onClick={() => handleAction(editingClass.status)}
              >
                <FiSave /> {saving ? "Saving..." : "Save Changes"}
              </button>
              {editingClass.status === "Draft" && (
                <button
                  type="button"
                  className="lc-btn lc-primary"
                  disabled={saving}
                  onClick={() => handleAction("Scheduled")}
                >
                  <FiCalendar /> {saving ? "Scheduling..." : "Save & Schedule"}
                </button>
              )}
              {userCanStartEditedClass && onStartNow && (
                <button
                  type="button"
                  className="lc-btn lc-success"
                  disabled={saving}
                  onClick={() => handleAction("Scheduled", { startNow: true })}
                >
                  <FiPlay /> {saving ? "Starting..." : "Start Now"}
                </button>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
