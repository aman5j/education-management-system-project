import { useCallback, useEffect, useRef, useState } from "react";

import {
  FiBookOpen,
  FiCheckCircle,
  FiDownload,
  FiEdit2,
  FiEye,
  FiFileText,
  FiPlus,
  FiRotateCcw,
  FiRefreshCw,
  FiSearch,
  FiSend,
  FiTrash2,
  FiUpload,
  FiX,
} from "react-icons/fi";

import { getCourses, getCourse } from "../../../services/courseService";
import { getSubjects } from "../../../services/subjectService";

import {
  getNotes,
  createNote,
  updateNote,
  addNoteAttachments,
  removeNoteAttachment,
  updateNoteStatus,
  deleteNote,
  getNoteFile,
} from "../../../services/notesService";

import { useAuth } from "../../../context/AuthContext";
import { hasPermission } from "../../../utils/permissions";

import Pagination from "../../../components/common/Pagination";

import notification, {
  getApiErrorMessage,
} from "../../../utils/notification";

import "../../../styles/NotesManagement.css";

const EMPTY_FORM = {
  title: "",
  description: "",
  course_id: "",
  subject_id: "",
};

const DEFAULT_PAGINATION = {
  total: 0,
  page: 1,
  limit: 10,
  totalPages: 0,
};

const DEFAULT_STATS = {
  total: 0,
  published: 0,
  drafts: 0,
};

const getData = (response) =>
  response?.data?.data ?? response?.data ?? {};

const getArray = (response, key) => {
  const data = getData(response);
  return Array.isArray(data?.[key]) ? data[key] : [];
};

const formatDate = (value) => {
  if (!value) return "—";

  const date = new Date(value);

  if (Number.isNaN(date.getTime())) return "—";

  return date.toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
};

const formatSize = (bytes) => {
  if (!bytes) return "—";

  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(1)} KB`;
  }

  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
};

const ALLOWED_FILES = /\.(pdf|doc|docx|ppt|pptx|jpg|jpeg|png|webp)$/i;
const MAX_FILE_SIZE = 20 * 1024 * 1024;

const getCourseId = (course) =>
  String(course?._id || course?.id || "");

const getSubjectId = (subject) =>
  String(subject?._id || subject?.id || "");

export default function NotesManagement() {
  const { user } = useAuth();

  const can = (permission) =>
    hasPermission(user, `notes.${permission}`);

  // --------------------------------------------------
  // DATA
  // --------------------------------------------------

  const [notes, setNotes] = useState([]);
  const [courses, setCourses] = useState([]);

  // All subjects are used by the list filter.
  const [allSubjects, setAllSubjects] = useState([]);

  // Course-linked subjects are used by the form.
  const [formSubjects, setFormSubjects] = useState([]);

  const [stats, setStats] = useState(DEFAULT_STATS);

  // --------------------------------------------------
  // FORM
  // --------------------------------------------------

  const [form, setForm] = useState(EMPTY_FORM);
  const [selectedFiles, setSelectedFiles] = useState([]);
  const [editingNote, setEditingNote] = useState(null);
  const [formOpen, setFormOpen] = useState(false);
  const initialForm = useRef("");

  // --------------------------------------------------
  // FILTERS AND PAGINATION
  // --------------------------------------------------

  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");

  const [courseFilter, setCourseFilter] = useState("");
  const [subjectFilter, setSubjectFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState("");

  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(10);

  const [pagination, setPagination] = useState(
    DEFAULT_PAGINATION
  );

  // --------------------------------------------------
  // LOADING
  // --------------------------------------------------

  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [actionId, setActionId] = useState("");
  const [loadingSubjects, setLoadingSubjects] = useState(false);

  // --------------------------------------------------
  // LOAD COURSES
  // --------------------------------------------------

  const loadCourses = useCallback(async () => {
    try {
      const response = await getCourses({
        page: 1,
        limit: 100,
      });

      const root = getData(response);

      const courseList = Array.isArray(root)
        ? root
        : Array.isArray(root.courses)
          ? root.courses
          : [];

      setCourses(courseList);
    } catch (error) {
      setCourses([]);
      notification.error(getApiErrorMessage(error));
    }
  }, []);

  // --------------------------------------------------
  // LOAD SUBJECT OPTIONS FOR FILTER
  // --------------------------------------------------

  const loadAllSubjects = useCallback(async () => {
    try {
      const response = await getSubjects({
        page: 1,
        limit: 100,
        status: "Active",
      });

      const subjectList = getArray(response, "subjects");

      setAllSubjects(subjectList);
    } catch (error) {
      setAllSubjects([]);
      notification.error(getApiErrorMessage(error));
    }
  }, []);

  // --------------------------------------------------
  // LOAD NOTES
  // --------------------------------------------------

  const loadNotes = useCallback(async () => {
    setLoading(true);

    try {
      const params = {
        page,
        limit,
      };

      if (debouncedSearch.trim()) {
        params.search = debouncedSearch.trim();
      }

      if (courseFilter) {
        params.courseId = courseFilter;
      }

      if (subjectFilter) {
        params.subjectId = subjectFilter;
      }

      if (statusFilter) {
        params.status = statusFilter;
      }

      const response = await getNotes(params);
      const data = getData(response);

      setNotes(
        Array.isArray(data.notes) ? data.notes : []
      );

      setPagination(
        data.pagination || DEFAULT_PAGINATION
      );

      setStats(
        data.stats || DEFAULT_STATS
      );
    } catch (error) {
      notification.error(getApiErrorMessage(error));
      setNotes([]);
    } finally {
      setLoading(false);
    }
  }, [
    page,
    limit,
    debouncedSearch,
    courseFilter,
    subjectFilter,
    statusFilter,
  ]);

  useEffect(() => {
    loadCourses();
    loadAllSubjects();
  }, [loadCourses, loadAllSubjects]);

  useEffect(() => {
    loadNotes();
  }, [loadNotes]);

  // Debounce search to avoid an API request on every keystroke.
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(search);
    }, 350);

    return () => clearTimeout(timer);
  }, [search]);

  // Reset to first page when filters change.
  useEffect(() => {
    setPage(1);
  }, [
    debouncedSearch,
    courseFilter,
    subjectFilter,
    statusFilter,
    limit,
  ]);

  // --------------------------------------------------
  // LOAD COURSE SUBJECTS
  // --------------------------------------------------

  const loadCourseSubjects = async (
    courseId,
    selectedSubjectId = ""
  ) => {
    setFormSubjects([]);

    if (!courseId) return;

    setLoadingSubjects(true);

    try {
      const courseResponse = await getCourse(courseId);

      const root =
        courseResponse?.data?.data ??
        courseResponse?.data ??
        {};

      const course = root.course ?? root;

      const linked = Array.isArray(course?.subjects)
        ? course.subjects
        : [];

      const linkedIds = linked.map((item) =>
        String(
          typeof item === "object"
            ? item?._id || item?.id
            : item
        )
      );

      let subjectList = linked.filter(
        (item) => typeof item === "object"
      );

      // Resolve IDs when the course response does not populate subjects.
      if (linked.length && subjectList.length !== linked.length) {
        const response = await getSubjects({
          page: 1,
          limit: 100,
          status: "Active",
        });

        subjectList = getArray(response, "subjects").filter(
          (subject) => linkedIds.includes(getSubjectId(subject))
        );
      }

      // Ensure the currently assigned subject remains selectable.
      if (
        selectedSubjectId &&
        !subjectList.some(
          (subject) =>
            getSubjectId(subject) === String(selectedSubjectId)
        )
      ) {
        const response = await getSubjects({
          page: 1,
          limit: 100,
          status: "Active",
        });

        const all = getArray(response, "subjects");

        const selected = all.find(
          (subject) =>
            getSubjectId(subject) === String(selectedSubjectId)
        );

        if (selected) {
          subjectList.push(selected);
        }
      }

      setFormSubjects(
        subjectList.filter(
          (subject) => subject.status === "Active"
        )
      );
    } catch (error) {
      notification.error(getApiErrorMessage(error));
    } finally {
      setLoadingSubjects(false);
    }
  };

  // --------------------------------------------------
  // FORM ACTIONS
  // --------------------------------------------------

  const resetForm = () => {
    setForm(EMPTY_FORM);
    setSelectedFiles([]);
    setEditingNote(null);
    setFormSubjects([]);
    setFormOpen(false);
  };

  const openCreate = () => {
    setEditingNote(null);
    initialForm.current = JSON.stringify(EMPTY_FORM);
    setForm(EMPTY_FORM);
    setSelectedFiles([]);
    setFormSubjects([]);
    setFormOpen(true);
  };

  const openEdit = async (note) => {
    if (!can("update")) return;

    setEditingNote(note);

    const loaded = {
      title: note.title || "",
      description: note.description || "",
      course_id: note.course?.id || "",
      subject_id: note.subject?.id || "",
    };

    initialForm.current = JSON.stringify(loaded);
    setForm(loaded);

    setSelectedFiles([]);
    setFormOpen(true);

    await loadCourseSubjects(
      note.course?.id,
      note.subject?.id || ""
    );
  };

  const handleCourseChange = async (courseId) => {
    setForm((current) => ({
      ...current,
      course_id: courseId,
      subject_id: "",
    }));

    setFormSubjects([]);

    await loadCourseSubjects(courseId);
  };

  // --------------------------------------------------
  // CREATE / UPDATE NOTE
  // --------------------------------------------------

  const handleSubmit = async (event) => {
    event.preventDefault();

    if (!form.title.trim()) {
      notification.warning("Please enter a note title.");
      return;
    }

    if (!form.course_id) {
      notification.warning("Please select a course.");
      return;
    }

    if (!editingNote && selectedFiles.length === 0) {
      notification.warning(
        "Please select at least one attachment."
      );
      return;
    }

    if (selectedFiles.length > 10) {
      notification.warning(
        "You can upload a maximum of 10 files in one upload."
      );
      return;
    }

    for (const file of selectedFiles) {
      if (!ALLOWED_FILES.test(file.name)) {
        notification.warning(`Unsupported file type: ${file.name}`);
        return;
      }

      if (file.size > MAX_FILE_SIZE) {
        notification.warning(`${file.name} is larger than 20 MB.`);
        return;
      }
    }

    setSaving(true);

    try {
      const payload = {
        title: form.title.trim(),
        description: form.description.trim(),
        course_id: form.course_id,
        subject_id: form.subject_id || "",
      };

      if (editingNote) {
        await updateNote(editingNote.id, payload);

        if (selectedFiles.length > 0) {
          const fileData = new FormData();

          selectedFiles.forEach((file) => {
            fileData.append("attachments", file);
          });

          await addNoteAttachments(
            editingNote.id,
            fileData
          );
        }

        notification.success("Note updated successfully.");
      } else {
        const fileData = new FormData();

        Object.entries(payload).forEach(([key, value]) => {
          fileData.append(key, value);
        });

        selectedFiles.forEach((file) => {
          fileData.append("attachments", file);
        });

        await createNote(fileData);

        notification.success(
          "Note created successfully as Draft."
        );
      }

      resetForm();
      await loadNotes();
    } catch (error) {
      notification.error(getApiErrorMessage(error));
    } finally {
      setSaving(false);
    }
  };

  // --------------------------------------------------
  // REMOVE ATTACHMENT
  // --------------------------------------------------

  const handleRemoveAttachment = async (note, file) => {
    if (!can("update")) return;

    const confirmed = await notification.confirm({
      title: "Remove attachment?",
      text: `Remove "${file.originalName}" from this note?`,
      icon: "warning",
      confirmText: "Yes",
      confirmButtonColor: "#dc2626",
    });

    if (!confirmed) return;

    setActionId(note.id);

    try {
      await removeNoteAttachment(note.id, file.id);

      notification.success("Attachment removed successfully.");

      await loadNotes();

      // Refresh the edited note from the currently displayed page.
      if (editingNote?.id === note.id) {
        const response = await getNotes({
          page,
          limit,
        });

        const refreshedNotes = getArray(response, "notes");

        const refreshed = refreshedNotes.find(
          (item) => item.id === note.id
        );

        if (refreshed) {
          setEditingNote(refreshed);
        }
      }
    } catch (error) {
      notification.error(getApiErrorMessage(error));
    } finally {
      setActionId("");
    }
  };

  // --------------------------------------------------
  // PUBLISH / MOVE TO DRAFT
  // --------------------------------------------------

  const handleStatus = async (note, status) => {
    if (!can("publish")) return;

    let confirmed = false;

    if (status === "Published") {
      confirmed = await notification.confirmPublish(
        `"${note.title}"`
      );
    } else {
      confirmed = await notification.confirm({
        title: "Move note to Draft?",
        text: `"${note.title}" will no longer be available as a published note.`,
        icon: "warning",
        confirmText: "Yes",
        confirmButtonColor: "#d97706",
      });
    }

    if (!confirmed) return;

    setActionId(note.id);

    try {
      await updateNoteStatus(note.id, status);

      notification.success(
        status === "Published"
          ? "Note published successfully."
          : "Note moved to Draft successfully."
      );

      await loadNotes();
    } catch (error) {
      notification.error(getApiErrorMessage(error));
    } finally {
      setActionId("");
    }
  };

  // --------------------------------------------------
  // DELETE NOTE
  // --------------------------------------------------

  const handleDelete = async (note) => {
    if (!can("delete")) return;

    const confirmed = await notification.confirmDelete(
      `the note "${note.title}" and all its attachments`
    );

    if (!confirmed) return;

    setActionId(note.id);

    try {
      await deleteNote(note.id);

      notification.success(
        "Note and its attachments deleted successfully."
      );

      // If the last record on this page was deleted, move back.
      if (notes.length === 1 && page > 1) {
        setPage((current) => current - 1);
      } else {
        await loadNotes();
      }
    } catch (error) {
      notification.error(getApiErrorMessage(error));
    } finally {
      setActionId("");
    }
  };

  // --------------------------------------------------
  // VIEW / DOWNLOAD ATTACHMENT
  // --------------------------------------------------

  const handleFile = async (note, file, action) => {
    setActionId(note.id);

    try {
      const response = await getNoteFile(
        note.id,
        file.id,
        action
      );

      const blobUrl = URL.createObjectURL(response.data);

      if (action === "download") {
        const anchor = document.createElement("a");

        anchor.href = blobUrl;
        anchor.download =
          file.originalName || "note-attachment";

        document.body.appendChild(anchor);
        anchor.click();
        anchor.remove();

        window.setTimeout(() => {
          URL.revokeObjectURL(blobUrl);
        }, 1000);
      } else {
        const openedWindow = window.open(
          blobUrl,
          "_blank",
          "noopener,noreferrer"
        );

        if (!openedWindow) {
          notification.warning(
            "Your browser blocked the preview. Please allow pop-ups and try again."
          );
        }

        window.setTimeout(() => {
          URL.revokeObjectURL(blobUrl);
        }, 60000);
      }
    } catch (error) {
      notification.error(getApiErrorMessage(error));
    } finally {
      setActionId("");
    }
  };

  // --------------------------------------------------
  // HELPERS FOR THE NEW SCREEN
  // --------------------------------------------------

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

  const closeRef = useRef(requestClose);
  closeRef.current = requestClose;

  useEffect(() => {
    if (!formOpen) return undefined;

    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    const onKey = (event) => {
      if (event.key === "Escape") closeRef.current();
    };

    window.addEventListener("keydown", onKey);

    return () => {
      document.body.style.overflow = previous;
      window.removeEventListener("keydown", onKey);
    };
  }, [formOpen]);

  const addFiles = (fileList) => {
    const added = Array.from(fileList || []);
    setSelectedFiles((current) => [...current, ...added]);
  };

  const statusCards = [
    { value: "", label: "All notes", tone: "success", count: stats.total, icon: FiFileText },
    { value: "Published", label: "Published", tone: "purple", count: stats.published, icon: FiCheckCircle },
    { value: "Draft", label: "Drafts", tone: "warning", count: stats.drafts, icon: FiEdit2 },
  ];

  const isFiltered = Boolean(
    search || courseFilter || subjectFilter || statusFilter
  );

  const clearFilters = () => {
    setSearch("");
    setCourseFilter("");
    setSubjectFilter("");
    setStatusFilter("");
  };

  // --------------------------------------------------
  // REFRESH
  // --------------------------------------------------

  const handleRefresh = async () => {
    await Promise.all([
      loadNotes(),
      loadCourses(),
      loadAllSubjects(),
    ]);

    notification.success("Notes refreshed.");
  };

  // --------------------------------------------------
  // RENDER
  // --------------------------------------------------

  return (
    <main className="nm-page">
      <div className="page-header">
        <div>
          <h1>Notes</h1>
          <p>Upload study material, then publish it for students.</p>
        </div>

        <div className="nm-header-actions">
          <button
            type="button"
            className="themebtn themebtnline"
            onClick={handleRefresh}
            disabled={loading}
          >
            <FiRefreshCw className={loading ? "nm-spin" : ""} />
            Refresh
          </button>

          {can("create") && (
            <button type="button" className="themebtn" onClick={openCreate}>
              <FiPlus /> Add Note
            </button>
          )}
        </div>
      </div>

      {/* STATUS CARDS (click to filter) */}

      <div className="nm-stats" role="group" aria-label="Filter by status">
        {statusCards.map(({ value, label, tone, count, icon: Icon }) => (
          <article
            key={label}
            className={`dashboard-stat-card card-${tone} ${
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

     


      {/* NOTES LIST */}

     <div className="common-card">

      <div className="panel-header">
        <div>
          <h3>Notes Total ({pagination.total || 0})</h3>
                

        </div>

         {/* FILTERS */}

      <div className="nm-filters">
        <div className="input-search">
          <FiSearch />
          <input
            type="search"
            placeholder="Search by note title"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            aria-label="Search notes"
          />
        </div> 
 <div className="input-search">
        <select
          value={courseFilter}
          onChange={(event) => setCourseFilter(event.target.value)}
          aria-label="Filter by course"
        >
          <option value="">All courses</option>
          {courses.map((course) => (
            <option key={getCourseId(course)} value={getCourseId(course)}>
              {course.courseTitle}
            </option>
          ))}
        </select>
        </div>

      <div className="input-search">
          <select
          value={subjectFilter}
          onChange={(event) => setSubjectFilter(event.target.value)}
          aria-label="Filter by subject"
        >
          <option value="">All subjects</option>
          {allSubjects.map((subject) => (
            <option key={getSubjectId(subject)} value={getSubjectId(subject)}>
              {subject.subjectName}
            </option>
          ))}
        </select>
      </div>

       
      </div>

      </div>
       {loading ? (
        <div className="nm-empty">Loading notes...</div>
      ) : notes.length === 0 ? (
        <div className="nm-empty">
          <FiBookOpen />
          <strong>No notes found</strong>
          <span>
            {isFiltered
              ? "Try a different search or clear the filters."
              : "Click Add Note to upload your first study material."}
          </span>
        </div>
      ) : (
        <div className="nm-tablewrap">
            <div className="common-table-wrapper">
              <table className="nm-table common-table">
            <thead>
              <tr>
                <th>Note</th>
                <th>Course / Subject</th>
                <th>Files</th>
                <th>Status</th>
                <th>Created Date</th>
                <th className="nm-th-actions">Actions</th>
              </tr>
            </thead>

            <tbody>
              {notes.map((note) => {
                const published = note.status === "Published";
                const busy = actionId === note.id;
                const files = note.attachments || [];

                return (
                  <tr key={note.id}>
                    <td data-label="Note">
                      <div className="nm-note">
                      
                        <div>
                          <strong className="tabletitle">{note.title}</strong>
                          {note.description && (
                            <p className="nm-desc">{note.description}</p>
                          )}
                        </div>
                      </div>
                    </td>

                    <td data-label="Course / Subject">
                      <span className="nm-course tabletitle">{note.course?.title || "—"}</span>
                      <small className="nm-sub">
                        {note.subject?.name || "General course note"}
                      </small>
                    </td>

                    <td data-label="Files">
                      {files.length === 0 ? (
                        <span className="nm-muted">No files</span>
                      ) : (
                        <div className="nm-files">
                          {files.map((file) => (
                            <span className="nm-file" key={file.id}>
                              <FiFileText />
                              <em title={file.originalName}>{file.originalName}</em>
                              <button
                                type="button"
                                title="View"
                                aria-label={`View ${file.originalName}`}
                                onClick={() => handleFile(note, file, "view")}
                                disabled={busy}
                              >
                                <FiEye />
                              </button>
                              <button
                                type="button"
                                title="Download"
                                aria-label={`Download ${file.originalName}`}
                                onClick={() => handleFile(note, file, "download")}
                                disabled={busy}
                              >
                                <FiDownload />
                              </button>
                            </span>
                          ))}
                        </div>
                      )}
                    </td>

                    <td data-label="Status">
                      <span
                        className={`nm-status ${
                          published ? "is-published" : "is-draft"
                        }`}
                      >
                        {note.status}
                      </span>
                    </td>

                    <td data-label="Added">{formatDate(note.createdAt)}</td>

                    <td data-label="Actions">
                      <div className="nm-actions">
                        {can("publish") && (
                          <button
                            type="button"
                            className={` tablebtn pending ${published ? "" : "nm-primary"}`}
                            onClick={() =>
                              handleStatus(note, published ? "Draft" : "Published")
                            }
                            disabled={busy}
                          >
                            {published ? <FiRotateCcw /> : <FiSend />}
                            {published ? "Move to Draft" : "Publish"}
                          </button>
                        )}

                        {can("update") && (
                          <button
                            type="button"
                            className="tablebtn accept"
                            onClick={() => openEdit(note)}
                            disabled={busy}
                          >
                            <FiEdit2 /> Edit
                          </button>
                        )}

                        {can("delete") && (
                          <button
                            type="button"
                            className="tablebtn cancle"
                            onClick={() => handleDelete(note)}
                            disabled={busy}
                          >
                            <FiTrash2 /> Delete
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
            </div>
        </div>
      )}

       <Pagination
        page={page}
        totalPages={pagination.totalPages || 0}
        total={pagination.total || 0}
        itemCount={notes.length}
        itemLabel="notes"
        limit={limit}
        loading={loading}
        onPageChange={setPage}
        onLimitChange={(nextLimit) => {
          setLimit(nextLimit);
          setPage(1);
        }}
      />
     </div>

     


      {/* ADD / EDIT POPUP */}

      {formOpen && (
        <div
          className="nm-backdrop"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) requestClose();
          }}
        >
          <form
            className="nm-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="nm-title"
            onSubmit={handleSubmit}
            noValidate
          >
            <div className="nm-modal-head">
              <div>
                <h2 id="nm-title">{editingNote ? "Edit Note" : "Add New Note"}</h2>
                <p>
                  {editingNote
                    ? "Update the details or add more files."
                    : "It is saved as a draft. Publish it when ready."}
                </p>
              </div>

              <button
                type="button"
                className="nm-close"
                onClick={requestClose}
                disabled={saving}
                aria-label="Close"
              >
                <FiX />
              </button>
            </div>

            <div className="nm-modal-body">
              <section>
                <h4>
                  <b>1</b> Note details
                </h4>

                <div className="input-felid ">
                  <label>
                    Note title <span className="required">*</span>
                  </label>
                  <input
                    value={form.title}
                    maxLength={200}
                    onChange={(event) =>
                      setForm((current) => ({
                        ...current,
                        title: event.target.value,
                      }))
                    }
                    placeholder="e.g. React Hooks - Chapter 3"
                    disabled={saving}
                    autoFocus
                  />
                </div>
<div className="gap-blank-15"></div>
               <div className="input-felid ">
                  <label>Description (optional)</label>
                  <textarea
                    rows={3}
                    maxLength={5000}
                    value={form.description}
                    onChange={(event) =>
                      setForm((current) => ({
                        ...current,
                        description: event.target.value,
                      }))
                    }
                    placeholder="A short description for students"
                    disabled={saving}
                  />
                </div>

              </section>

              <section>
                <h4>
                  <b>2</b> Who is it for?
                </h4>

                <div className="nm-row">
                 <div className="input-felid ">
                    <label>
                      Course <span className="required">*</span>
                    </label>
                    <select
                      value={form.course_id}
                      onChange={(event) =>
                        handleCourseChange(event.target.value)
                      }
                      disabled={saving || loadingSubjects}
                    >
                      <option value="">Select course</option>
                      {courses.map((course) => (
                        <option
                          key={getCourseId(course)}
                          value={getCourseId(course)}
                        >
                          {course.courseTitle}
                        </option>
                      ))}
                    </select>
                  </div>

                 <div className="input-felid ">
                    <label>Subject (optional)</label>
                    <select
                      value={form.subject_id}
                      onChange={(event) =>
                        setForm((current) => ({
                          ...current,
                          subject_id: event.target.value,
                        }))
                      }
                      disabled={!form.course_id || loadingSubjects || saving}
                    >
                      <option value="">
                        {loadingSubjects
                          ? "Loading subjects..."
                          : "General course note"}
                      </option>
                      {formSubjects.map((subject) => (
                        <option
                          key={getSubjectId(subject)}
                          value={getSubjectId(subject)}
                        >
                          {subject.subjectName}
                          {subject.subjectCode
                            ? ` (${subject.subjectCode})`
                            : ""}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              </section>

              <section>
                <h4>
                  <b>3</b> Files{" "}
                  {!editingNote && <i className="nm-req">at least 1 required</i>}
                </h4>

                {editingNote?.attachments?.map((file) => (
                  <div className="nm-row-file" key={file.id}>
                    <FiFileText />
                    <span>{file.originalName}</span>
                    <small>Already uploaded</small>
                    {can("update") && (
                      <button
                        type="button"
                        onClick={() =>
                          handleRemoveAttachment(editingNote, file)
                        }
                        disabled={actionId === editingNote.id}
                      >
                        <FiTrash2 /> Remove
                      </button>
                    )}
                  </div>
                ))}

                <label className="nm-upload">
                  <FiUpload />
                  <strong>
                    {editingNote
                      ? "Click to add more files"
                      : "Click to choose files"}
                  </strong>
                  <span>
                    PDF, DOC, PPT, JPG, PNG or WEBP · up to 10 files · 20 MB each
                  </span>
                  <input
                    type="file"
                    multiple
                    accept=".pdf,.doc,.docx,.ppt,.pptx,.jpg,.jpeg,.png,.webp"
                    onChange={(event) => {
                      addFiles(event.target.files);
                      event.target.value = "";
                    }}
                    disabled={saving}
                  />
                </label>

                {selectedFiles.map((file, index) => (
                  <div className="nm-row-file" key={`${file.name}-${index}`}>
                    <FiUpload />
                    <span>{file.name}</span>
                    <small>{formatSize(file.size)}</small>
                    <button
                      type="button"
                      onClick={() =>
                        setSelectedFiles((current) =>
                          current.filter((_, i) => i !== index)
                        )
                      }
                      disabled={saving}
                    >
                      <FiX /> Remove
                    </button>
                  </div>
                ))}
              </section>
            </div>

            <div className="nm-modal-foot">
              <button
                type="button"
                className="themebtn themebtnline"
                onClick={requestClose}
                disabled={saving}
              >
                Cancel
              </button>

              <button
                type="submit"
                className="themebtn"
                disabled={saving || loadingSubjects}
              >
                {saving
                  ? "Saving..."
                  : editingNote
                    ? "Update Note"
                    : "Save as Draft"}
              </button>
            </div>
          </form>
        </div>
      )}
    </main>
  );
}