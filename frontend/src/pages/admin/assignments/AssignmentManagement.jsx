import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  FiArchive,
  FiArrowLeft,
  FiArrowRight,
  FiBookOpen,
  FiCalendar,
  FiCheck,
  FiCheckCircle,
  FiClock,
  FiDownload,
  FiEdit2,
  FiFileText,
  FiPlus,
  FiRefreshCw,
  FiSearch,
  FiSend,
  FiTrash2,
  FiUpload,
  FiX,
  FiUsers,
} from "react-icons/fi";

import { getCourses, getCourse } from "../../../services/courseService";
import { getSubjects } from "../../../services/subjectService";
import { getBatches } from "../../../services/batchService";

import {
  getAssignments,
  getAssignment,
  createAssignment,
  updateAssignment,
  updateAssignmentStatus,
  deleteAssignment,
  removeAssignmentAttachment,
  downloadAssignmentFile,
} from "../../../services/assignmentService";

import { useAuth } from "../../../context/AuthContext";
import { hasPermission } from "../../../utils/permissions";

import Pagination from "../../../components/common/Pagination";

import notification, {
  getApiErrorMessage,
} from "../../../utils/notification";

import "./AssignmentManagement.css";

const EMPTY_FORM = {
  title: "",
  description: "",
  instructions: "",
  course_id: "",
  subject_id: "",
  batch_ids: [],
  total_marks: "100",
  assignedAt: "",
  dueAt: "",
  allowLateSubmission: false,
  allowResubmission: false,
};

const getRoot = (response) =>
  response?.data?.data ?? response?.data ?? {};

const getArray = (response, key) => {
  const root = getRoot(response);

  if (Array.isArray(root)) return root;
  if (Array.isArray(root?.[key])) return root[key];
  if (Array.isArray(response?.data?.[key])) {
    return response.data[key];
  }

  return [];
};

const getId = (item) =>
  String(item?._id || item?.id || item || "");

const toDateTimeLocal = (value) => {
  if (!value) return "";

  const date = new Date(value);

  if (Number.isNaN(date.getTime())) return "";

  const offset = date.getTimezoneOffset() * 60000;

  return new Date(date.getTime() - offset)
    .toISOString()
    .slice(0, 16);
};

const formatDate = (value) => {
  if (!value) return "—";

  const date = new Date(value);

  if (Number.isNaN(date.getTime())) return "—";

  return date.toLocaleString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
};

const formatSize = (bytes = 0) => {
  if (bytes < 1024) return `${bytes} B`;

  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(1)} KB`;
  }

  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
};

const saveBlob = (blob, filename) => {
  const url = window.URL.createObjectURL(blob);

  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename || "assignment-file";

  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();

  window.setTimeout(() => {
    window.URL.revokeObjectURL(url);
  }, 1000);
};

// Short, plain-language note about the deadline.
const deadlineNote = (item) => {
  const due = new Date(item.dueAt).getTime();

  if (!item.dueAt || Number.isNaN(due) || item.status === "Archived") {
    return null;
  }

  const diff = due - Date.now();

  if (diff < 0) return { text: "Deadline passed", tone: "late" };

  const days = Math.floor(diff / 86400000);

  if (days === 0) return { text: "Due within 24 hours", tone: "soon" };

  return {
    text: `${days} day${days > 1 ? "s" : ""} left`,
    tone: days <= 2 ? "soon" : "ok",
  };
};

const NEXT_STEP = {
  Draft: "Not visible to students yet. Publish when ready.",
  Published: "Live for students.",
  Archived: "Closed. Kept for records.",
};

const STEPS = [
  { title: "Details", hint: "Title and instructions" },
  { title: "Students", hint: "Course and batches" },
  { title: "Marks & dates", hint: "Score and deadline" },
  { title: "Files & review", hint: "Attach and save" },
];

const MARK_PRESETS = [10, 25, 50, 100];
const DUE_PRESETS = [3, 7, 14, 30];

const DEFAULT_STATS = {
  total: 0,
  drafts: 0,
  published: 0,
  archived: 0,
};

export default function AssignmentManagement() {
  const { user } = useAuth();
  const navigate = useNavigate();

  const can = (action) =>
    user?.role === "admin" ||
    hasPermission(user, `assignments.${action}`);

  // --------------------------------------------------
  // DATA
  // --------------------------------------------------

  const [assignments, setAssignments] = useState([]);
  const [courses, setCourses] = useState([]);
  const [subjects, setSubjects] = useState([]);
  const [batches, setBatches] = useState([]);

  // --------------------------------------------------
  // FORM
  // --------------------------------------------------

  const [form, setForm] = useState(EMPTY_FORM);
  const [editing, setEditing] = useState(null);
  const [selectedFiles, setSelectedFiles] = useState([]);
  const [formOpen, setFormOpen] = useState(false);
  const [step, setStep] = useState(0);
  const initialForm = useRef("");

  // --------------------------------------------------
  // FILTERS
  // --------------------------------------------------

  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");

  const [statusFilter, setStatusFilter] = useState("");
  const [courseFilter, setCourseFilter] = useState("");

  // --------------------------------------------------
  // PAGINATION
  // --------------------------------------------------

  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(10);

  const [pagination, setPagination] = useState({
    total: 0,
    totalPages: 0,
    page: 1,
    limit: 10,
  });

  // --------------------------------------------------
  // GLOBAL STATISTICS
  // --------------------------------------------------

  const [stats, setStats] = useState(DEFAULT_STATS);

  // --------------------------------------------------
  // LOADING
  // --------------------------------------------------

  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [actionId, setActionId] = useState("");
  const [loadingRelations, setLoadingRelations] = useState(false);

  // --------------------------------------------------
  // SEARCH DEBOUNCE
  // --------------------------------------------------

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(search.trim());
    }, 350);

    return () => clearTimeout(timer);
  }, [search]);

  // Reset page when filters or page size change.
  useEffect(() => {
    setPage(1);
  }, [debouncedSearch, statusFilter, courseFilter, limit]);

  // --------------------------------------------------
  // LOAD ASSIGNMENTS
  // --------------------------------------------------

  const loadAssignments = useCallback(async () => {
    setLoading(true);

    try {
      const params = {
        page,
        limit,
      };

      if (debouncedSearch) {
        params.search = debouncedSearch;
      }

      if (statusFilter) {
        params.status = statusFilter;
      }

      if (courseFilter) {
        params.course_id = courseFilter;
      }

      const response = await getAssignments(params);
      const root = getRoot(response);

      setAssignments(
        Array.isArray(root.assignments)
          ? root.assignments
          : []
      );

      setPagination(
        root.pagination || {
          total: 0,
          totalPages: 0,
          page,
          limit,
        }
      );

      setStats(
        root.stats || DEFAULT_STATS
      );
    } catch (error) {
      notification.error(getApiErrorMessage(error));
      setAssignments([]);
    } finally {
      setLoading(false);
    }
  }, [
    page,
    limit,
    debouncedSearch,
    statusFilter,
    courseFilter,
  ]);

  // --------------------------------------------------
  // LOAD COURSES
  // --------------------------------------------------

  const loadCourses = useCallback(async () => {
    try {
      const response = await getCourses({
        page: 1,
        limit: 200,
      });

      setCourses(getArray(response, "courses"));
    } catch (error) {
      // The shared API interceptor handles this error.
      setCourses([]);
    }
  }, []);

  useEffect(() => {
    loadCourses();
  }, [loadCourses]);

  useEffect(() => {
    loadAssignments();
  }, [loadAssignments]);

  // --------------------------------------------------
  // LOAD COURSE SUBJECTS AND BATCHES
  // --------------------------------------------------

  const loadCourseRelations = async (
    courseId,
    selectedSubjectId = "",
    selectedBatchIds = []
  ) => {
    setSubjects([]);
    setBatches([]);

    if (!courseId) return;

    setLoadingRelations(true);

    try {
      const [courseResponse, batchResponse] =
        await Promise.all([
          getCourse(courseId),
          getBatches({
            page: 1,
            limit: 200,
            course_id: courseId,
          }),
        ]);

      const courseRoot = getRoot(courseResponse);
      const course = courseRoot.course || courseRoot;

      const linkedSubjects = Array.isArray(course?.subjects)
        ? course.subjects
        : [];

      let subjectList = linkedSubjects.filter(
        (item) => typeof item === "object"
      );

      if (
        linkedSubjects.length &&
        subjectList.length !== linkedSubjects.length
      ) {
        const subjectResponse = await getSubjects({
          page: 1,
          limit: 200,
          status: "Active",
        });

        const allSubjects = getArray(
          subjectResponse,
          "subjects"
        );

        const linkedIds = linkedSubjects.map(getId);

        subjectList = allSubjects.filter((subject) =>
          linkedIds.includes(getId(subject))
        );
      }

      if (selectedSubjectId) {
        const subjectResponse = await getSubjects({
          page: 1,
          limit: 200,
          status: "Active",
        });

        const allSubjects = getArray(
          subjectResponse,
          "subjects"
        );

        const selected = allSubjects.find(
          (subject) =>
            getId(subject) === String(selectedSubjectId)
        );

        if (
          selected &&
          !subjectList.some(
            (item) => getId(item) === getId(selected)
          )
        ) {
          subjectList.push(selected);
        }
      }

      const batchList = getArray(
        batchResponse,
        "batches"
      );

      setSubjects(
        subjectList.filter(
          (subject) => subject.status === "Active"
        )
      );

      setBatches(batchList);

    } catch (error) {
      setSubjects([]);
      setBatches([]);
      // The shared API interceptor handles this error.
    } finally {
      setLoadingRelations(false);
    }
  };

  // --------------------------------------------------
  // FORM ACTIONS
  // --------------------------------------------------

  const resetForm = () => {
    setForm(EMPTY_FORM);
    setEditing(null);
    setSelectedFiles([]);
    setSubjects([]);
    setBatches([]);
    setFormOpen(false);
  };

  const openCreate = () => {
    if (!can("create")) return;

    setEditing(null);

    const blank = {
      ...EMPTY_FORM,
      assignedAt: toDateTimeLocal(new Date()),
    };

    initialForm.current = JSON.stringify(blank);
    setForm(blank);
    setStep(0);

    setSelectedFiles([]);
    setSubjects([]);
    setBatches([]);
    setFormOpen(true);
  };

  const openEdit = async (item) => {
    if (!can("update") || item.status !== "Draft") {
      return;
    }

    try {
      const response = await getAssignment(item.id);
      const assignment = getRoot(response);

      setEditing(assignment);

      const loaded = {
        title: assignment.title || "",
        description: assignment.description || "",
        instructions: assignment.instructions || "",
        course_id: assignment.course?.id || "",
        subject_id: assignment.subject?.id || "",
        batch_ids: (assignment.batches || []).map(
          (batch) => String(batch.id)
        ),
        total_marks: String(
          assignment.total_marks ?? 100
        ),
        assignedAt: toDateTimeLocal(
          assignment.assignedAt
        ),
        dueAt: toDateTimeLocal(
          assignment.dueAt
        ),
        allowLateSubmission: Boolean(
          assignment.allowLateSubmission
        ),
        allowResubmission: Boolean(
          assignment.allowResubmission
        ),
      };

      initialForm.current = JSON.stringify(loaded);
      setForm(loaded);
      setStep(0);

      setSelectedFiles([]);
      setFormOpen(true);

      await loadCourseRelations(
        assignment.course?.id,
        assignment.subject?.id || "",
        (assignment.batches || []).map(
          (batch) => String(batch.id)
        )
      );
    } catch (error) {
      notification.error(getApiErrorMessage(error));
    }
  };

  const handleCourseChange = async (courseId) => {
    setForm((current) => ({
      ...current,
      course_id: courseId,
      subject_id: "",
      batch_ids: [],
    }));

    await loadCourseRelations(courseId);
  };

  const toggleBatch = (batchId) => {
    setForm((current) => {
      const exists = current.batch_ids.includes(
        String(batchId)
      );

      return {
        ...current,
        batch_ids: exists
          ? current.batch_ids.filter(
              (id) => id !== String(batchId)
            )
          : [...current.batch_ids, String(batchId)],
      };
    });
  };

  // --------------------------------------------------
  // VALIDATION
  // --------------------------------------------------

  const validateForm = () => {
    if (form.title.trim().length < 2) {
      return "Please enter an assignment title (at least 2 characters).";
    }

    if (!form.course_id) {
      return "Please select a course.";
    }

    if (
      !form.total_marks ||
      Number(form.total_marks) <= 0
    ) {
      return "Total marks must be greater than zero.";
    }

    if (!form.assignedAt || !form.dueAt) {
      return "Please select the assigned date and due date.";
    }

    if (
      new Date(form.dueAt) <= new Date(form.assignedAt)
    ) {
      return "Due date must be later than the assigned date.";
    }

    if (selectedFiles.length > 10) {
      return "You can upload a maximum of 10 files at a time.";
    }

    const maxSize = 20 * 1024 * 1024;
    const allowed =
      /\.(pdf|doc|docx|jpg|jpeg|png|webp|zip)$/i;

    for (const file of selectedFiles) {
      if (!allowed.test(file.name)) {
        return `Unsupported file type: ${file.name}`;
      }

      if (file.size > maxSize) {
        return `${file.name} exceeds the 20 MB file limit.`;
      }
    }

    return "";
  };

  // --------------------------------------------------
  // STEPS
  // --------------------------------------------------

  const stepError = (index) => {
    if (index === 0 && form.title.trim().length < 2) {
      return "Please enter an assignment title (at least 2 characters).";
    }

    if (index === 1 && !form.course_id) {
      return "Please select a course.";
    }

    if (index === 2) {
      if (!(Number(form.total_marks) > 0)) {
        return "Total marks must be greater than zero.";
      }

      if (!form.assignedAt || !form.dueAt) {
        return "Please select the assigned date and due date.";
      }

      if (new Date(form.dueAt) <= new Date(form.assignedAt)) {
        return "Due date must be later than the assigned date.";
      }
    }

    return "";
  };

  // Moving forward checks every step before the target.
  const goToStep = (target) => {
    for (let index = 0; index < target; index += 1) {
      const message = stepError(index);

      if (message) {
        setStep(index);
        notification.warning(message);
        return;
      }
    }

    setStep(target);
  };

  const handleFormSubmit = (event) => {
    if (step < STEPS.length - 1) {
      event.preventDefault();
      goToStep(step + 1);
      return;
    }

    handleSubmit(event);
  };

  const requestClose = async () => {
    if (saving) return;

    const changed =
      JSON.stringify(form) !== initialForm.current ||
      selectedFiles.length > 0;

    if (changed) {
      const discard = await notification.confirm({
        title: "Discard changes?",
        text: "Your unsaved changes will be lost.",
        icon: "warning",
        confirmText: "Discard",
        confirmButtonColor: "#dc2626",
      });

      if (!discard) return;
    }

    resetForm();
  };

  const updateField = (name, value) => {
    setForm((current) => ({ ...current, [name]: value }));
  };

  const setDueAfter = (days) => {
    const date = form.assignedAt ? new Date(form.assignedAt) : new Date();
    date.setDate(date.getDate() + days);
    updateField("dueAt", toDateTimeLocal(date));
  };

  // --------------------------------------------------
  // FORM DATA
  // --------------------------------------------------

  const makePayload = () => {
    const data = new FormData();

    data.append("title", form.title.trim());
    data.append("description", form.description.trim());
    data.append("instructions", form.instructions.trim());
    data.append("course_id", form.course_id);
    data.append("subject_id", form.subject_id || "");

    data.append(
      "batch_ids",
      JSON.stringify(form.batch_ids)
    );

    data.append(
      "total_marks",
      String(Number(form.total_marks))
    );

    data.append(
      "assignedAt",
      new Date(form.assignedAt).toISOString()
    );

    data.append(
      "dueAt",
      new Date(form.dueAt).toISOString()
    );

    data.append(
      "allowLateSubmission",
      String(form.allowLateSubmission)
    );

    data.append(
      "allowResubmission",
      String(form.allowResubmission)
    );

    selectedFiles.forEach((file) => {
      data.append("attachments", file);
    });

    return data;
  };

  // --------------------------------------------------
  // CREATE / UPDATE
  // --------------------------------------------------

  const handleSubmit = async (event) => {
    event.preventDefault();

    const validationError = validateForm();

    if (validationError) {
      notification.warning(validationError);
      return;
    }

    setSaving(true);

    try {
      const payload = makePayload();

      if (editing) {
        await updateAssignment(editing.id, payload);

        notification.success(
          "Assignment updated successfully."
        );
      } else {
        await createAssignment(payload);

        notification.success(
          "Assignment created successfully as Draft."
        );
      }

      resetForm();
      await loadAssignments();

    } catch (error) {
      notification.error(getApiErrorMessage(error));
    } finally {
      setSaving(false);
    }
  };

  // --------------------------------------------------
  // PUBLISH
  // --------------------------------------------------

  const handlePublish = async (item) => {
    if (!can("publish") || item.status !== "Draft") {
      return;
    }

    const confirmed = await notification.confirmPublish(
      `"${item.title}"`
    );

    if (!confirmed) return;

    setActionId(item.id);

    try {
      await updateAssignmentStatus(
        item.id,
        "Published"
      );

      notification.success(
        "Assignment published successfully."
      );

      await loadAssignments();

    } catch (error) {
      notification.error(getApiErrorMessage(error));
    } finally {
      setActionId("");
    }
  };

  // --------------------------------------------------
  // ARCHIVE
  // --------------------------------------------------

  const handleArchive = async (item) => {
    if (!can("publish") || item.status !== "Published") {
      return;
    }

    const confirmed = await notification.confirmArchive(
      `"${item.title}"`
    );

    if (!confirmed) return;

    setActionId(item.id);

    try {
      await updateAssignmentStatus(
        item.id,
        "Archived"
      );

      notification.success(
        "Assignment archived successfully."
      );

      await loadAssignments();

    } catch (error) {
      notification.error(getApiErrorMessage(error));
    } finally {
      setActionId("");
    }
  };

  // --------------------------------------------------
  // DELETE DRAFT
  // --------------------------------------------------

  const handleDelete = async (item) => {
    if (!can("delete") || item.status !== "Draft") {
      return;
    }

    const confirmed = await notification.confirmDelete(
      `draft assignment "${item.title}"`
    );

    if (!confirmed) return;

    setActionId(item.id);

    try {
      await deleteAssignment(item.id);

      notification.success(
        "Draft assignment deleted successfully."
      );

      if (assignments.length === 1 && page > 1) {
        setPage((current) => current - 1);
      } else {
        await loadAssignments();
      }

    } catch (error) {
      notification.error(getApiErrorMessage(error));
    } finally {
      setActionId("");
    }
  };

  // --------------------------------------------------
  // REMOVE ATTACHMENT
  // --------------------------------------------------

  const handleRemoveAttachment = async (file) => {
    if (!editing || !can("update")) return;

    const confirmed = await notification.confirm({
      title: "Remove attachment?",
      text: `Remove "${file.originalName}" from this assignment?`,
      icon: "warning",
      confirmText: "Yes",
      confirmButtonColor: "#dc2626",
    });

    if (!confirmed) return;

    setActionId(file.id);

    try {
      await removeAssignmentAttachment(
        editing.id,
        file.id
      );

      const response = await getAssignment(editing.id);
      const refreshed = getRoot(response);

      setEditing(refreshed);

      notification.success(
        "Attachment removed successfully."
      );

      await loadAssignments();

    } catch (error) {
      notification.error(getApiErrorMessage(error));
    } finally {
      setActionId("");
    }
  };

  // --------------------------------------------------
  // DOWNLOAD ATTACHMENT
  // --------------------------------------------------

  const handleDownload = async (assignment, file) => {
    setActionId(file.id);

    try {
      const response = await downloadAssignmentFile(
        assignment.id,
        file.id
      );

      saveBlob(
        response.data,
        file.originalName
      );

    } catch (error) {
      notification.error(getApiErrorMessage(error));
    } finally {
      setActionId("");
    }
  };

  // --------------------------------------------------
  // LIST HELPERS
  // --------------------------------------------------

  const statusTabs = [
    { value: "", label: "All", tone: "success", count: stats.total, icon: FiFileText },
    { value: "Draft", label: "Drafts", tone: "purple", count: stats.drafts, icon: FiEdit2 },
    { value: "Published", label: "Published", tone: "danger", count: stats.published, icon: FiCheckCircle },
    { value: "Archived", label: "Archived", tone: "warning", count: stats.archived, icon: FiArchive },
  ];

  const isFiltered = Boolean(search || statusFilter || courseFilter);

  const clearFilters = () => {
    setSearch("");
    setStatusFilter("");
    setCourseFilter("");
  };

  const renderActions = (item) => {
    const busy = actionId === item.id;
    const buttons = [];

    if (item.status === "Draft") {
      if (can("publish")) {
        buttons.push(
          <button
            key="publish"
            type="button"
            className="am-btn am-primary"
            onClick={() => handlePublish(item)}
            disabled={busy}
          >
            <FiSend /> Publish
          </button>
        );
      }

      if (can("update")) {
        buttons.push(
          <button
            key="edit"
            type="button"
            className="am-btn"
            onClick={() => openEdit(item)}
            disabled={busy}
          >
            <FiEdit2 /> Edit
          </button>
        );
      }

      if (can("delete")) {
        buttons.push(
          <button
            key="delete"
            type="button"
            className="am-btn am-danger"
            onClick={() => handleDelete(item)}
            disabled={busy}
          >
            <FiTrash2 /> Delete
          </button>
        );
      }
    }

    if (item.status === "Published") {
      if (user?.role === "admin" && can("submissions.view")) {
        buttons.push(
          <button
            key="submissions"
            type="button"
            className="am-btn am-primary"
            onClick={() =>
              navigate(`/admin/assignments/${item.id}/submissions`)
            }
            disabled={busy}
          >
            <FiUsers /> View Submissions
          </button>
        );
      }

      if (can("publish")) {
        buttons.push(
          <button
            key="archive"
            type="button"
            className="am-btn"
            onClick={() => handleArchive(item)}
            disabled={busy}
          >
            <FiArchive /> Archive
          </button>
        );
      }
    }

    return buttons.length ? (
      buttons
    ) : (
      <span className="am-muted">No actions available</span>
    );
  };

  // --------------------------------------------------
  // RENDER
  // --------------------------------------------------

  return (
    <div className="am-page">
      {/* PAGE HEADER */}

      <div class="page-header">
        <div>
         <h1>Assignments</h1>
          <p>Create a draft, publish it, then check student submissions.</p>
        
        </div>
         <div className="am-header-actions">
          <button
            type="button"
            className="themebtn themebtnline"
            onClick={loadAssignments}
            disabled={loading}
          >
            <FiRefreshCw className={loading ? "am-spin" : ""} />
            Refresh
          </button>

          {can("create") && (
            <button
              type="button"
              className="themebtn"
              onClick={openCreate}
            >
              <FiPlus /> Create Assignment
            </button>
          )}
        </div>
        </div>

      {/* STATUS CARDS (click to filter) */}

           {/* STATUS CARDS (click to filter) */}

      <div className="am-stats" role="group" aria-label="Filter by status">
        {statusTabs.map(({ value, label, tone, count, icon: Icon }) => (
          <article
            key={label}
            className={`dashboard-stat-card card-${tone} am-stat-${label.toLowerCase()} ${
              statusFilter === value ? "active" : ""
            }`}
            role="button"
            tabIndex={0}
            aria-pressed={statusFilter === value}
            onClick={() => setStatusFilter(value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" || event.key === " ") {
                event.preventDefault();
                setStatusFilter(value);
              }
            }}
          >
            <div className="stat-card-top">
              <div className={`stat-icon stat-icon-${tone}`}>
                <Icon />
              </div>
            </div>

            <div className="stat-card-body">
              <span className="stat-card-title">{label}</span>
              <strong className="stat-card-value">{count ?? 0}</strong>
            </div>
          </article>
        ))}
      </div>

      {/* SEARCH AND COURSE FILTER */}

      <div className="am-filters">
        <div className="am-search">
          <FiSearch />
          <input
            type="search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search by assignment title"
            aria-label="Search assignments"
          />
        </div>

        <select
          value={courseFilter}
          onChange={(event) => setCourseFilter(event.target.value)}
          aria-label="Filter by course"
        >
          <option value="">All courses</option>
          {courses.map((course) => (
            <option key={getId(course)} value={getId(course)}>
              {course.courseTitle || course.title || "Course"}
            </option>
          ))}
        </select>

        {isFiltered && (
          <button type="button" className="am-btn" onClick={clearFilters}>
            <FiX /> Clear
          </button>
        )}
      </div>

      {/* ASSIGNMENT LIST */}

      {loading ? (
        <div className="am-empty">Loading assignments...</div>
      ) : assignments.length === 0 ? (
        <div className="am-empty">
          <FiBookOpen />
          <strong>No assignments found</strong>
          <span>
            {isFiltered
              ? "Try a different search or clear the filters."
              : "Create your first assignment to get started."}
          </span>
        </div>
      ) : (
        <ul className="am-list">
          {assignments.map((item) => {
            const note = deadlineNote(item);
            const status = item.status?.toLowerCase();

            return (
              <li key={item.id} className={`am-item am-${status}`}>
                <div className="am-main">
                  <i className="am-icon">
                    <FiFileText />
                  </i>
                  <div>
                    <h3>
                      {item.title} <span className="am-status">{item.status}</span>
                    </h3>
                    <p>
                      {item.course?.title || "—"} ·{" "}
                      {item.subject?.name || "General assignment"}
                    </p>
                    <small>{NEXT_STEP[item.status]}</small>
                  </div>
                </div>

                <dl className="am-meta">
                  <div>
                    <dt>
                      <FiCalendar /> Due date
                    </dt>
                    <dd>{formatDate(item.dueAt)}</dd>
                    {note && (
                      <dd className={`am-note am-${note.tone}`}>{note.text}</dd>
                    )}
                  </div>
                  <div>
                    <dt>
                      <FiUsers /> Batches
                    </dt>
                    <dd>
                      {item.batches?.length
                        ? item.batches.map((batch) => batch.name).join(", ")
                        : "All eligible batches"}
                    </dd>
                  </div>
                  <div>
                    <dt>
                      <FiFileText /> Marks / Files
                    </dt>
                    <dd>
                      {item.total_marks} marks ·{" "}
                      {item.attachments?.length || 0} file(s)
                    </dd>
                  </div>
                </dl>

                <div className="am-actions">{renderActions(item)}</div>
              </li>
            );
          })}
        </ul>
      )}

      {/* SHARED PAGINATION */}

      <Pagination
        page={page}
        totalPages={pagination.totalPages || 0}
        total={pagination.total || 0}
        itemCount={assignments.length}
        itemLabel="assignments"
        limit={limit}
        loading={loading}
        onPageChange={setPage}
        onLimitChange={(nextLimit) => {
          setLimit(nextLimit);
          setPage(1);
        }}
      />

      {/* CREATE / EDIT MODAL */}

      {formOpen && (
        <div className="aw-backdrop">
          <div
            className="aw-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="aw-title"
          >
            {/* SIDEBAR STEPS */}

            <aside className="aw-side">
              <h2 id="aw-title">
                {editing ? "Edit Assignment" : "New Assignment"}
              </h2>
              <p>
                {editing
                  ? "Update your draft."
                  : "It is saved as a draft first."}
              </p>

              <ol>
                {STEPS.map((item, index) => {
                  const done = index < step && !stepError(index);

                  return (
                    <li key={item.title}>
                      <button
                        type="button"
                        className={`${index === step ? "active" : ""} ${
                          done ? "done" : ""
                        }`}
                        aria-current={index === step ? "step" : undefined}
                        onClick={() => goToStep(index)}
                        disabled={saving}
                      >
                        <b>{done ? <FiCheck /> : index + 1}</b>
                        <span>
                          <strong>{item.title}</strong>
                          <small>{item.hint}</small>
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ol>
            </aside>

            <form className="aw-main" onSubmit={handleFormSubmit} noValidate>
              <div className="aw-head">
                <div>
                  <span>
                    Step {step + 1} of {STEPS.length}
                  </span>
                  <h3>{STEPS[step].title}</h3>
                </div>

                <button
                  type="button"
                  className="aw-close"
                  onClick={requestClose}
                  disabled={saving}
                  aria-label="Close"
                >
                  <FiX />
                </button>
              </div>

              <div className="aw-progress">
                <i style={{ width: `${((step + 1) / STEPS.length) * 100}%` }} />
              </div>

              <div className="aw-body">
                {step === 0 && (
                  <>
                    <label className="aw-field">
                      <span>
                        Assignment title <b>*</b>
                      </span>
                      <input
                        value={form.title}
                        maxLength={200}
                        onChange={(event) =>
                          updateField("title", event.target.value)
                        }
                        placeholder="e.g. React JS Module Assignment"
                        disabled={saving}
                        autoFocus
                      />
                      <small>{form.title.length}/200 characters</small>
                    </label>

                    <label className="aw-field">
                      <span>Short description</span>
                      <textarea
                        rows="3"
                        maxLength={10000}
                        value={form.description}
                        onChange={(event) =>
                          updateField("description", event.target.value)
                        }
                        placeholder="What is this assignment about?"
                        disabled={saving}
                      />
                    </label>

                    <label className="aw-field">
                      <span>Instructions for students</span>
                      <textarea
                        rows="5"
                        maxLength={15000}
                        value={form.instructions}
                        onChange={(event) =>
                          updateField("instructions", event.target.value)
                        }
                        placeholder="What should students complete and submit?"
                        disabled={saving}
                      />
                    </label>
                  </>
                )}

                {step === 1 && (
                  <>
                    <div className="aw-row">
                      <label className="aw-field">
                        <span>
                          Course <b>*</b>
                        </span>
                        <select
                          value={form.course_id}
                          onChange={(event) =>
                            handleCourseChange(event.target.value)
                          }
                          disabled={saving}
                        >
                          <option value="">Select course</option>
                          {courses.map((course) => (
                            <option key={getId(course)} value={getId(course)}>
                              {course.courseTitle || course.title}
                            </option>
                          ))}
                        </select>
                      </label>

                      <label className="aw-field">
                        <span>Subject (optional)</span>
                        <select
                          value={form.subject_id}
                          onChange={(event) =>
                            updateField("subject_id", event.target.value)
                          }
                          disabled={
                            !form.course_id || loadingRelations || saving
                          }
                        >
                          <option value="">General course assignment</option>
                          {subjects.map((subject) => (
                            <option key={getId(subject)} value={getId(subject)}>
                              {subject.subjectName}
                              {subject.subjectCode
                                ? ` (${subject.subjectCode})`
                                : ""}
                            </option>
                          ))}
                        </select>
                      </label>
                    </div>

                    <div className="aw-field">
                      <span>Batches (optional)</span>

                      {!form.course_id ? (
                        <p className="aw-hint">Select a course first.</p>
                      ) : loadingRelations ? (
                        <p className="aw-hint">Loading batches...</p>
                      ) : batches.length === 0 ? (
                        <p className="aw-hint">
                          No batches found for this course.
                        </p>
                      ) : (
                        <div className="aw-batches">
                          {batches.map((batch) => {
                            const id = getId(batch);
                            const checked = form.batch_ids.includes(id);

                            return (
                              <label
                                key={id}
                                className={checked ? "checked" : ""}
                              >
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  onChange={() => toggleBatch(id)}
                                  disabled={saving}
                                />
                                <span>
                                  {batch.batch_name || batch.name || "Batch"}
                                  {batch.status && (
                                    <small>{batch.status}</small>
                                  )}
                                </span>
                              </label>
                            );
                          })}
                        </div>
                      )}

                      <p className="aw-info">
                        <FiUsers />
                        {form.batch_ids.length
                          ? `${form.batch_ids.length} batch(es) selected.`
                          : "No batch selected: all eligible students of the course get it."}
                      </p>
                    </div>
                  </>
                )}

                {step === 2 && (
                  <>
                    <div className="aw-field">
                      <label htmlFor="aw-marks">
                        Total marks <b>*</b>
                      </label>
                      <input
                        id="aw-marks"
                        type="number"
                        min="0.01"
                        max="100000"
                        step="0.01"
                        value={form.total_marks}
                        onChange={(event) =>
                          updateField("total_marks", event.target.value)
                        }
                        disabled={saving}
                      />
                      <div className="aw-chips">
                        {MARK_PRESETS.map((value) => (
                          <button
                            key={value}
                            type="button"
                            className={
                              Number(form.total_marks) === value ? "active" : ""
                            }
                            onClick={() =>
                              updateField("total_marks", String(value))
                            }
                            disabled={saving}
                          >
                            {value}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="aw-row">
                      <label className="aw-field">
                        <span>
                          Assigned date <b>*</b>
                        </span>
                        <input
                          type="datetime-local"
                          value={form.assignedAt}
                          onChange={(event) =>
                            updateField("assignedAt", event.target.value)
                          }
                          disabled={saving}
                        />
                      </label>

                      <label className="aw-field">
                        <span>
                          Submission deadline <b>*</b>
                        </span>
                        <input
                          type="datetime-local"
                          value={form.dueAt}
                          min={form.assignedAt}
                          onChange={(event) =>
                            updateField("dueAt", event.target.value)
                          }
                          disabled={saving}
                        />
                      </label>
                    </div>

                    <div className="aw-chips">
                      <span>Quick deadline:</span>
                      {DUE_PRESETS.map((days) => (
                        <button
                          key={days}
                          type="button"
                          onClick={() => setDueAfter(days)}
                          disabled={saving}
                        >
                          +{days} days
                        </button>
                      ))}
                    </div>

                    {[
                      [
                        "allowLateSubmission",
                        "Allow late submissions",
                        "Students can submit after the deadline.",
                      ],
                      [
                        "allowResubmission",
                        "Allow resubmission",
                        "Resubmission is also controlled individually by Admin.",
                      ],
                    ].map(([name, title, text]) => (
                      <label key={name} className="aw-switch">
                        <span>
                          <strong>{title}</strong>
                          <small>{text}</small>
                        </span>
                        <input
                          type="checkbox"
                          checked={form[name]}
                          onChange={(event) =>
                            updateField(name, event.target.checked)
                          }
                          disabled={saving}
                        />
                      </label>
                    ))}
                  </>
                )}

                {step === 3 && (
                  <>
                    {editing?.attachments?.map((file) => (
                      <div className="aw-file" key={file.id}>
                        <FiFileText />
                        <span>{file.originalName}</span>
                        <small>{formatSize(file.fileSize)}</small>
                        <button
                          type="button"
                          title="Download"
                          aria-label={`Download ${file.originalName}`}
                          onClick={() => handleDownload(editing, file)}
                          disabled={actionId === file.id}
                        >
                          <FiDownload />
                        </button>
                        <button
                          type="button"
                          title="Remove"
                          aria-label={`Remove ${file.originalName}`}
                          onClick={() => handleRemoveAttachment(file)}
                          disabled={actionId === file.id}
                        >
                          <FiTrash2 />
                        </button>
                      </div>
                    ))}

                    <label className="aw-upload">
                      <FiUpload />
                      <strong>Click to choose reference files</strong>
                      <span>
                        PDF, DOC, DOCX, JPG, PNG, WEBP or ZIP · Max 20 MB each
                      </span>
                      <input
                        type="file"
                        multiple
                        accept=".pdf,.doc,.docx,.jpg,.jpeg,.png,.webp,.zip"
                        onChange={(event) => {
                          const added = Array.from(event.target.files || []);
                          setSelectedFiles((current) => [...current, ...added]);
                          event.target.value = "";
                        }}
                        disabled={saving}
                      />
                    </label>

                    {selectedFiles.map((file, index) => (
                      <div className="aw-file" key={`${file.name}-${index}`}>
                        <FiFileText />
                        <span>{file.name}</span>
                        <small>{formatSize(file.size)}</small>
                        <button
                          type="button"
                          aria-label={`Remove ${file.name}`}
                          onClick={() =>
                            setSelectedFiles((current) =>
                              current.filter((_, i) => i !== index)
                            )
                          }
                          disabled={saving}
                        >
                          <FiX />
                        </button>
                      </div>
                    ))}

                    <h4>Review before saving</h4>
                    <dl className="aw-review">
                      <div>
                        <dt>Title</dt>
                        <dd>{form.title || "—"}</dd>
                      </div>
                      <div>
                        <dt>Course</dt>
                        <dd>
                          {courses.find((c) => getId(c) === form.course_id)
                            ?.courseTitle ||
                            courses.find((c) => getId(c) === form.course_id)
                              ?.title ||
                            editing?.course?.title ||
                            "—"}
                        </dd>
                      </div>
                      <div>
                        <dt>Batches</dt>
                        <dd>
                          {form.batch_ids.length
                            ? `${form.batch_ids.length} selected`
                            : "All eligible"}
                        </dd>
                      </div>
                      <div>
                        <dt>Total marks</dt>
                        <dd>{form.total_marks}</dd>
                      </div>
                      <div>
                        <dt>Deadline</dt>
                        <dd>{formatDate(form.dueAt)}</dd>
                      </div>
                      <div>
                        <dt>New files</dt>
                        <dd>{selectedFiles.length}</dd>
                      </div>
                    </dl>
                  </>
                )}
              </div>

              <div className="aw-footer">
                <button
                  type="button"
                  className="am-btn"
                  onClick={requestClose}
                  disabled={saving}
                >
                  Cancel
                </button>

                <div>
                  {step > 0 && (
                    <button
                      type="button"
                      className="am-btn"
                      onClick={() => setStep(step - 1)}
                      disabled={saving}
                    >
                      <FiArrowLeft /> Back
                    </button>
                  )}

                  {step < STEPS.length - 1 ? (
                    <button
                      key="next"
                      type="button"
                      className="am-btn am-primary"
                      onClick={() => goToStep(step + 1)}
                      disabled={loadingRelations}
                    >
                      Next <FiArrowRight />
                    </button>
                  ) : (
                    <button
                      key="save"
                      type="submit"
                      className="am-btn am-primary"
                      disabled={saving || loadingRelations}
                    >
                      <FiCheck />
                      {saving
                        ? "Saving..."
                        : editing
                          ? "Save Changes"
                          : "Save as Draft"}
                    </button>
                  )}
                </div>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}