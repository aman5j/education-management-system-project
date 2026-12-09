import { useCallback, useEffect, useRef, useState } from "react";
import {
  FiArrowLeft,
  FiBookOpen,
  FiCheckCircle,
  FiEdit2,
  FiFileText,
  FiPlus,
  FiRefreshCw,
  FiSave,
  FiSearch,
  FiTrash2,
  FiX,
} from "react-icons/fi";

import { getCourses, getCourse } from "../../../services/courseService";
import { getSubjects } from "../../../services/subjectService";

import {
  getPracticeTests,
  createPracticeTest,
  updatePracticeTest,
  updatePracticeTestStatus,
  deletePracticeTest,
} from "../../../services/practiceService";

import Pagination from "../../../components/common/Pagination";
import notification, {
  getApiErrorMessage,
} from "../../../utils/notification";

import "../../../styles/PracticeZone.css";


const DEFAULT_LIMIT = 10;
const SKELETON_ROWS = 6;

const EMPTY_FORM = {
  title: "",
  description: "",
  course_id: "",
  subject_id: "",
  totalQuestions: "10",
  durationMinutes: "20",
  marksPerQuestion: "1",
};

/* ---------------------------------------------------------
   Small helpers
--------------------------------------------------------- */

const unwrap = (response) => response?.data ?? response;

const getArray = (response, keys = []) => {
  const root = unwrap(response);
  const data = root?.data ?? root;

  if (Array.isArray(data)) return data;

  for (const key of keys) {
    if (Array.isArray(data?.[key])) return data[key];
  }

  return [];
};

const getId = (value) =>
  typeof value === "object" ? value?._id : value;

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

const getBadgeClass = (status) =>
  `pz-badge pz-badge-${String(status || "")
    .toLowerCase()
    .replace(/\s+/g, "-")}`;

const getInitialStats = () => ({
  total: 0,
  published: 0,
  draft: 0,
  archived: 0,
});

// Short plain-language hint shown on hover over each status badge.
const STATUS_HINT = {
  Published: "Students can attempt this test",
  Draft: "Not visible to students yet",
  Archived: "Hidden from students",
};

// Fetch the subjects linked to a course (shared by create + edit).
const fetchLinkedSubjects = async (courseId) => {
  const courseResponse = await getCourse(courseId);
  const root = unwrap(courseResponse);
  const course = root?.data?.course ?? root?.data ?? root;

  if (!Array.isArray(course?.subjects)) return [];

  // Subjects already populated as objects
  if (course.subjects.some((item) => typeof item === "object")) {
    return course.subjects;
  }

  // Subjects are only IDs: look them up
  const ids = course.subjects.map((item) => String(getId(item)));

  const response = await getSubjects({
    page: 1,
    limit: 100,
    status: "Active",
  });

  return getArray(response, ["subjects"]).filter((subject) =>
    ids.includes(String(subject._id))
  );
};

/* ---------------------------------------------------------
   Skeleton loader (table rows shown while tests are loading)
--------------------------------------------------------- */

function SkeletonRows() {
  return Array.from({ length: SKELETON_ROWS }).map((_, index) => (
    <tr key={`skeleton-${index}`} className="pz-skel-row" aria-hidden="true">
      <td>
        <span className="pz-skel pz-skel-xs" />
      </td>

      <td>
        <span className="pz-skel pz-skel-lg" />
        <span className="pz-skel pz-skel-sm" />
      </td>

      <td>
        <span className="pz-skel pz-skel-md" />
        <span className="pz-skel pz-skel-sm" />
      </td>

      <td>
        <span className="pz-skel pz-skel-xs" />
      </td>

      <td>
        <span className="pz-skel pz-skel-xs" />
      </td>

      <td>
        <span className="pz-skel pz-skel-xs" />
      </td>

      <td>
        <span className="pz-skel pz-skel-pill" />
      </td>

      <td>
        <span className="pz-skel pz-skel-md" />
      </td>

      <td>
        <div className="pz-row-actions">
          <span className="pz-skel pz-skel-btn" />
          <span className="pz-skel pz-skel-btn" />
          <span className="pz-skel pz-skel-btn" />
        </div>
      </td>
    </tr>
  ));
}

/* ---------------------------------------------------------
   Component
--------------------------------------------------------- */

export default function PracticeZone() {
  const [courses, setCourses] = useState([]);
  const [subjects, setSubjects] = useState([]);
  const [tests, setTests] = useState([]);

  const [form, setForm] = useState(EMPTY_FORM);
  const [editingId, setEditingId] = useState("");
  const [formOpen, setFormOpen] = useState(false);

  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("");

  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(DEFAULT_LIMIT);

  const [pagination, setPagination] = useState({
    page: 1,
    limit: DEFAULT_LIMIT,
    total: 0,
    totalPages: 0,
  });

  const [stats, setStats] = useState(getInitialStats);

  const [loading, setLoading] = useState(false);
  const [loadingCourses, setLoadingCourses] = useState(false);
  const [loadingSubjects, setLoadingSubjects] = useState(false);
  const [saving, setSaving] = useState(false);
  const [actionId, setActionId] = useState("");

  const [error, setError] = useState("");

  const formRef = useRef(null);

  const totalQuestions = Number(form.totalQuestions);
  const durationMinutes = Number(form.durationMinutes);
  const marksPerQuestion = Number(form.marksPerQuestion);

  const totalMarks =
    totalQuestions > 0 &&
    marksPerQuestion > 0 &&
    Number.isFinite(totalQuestions * marksPerQuestion)
      ? Number((totalQuestions * marksPerQuestion).toFixed(2))
      : 0;

  /* ----------------------- LOAD COURSES ----------------------- */

  const loadCourses = useCallback(async () => {
    setLoadingCourses(true);

    try {
      const response = await getCourses({ page: 1, limit: 100 });
      setCourses(getArray(response, ["courses"]));
    } catch (err) {
      setError(getApiErrorMessage(err));
    } finally {
      setLoadingCourses(false);
    }
  }, []);

  /* ------------------- LOAD PRACTICE TESTS -------------------- */
  // Server-side pagination, search and status filter

  const loadTests = useCallback(async () => {
    setLoading(true);
    setError("");

    try {
      const params = { page, limit };

      if (search.trim()) params.search = search.trim();
      if (statusFilter) params.status = statusFilter;

      const response = await getPracticeTests(params);
      const root = unwrap(response);
      const data = root?.data ?? root;

      setTests(Array.isArray(data?.tests) ? data.tests : []);

      setPagination({
        page: Number(data?.pagination?.page) || page,
        limit: Number(data?.pagination?.limit) || limit,
        total: Number(data?.pagination?.total) || 0,
        totalPages: Number(data?.pagination?.totalPages) || 0,
      });

      setStats({
        total: Number(data?.stats?.total) || 0,
        published: Number(data?.stats?.published) || 0,
        draft: Number(data?.stats?.draft) || 0,
        archived: Number(data?.stats?.archived) || 0,
      });
    } catch (err) {
      setError(getApiErrorMessage(err));
      setTests([]);
      setPagination({ page, limit, total: 0, totalPages: 0 });
    } finally {
      setLoading(false);
    }
  }, [page, limit, search, statusFilter]);

  useEffect(() => {
    loadCourses();
  }, [loadCourses]);

  useEffect(() => {
    loadTests();
  }, [loadTests]);

  // If the last record on the current page is deleted,
  // move back to the last page that still exists.
  useEffect(() => {
    const lastPage = Math.max(pagination.totalPages, 1);
    if (page > lastPage) setPage(lastPage);
  }, [page, pagination.totalPages]);

  // Bring the form into view when it opens.
  useEffect(() => {
    if (formOpen) {
      formRef.current?.scrollIntoView({
        behavior: "smooth",
        block: "start",
      });
    }
  }, [formOpen]);

  /* ------------------ COURSE / SUBJECT HANDLING ------------------ */

  const loadSubjectsForCourse = async (courseId) => {
    setSubjects([]);

    setForm((current) => ({
      ...current,
      course_id: courseId,
      subject_id: "",
    }));

    if (!courseId) return;

    setLoadingSubjects(true);
    setError("");

    try {
      const linked = await fetchLinkedSubjects(courseId);
      const active = linked.filter(
        (subject) => subject.status === "Active"
      );

      setSubjects(active);

      if (!active.length) {
        setError(
          "No active subjects found for this course. Add subjects to the course first."
        );
      }
    } catch (err) {
      setError(getApiErrorMessage(err));
    } finally {
      setLoadingSubjects(false);
    }
  };

  const loadSubjectsForEdit = async (courseId, selectedSubjectId) => {
    if (!courseId) return;

    setLoadingSubjects(true);

    try {
      const linked = [...(await fetchLinkedSubjects(courseId))];

      // Keep the already-selected subject available while editing.
      if (
        selectedSubjectId &&
        !linked.some(
          (subject) => String(subject._id) === String(selectedSubjectId)
        )
      ) {
        const response = await getSubjects({
          page: 1,
          limit: 100,
          status: "Active",
        });

        const selected = getArray(response, ["subjects"]).find(
          (subject) => String(subject._id) === String(selectedSubjectId)
        );

        if (selected) linked.push(selected);
      }

      setSubjects(linked.filter((subject) => subject.status === "Active"));
    } catch (err) {
      setError(getApiErrorMessage(err));
    } finally {
      setLoadingSubjects(false);
    }
  };

  /* ------------------------ FORM HANDLING ------------------------ */

  const resetForm = () => {
    setForm(EMPTY_FORM);
    setSubjects([]);
    setEditingId("");
    setFormOpen(false);
  };

  const openCreate = () => {
    resetForm();
    setError("");
    setFormOpen(true);
  };

  const openEdit = async (test) => {
    setError("");
    setEditingId(test._id);
    setFormOpen(true);

    const courseId = String(getId(test.course_id) || "");
    const subjectId = String(getId(test.subject_id) || "");

    setForm({
      title: test.title || "",
      description: test.description || "",
      course_id: courseId,
      subject_id: subjectId,
      totalQuestions: String(test.totalQuestions ?? 10),
      durationMinutes: String(test.durationMinutes ?? 20),
      marksPerQuestion: String(test.marksPerQuestion ?? 1),
    });

    await loadSubjectsForEdit(courseId, subjectId);
  };

  const handleChange = (event) => {
    const { name, value } = event.target;
    setForm((current) => ({ ...current, [name]: value }));
  };

  const validateForm = () => {
    if (!form.title.trim()) return "Please enter a test title.";

    if (form.title.trim().length > 150)
      return "Test title cannot exceed 150 characters.";

    if (form.description.length > 1000)
      return "Description cannot exceed 1000 characters.";

    if (!form.course_id || !form.subject_id)
      return "Please select a course and subject.";

    if (
      !Number.isInteger(totalQuestions) ||
      totalQuestions < 1 ||
      totalQuestions > 500
    )
      return "Questions must be between 1 and 500.";

    if (
      !Number.isInteger(durationMinutes) ||
      durationMinutes < 1 ||
      durationMinutes > 300
    )
      return "Duration must be between 1 and 300 minutes.";

    if (
      !Number.isFinite(marksPerQuestion) ||
      marksPerQuestion <= 0 ||
      marksPerQuestion > 1000
    )
      return "Marks per question must be greater than zero.";

    return "";
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    setError("");

    const validationError = validateForm();

    if (validationError) {
      notification.warning(validationError);
      return;
    }

    const payload = {
      title: form.title.trim(),
      description: form.description.trim(),
      course_id: form.course_id,
      subject_id: form.subject_id,
      totalQuestions,
      durationMinutes,
      marksPerQuestion,
    };

    setSaving(true);

    try {
      if (editingId) {
        await updatePracticeTest(editingId, payload);
        notification.success("Practice test updated successfully.");
      } else {
        await createPracticeTest(payload);
        notification.success(
          "Practice test created successfully as Draft."
        );
      }

      resetForm();
      setPage(1);

      // Changing page triggers a reload. If already on page 1, reload here.
      if (page === 1) {
        await loadTests();
      }
    } catch (err) {
      notification.error(getApiErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  /* ------------------------ STATUS ACTIONS ------------------------ */

  const handleStatusChange = async (test, status) => {
    let confirmed = false;
    let actionLabel = "";

    if (status === "Published") {
      confirmed = await notification.confirmPublish(`"${test.title}"`);
      actionLabel = "published";
    } else if (status === "Archived") {
      confirmed = await notification.confirmArchive(`"${test.title}"`);
      actionLabel = "archived";
    } else {
      confirmed = await notification.confirm({
        title: "Move test back to Draft?",
        text: `"${test.title}" will no longer be available to students.`,
        icon: "question",
        confirmText: "Yes",
        confirmButtonColor: "#d97706",
      });
      actionLabel = "moved to Draft";
    }

    if (!confirmed) return;

    setError("");
    setActionId(test._id);

    try {
      await updatePracticeTestStatus(test._id, status);
      notification.success(`Practice test ${actionLabel} successfully.`);
      await loadTests();
    } catch (err) {
      notification.error(getApiErrorMessage(err));
    } finally {
      setActionId("");
    }
  };

  /* ---------------------------- DELETE ---------------------------- */

  const handleDelete = async (test) => {
    const confirmed = await notification.confirmDelete(`"${test.title}"`);

    if (!confirmed) return;

    setError("");
    setActionId(test._id);

    try {
      await deletePracticeTest(test._id);
      notification.success("Practice test deleted successfully.");
      await loadTests();
    } catch (err) {
      notification.error(getApiErrorMessage(err));
    } finally {
      setActionId("");
    }
  };

  /* ------------------ SEARCH / FILTER / PAGINATION ------------------ */

  const handleSearchChange = (event) => {
    setSearch(event.target.value);
    setPage(1);
  };

  const handleTabChange = (value) => {
    setStatusFilter(value);
    setPage(1);
  };

  const handleLimitChange = (nextLimit) => {
    setLimit(nextLimit);
    setPage(1);
  };

  const totalPages = Math.max(pagination.totalPages, 1);
  const busy = Boolean(actionId) || saving || loading;

  const tabs = [
    { value: "", label: "All", count: stats.total },
    { value: "Published", label: "Published", count: stats.published },
    { value: "Draft", label: "Draft", count: stats.draft },
    { value: "Archived", label: "Archived", count: stats.archived },
  ];

  /* ------------------------------ UI ------------------------------ */

  return (
    <main className="pz-page">
      {/* ---------- Header ---------- */}
      {!formOpen && (
        <header className="page-header">
          <div>
            <h1>Practice Zone</h1>
            <p>
              Create practice tests for students. Questions are picked
              automatically from the subject's Question Bank.
            </p>
          </div>

          <div className="pz-header-actions">
            <button
              type="button"
              className="themebtn themebtnline"
              onClick={loadTests}
              disabled={loading}
            >
              <FiRefreshCw />
              Refresh
            </button>

            <button
              type="button"
              className="themebtn"
              onClick={openCreate}
              disabled={saving}
            >
              <FiPlus />
              New Practice Test
            </button>
          </div>
        </header>
      )}

      {/* ---------- Error ---------- */}
      {error && (
        <div className="pz-alert" role="alert">
          <span>{error}</span>

          <button
            type="button"
            onClick={() => setError("")}
            aria-label="Dismiss message"
          >
            <FiX />
          </button>
        </div>
      )}

      {/* ---------- Create / Edit form ---------- */}
      {formOpen && (

        
        <section className="pz-card " ref={formRef}>
           <div className="page-header">
            <div>
              <h1>
                {editingId ? "Edit Practice Test" : "New Practice Test"}
              </h1>
              <p>
                {editingId
                  ? "Change the details below and save."
                  : "Fill in the details below. The test is saved as a Draft, so students cannot see it until you publish it."}
              </p>
            </div>

            <button
              type="button"
              className="themebtn"
              onClick={resetForm}
              disabled={saving}
            >
              <FiArrowLeft />
              Back to list
            </button>
          </div>

          <form className="common-card" onSubmit={handleSubmit}>
            {/* Step 1 */}
            

           <div className="cardbody">
             <div className="pz-grid pz-grid-2">
              <div className="input-felid admission-form-full ">
                <label> Test title <span className="required">*</span></label>
                <input
                  name="title"
                  value={form.title}
                  onChange={handleChange}
                  maxLength={150}
                  placeholder="Example: HTML Fundamentals Practice"
                  required
                  disabled={saving}
                />
              </div>

              <div className="input-felid admission-form-full">
                <label>
                  Description <em>(optional)</em>
                </label>
                <textarea
                  name="description"
                  value={form.description}
                  onChange={handleChange}
                  rows={2}
                  maxLength={1000}
                  placeholder="A short note students will see about this test"
                  disabled={saving}
                />
              </div>

              <div className="input-felid">
                <label className="pz-label">
                  Course  <span className="required">*</span>
                </label>
                <select
                  value={form.course_id}
                  onChange={(event) =>
                    loadSubjectsForCourse(event.target.value)
                  }
                  disabled={loadingCourses || loadingSubjects || saving}
                  required
                >
                  <option value="">
                    {loadingCourses ? "Loading courses..." : "Choose a course"}
                  </option>

                  {courses.map((course) => (
                    <option key={course._id} value={course._id}>
                      {course.courseTitle}
                    </option>
                  ))}
                </select>
              </div>

              <div className="input-felid">
                <label >
                  Subject  <span className="required">*</span>
                </label>
                <select
                  name="subject_id"
                  value={form.subject_id}
                  onChange={handleChange}
                  disabled={!form.course_id || loadingSubjects || saving}
                  required
                >
                  <option value="">
                    {loadingSubjects
                      ? "Loading subjects..."
                      : form.course_id
                        ? "Choose a subject"
                        : "Choose a course first"}
                  </option>

                  {subjects.map((subject) => (
                    <option key={subject._id} value={subject._id}>
                      {subject.subjectName}
                      {subject.subjectCode ? ` (${subject.subjectCode})` : ""}
                    </option>
                  ))}
                </select>
              </div>

               <div className="input-felid">
                <label>
                  Number of questions<span className="required">*</span>
                </label>
                <input
                  type="number"
                  name="totalQuestions"
                  min="1"
                  max="500"
                  step="1"
                  value={form.totalQuestions}
                  onChange={handleChange}
                  required
                  disabled={saving}
                />
              </div>

              <div className="input-felid">
                <label >
                  Time limit (minutes) <span className="required">*</span>
                </label>
                <input
                  type="number"
                  name="durationMinutes"
                  min="1"
                  max="300"
                  step="1"
                  value={form.durationMinutes}
                  onChange={handleChange}
                  required
                  disabled={saving}
                />
              </div>

              <div className="input-felid">
                <label>
                  Marks for each question  <span className="required">*</span>
                </label>
                <input
                  type="number"
                  name="marksPerQuestion"
                  min="0.01"
                  max="1000"
                  step="any"
                  value={form.marksPerQuestion}
                  onChange={handleChange}
                  required
                  disabled={saving}
                />
              </div>
            </div>
           

          
            <p className="pz-note">
              <FiBookOpen />
              <span>
                The selected subject needs enough MCQs in its Question Bank.
                We check this when you save and when you publish.
              </span>
            </p>

           
           </div>
            <div className="pz-form-actions">
              <button
                type="submit"
                className="themebtn"
                disabled={
                  saving ||
                  loadingSubjects ||
                  !form.course_id ||
                  !form.subject_id ||
                  totalMarks <= 0
                }
              >
                {saving ? (
                  "Saving..."
                ) : editingId ? (
                  <>
                    <FiSave />
                    Save changes
                  </>
                ) : (
                  <>
                    <FiPlus />
                    Create test
                  </>
                )}
              </button>
            </div>
          </form>
        </section>
      )}

      {/* ---------- Tests list ---------- */}
      {!formOpen && (
        <section className="pz-card common-card">
          <div className="panel-header">
            <div
              className="student-profile__tabs"
              role="group"
              aria-label="Filter by status"
            >
              {tabs.map((tab) => (
                <button
                  key={tab.label}
                  type="button"
                  className={`pz-tab ${
                    statusFilter === tab.value ? "active" : ""
                  }`}
                  aria-pressed={statusFilter === tab.value}
                  onClick={() => handleTabChange(tab.value)}
                >
                  {tab.label}
                  <span>{tab.count}</span>
                </button>
              ))}
            </div>

            <div>
              <div className="input-search">
                <FiSearch />
                <input
                  type="search"
                  value={search}
                  onChange={handleSearchChange}
                  placeholder="Search by title, course or subject"
                  aria-label="Search practice tests"
                />
              </div>
            </div>
          </div>

          <div className="common-table-wrapper">
            <table className="common-table" aria-busy={loading}>
              <thead>
                <tr>
                  <th>Test</th>
                  <th>Course / Subject</th>
                  <th>Questions</th>
                  <th>Time</th>
                  <th>Total Marks</th>
                  <th>Status</th>
                  <th>Created</th>
                  <th>Actions</th>
                </tr>
              </thead>

              <tbody>
                {loading ? (
                  <SkeletonRows />
                ) : tests.length === 0 ? (
                  <tr>
                    <td colSpan="9" className="pz-empty">
                      <strong>
                        {search.trim() || statusFilter
                          ? "No tests match your search"
                          : "No practice tests yet"}
                      </strong>
                      {search.trim() || statusFilter
                        ? "Try a different word or choose another status tab."
                        : "Click “New Practice Test” to create your first one."}
                    </td>
                  </tr>
                ) : (
                  tests.map((test, index) => {
                    const isWorking = actionId === test._id;

                    return (
                      <tr key={test._id}>
                        

                        <td>
                          <strong className="tabletitle">{test.title}</strong>
                          {test.description && (
                            <small className="pz-cell-sub">
                              {test.description}
                            </small>
                          )}
                        </td>

                        <td>
                          <strong className="tabletitle">
                            {test.course_id?.courseTitle || "—"}
                          </strong>
                          <small className="pz-cell-sub">
                            {test.subject_id?.subjectName || "—"}
                          </small>
                        </td>

                        <td>{test.totalQuestions}</td>
                        <td>{test.durationMinutes} min</td>
                        <td>{test.totalMarks}</td>

                        <td>
                          <span
                            className={getBadgeClass(test.status)}
                            title={STATUS_HINT[test.status] || ""}
                          >
                            {test.status}
                          </span>
                        </td>

                        <td>{formatDate(test.createdAt)}</td>

                        <td>
                          <div className="pz-row-actions">
                            <button
                              type="button"
                              className="tablebtn pending"
                              onClick={() => openEdit(test)}
                              disabled={busy}
                            >
                              <FiEdit2 />
                              Edit
                            </button>

                            {test.status !== "Published" ? (
                              <button
                                type="button"
                                className="tablebtn accept"
                                onClick={() =>
                                  handleStatusChange(test, "Published")
                                }
                                disabled={busy}
                              >
                                <FiCheckCircle />
                                {isWorking ? "Please wait..." : "Publish"}
                              </button>
                            ) : (
                              <button
                                type="button"
                                className="tablebtn "
                                onClick={() =>
                                  handleStatusChange(test, "Draft")
                                }
                                disabled={busy}
                              >
                                <FiFileText />
                                {isWorking ? "Please wait..." : "Move to Draft"}
                              </button>
                            )}

                            <button
                              type="button"
                              className="tablebtn cancle"
                              onClick={() => handleDelete(test)}
                              disabled={busy}
                            >
                              <FiTrash2 />
                              Delete
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>

          <Pagination
            page={page}
            totalPages={totalPages}
            total={pagination.total}
            itemCount={tests.length}
            itemLabel="practice tests"
            limit={limit}
            loading={loading}
            onPageChange={setPage}
            onLimitChange={handleLimitChange}
          />
        </section>
      )}
    </main>
  );
}