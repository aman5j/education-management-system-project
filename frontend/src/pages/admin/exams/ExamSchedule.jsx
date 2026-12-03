import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  FiAlertCircle,
  FiBookOpen,
  FiCheck,
  FiCheckCircle,
  FiClipboard,
  FiEdit2,
  FiInfo,
  FiLayers,
  FiPlus,
  FiSearch,
  FiShuffle,
  FiTrash2,
  FiX,
} from "react-icons/fi";

import { getCourses, getCourse } from "../../../services/courseService";
import { getSubjects } from "../../../services/subjectService";
import { getSubjectQuestionBank } from "../../../services/subjectQuestionBankService";
import {
  getExams,
  createExam,
  updateExam,
  deleteExam,
} from "../../../services/examService";

import Pagination from "../../../components/common/Pagination";
import notification from "../../../utils/notification";

import "../../../styles/ExamSchedule.css";

const EMPTY_FORM = {
  course_id: "",
  totalQuestions: "10",
  totalMarks: "10",
  selectedQuestions: [],
};

/* ───────── helpers ───────── */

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

const getId = (value) => (typeof value === "object" ? value?._id : value);

const getErrorMessage = (error) =>
  error?.response?.data?.message ||
  error?.message ||
  "Something went wrong. Please try again.";

const getQuestionText = (question) =>
  question.questionText || "Untitled question";

const formatNumber = (value) => {
  const n = Number(value);
  return Number.isFinite(n) ? Number(n.toFixed(4)).toString() : "—";
};

// Loads the MCQs of every given subject and tags each with its subject info.
const fetchSubjectQuestions = async (subjectList) => {
  const results = await Promise.all(
    subjectList.map(async (subject) => {
      try {
        const response = await getSubjectQuestionBank(subject._id);

        return getArray(response, ["questions"]).map((question) => ({
          ...question,
          subject_id: subject._id,
          subjectName: subject.subjectName,
          subjectCode: subject.subjectCode,
        }));
      } catch {
        return [];
      }
    })
  );

  return results.flat();
};

const OPTION_KEYS = [
  ["A", "optionA"],
  ["B", "optionB"],
  ["C", "optionC"],
  ["D", "optionD"],
];

/* ───────── page ───────── */

export default function ExamSchedule() {
  const [courses, setCourses] = useState([]);
  const [exams, setExams] = useState([]);

  const [pagination, setPagination] = useState({ total: 0, totalPages: 1 });

  const [form, setForm] = useState(EMPTY_FORM);
  const [subjects, setSubjects] = useState([]);
  const [questions, setQuestions] = useState([]);

  const [search, setSearch] = useState("");
  const [subjectFilter, setSubjectFilter] = useState("all");
  const [courseSearch, setCourseSearch] = useState("");

  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(10);

  const [editingId, setEditingId] = useState("");
  const [formOpen, setFormOpen] = useState(false);

  const [loading, setLoading] = useState(false);
  const [loadingCourses, setLoadingCourses] = useState(false);
  const [loadingQuestions, setLoadingQuestions] = useState(false);
  const [saving, setSaving] = useState(false);

  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  const formRef = useRef(null);

  const totalQuestions = Number(form.totalQuestions);
  const totalMarks = Number(form.totalMarks);
  const selectedCount = form.selectedQuestions.length;

  const marksPerQuestion =
    totalQuestions > 0 && totalMarks > 0 ? totalMarks / totalQuestions : 0;

  const selectedKeys = useMemo(
    () =>
      new Set(
        form.selectedQuestions.map(
          (item) => `${item.subject_id}:${item.question_id}`
        )
      ),
    [form.selectedQuestions]
  );

  const filteredQuestions = useMemo(() => {
    const value = search.trim().toLowerCase();

    return questions.filter((item) => {
      if (
        subjectFilter !== "all" &&
        String(item.subject_id) !== subjectFilter
      ) {
        return false;
      }

      if (!value) return true;

      const searchable = [
        item.questionText,
        item.subjectName,
        item.optionA,
        item.optionB,
        item.optionC,
        item.optionD,
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();

      return searchable.includes(value);
    });
  }, [questions, search, subjectFilter]);

  const subjectStats = useMemo(
    () =>
      subjects.map((subject) => {
        const id = String(subject._id);

        return {
          id,
          name: subject.subjectName,
          available: questions.filter((q) => String(q.subject_id) === id)
            .length,
          selected: form.selectedQuestions.filter(
            (item) => String(item.subject_id) === id
          ).length,
        };
      }),
    [subjects, questions, form.selectedQuestions]
  );

  const selectedCourse = courses.find(
    (course) => String(course._id) === String(form.course_id)
  );

  const courseOk = Boolean(form.course_id);
  const marksOk =
    Number.isInteger(totalQuestions) && totalQuestions >= 1 && totalMarks > 0;
  const countOk = marksOk && selectedCount === totalQuestions;

  // NEW: true when the required number of questions is already selected
  const limitReached = marksOk && selectedCount >= totalQuestions;

  const canSubmit =
    !saving && !loadingQuestions && courseOk && marksOk && countOk;

  const progress =
    totalQuestions > 0
      ? Math.min(100, Math.round((selectedCount / totalQuestions) * 100))
      : 0;

  const selectionState =
    !marksOk || selectedCount === 0
      ? "idle"
      : selectedCount < totalQuestions
        ? "low"
        : selectedCount === totalQuestions
          ? "ok"
          : "over";

  const selectionMessage = !courseOk
    ? "Select a course to begin."
    : !marksOk
      ? "Enter valid total questions and marks."
      : selectedCount === totalQuestions
        ? "All set. You can save this exam."
        : selectedCount < totalQuestions
          ? `Select ${totalQuestions - selectedCount} more question(s).`
          : `Remove ${selectedCount - totalQuestions} question(s).`;

  const allVisibleSelected =
    filteredQuestions.length > 0 &&
    filteredQuestions.every((question) =>
      selectedKeys.has(`${question.subject_id}:${question._id}`)
    );

  /* ───────── data loading ───────── */

  const loadCourses = useCallback(async () => {
    setLoadingCourses(true);

    try {
      const response = await getCourses({ limit: 100 });
      setCourses(getArray(response, ["courses"]));
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setLoadingCourses(false);
    }
  }, []);

  const loadExams = useCallback(async () => {
    setLoading(true);
    setError("");

    try {
      const response = await getExams({
        page,
        limit,
        course_id: courseSearch || undefined,
      });

      const root = unwrap(response);
      const data = root?.data ?? root;

      setExams(Array.isArray(data?.exams) ? data.exams : []);
      setPagination(data?.pagination || { total: 0, totalPages: 1 });
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [page, limit, courseSearch]);

  useEffect(() => {
    loadCourses();
  }, [loadCourses]);

  useEffect(() => {
    loadExams();
  }, [loadExams]);

  // Bring the form into view when it opens
  useEffect(() => {
    if (formOpen && formRef.current) {
      formRef.current.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  }, [formOpen, editingId]);

  /* ───────── form actions ───────── */

  const resetForm = () => {
    setForm(EMPTY_FORM);
    setSubjects([]);
    setQuestions([]);
    setSearch("");
    setSubjectFilter("all");
    setEditingId("");
    setFormOpen(false);
    setError("");
  };

  const openCreate = () => {
    resetForm();
    setFormOpen(true);
    setSuccess("");
  };

  const loadCourseQuestions = async (courseId) => {
    setSubjects([]);
    setQuestions([]);
    setSubjectFilter("all");
    setSearch("");

    setForm((current) => ({
      ...current,
      course_id: courseId,
      selectedQuestions: [],
    }));

    if (!courseId) return;

    setLoadingQuestions(true);
    setError("");

    try {
      let linkedSubjects = [];

      // Read the subjects explicitly linked to this course.
      try {
        const courseResponse = await getCourse(courseId);
        const courseRoot = unwrap(courseResponse);
        const courseData = courseRoot?.data ?? courseRoot;
        const course = courseData?.course ?? courseData;

        const courseSubjects = course?.subjects;

        if (
          Array.isArray(courseSubjects) &&
          courseSubjects.length > 0 &&
          typeof courseSubjects[0] === "object"
        ) {
          linkedSubjects = courseSubjects;
        } else if (Array.isArray(courseSubjects) && courseSubjects.length > 0) {
          const ids = new Set(courseSubjects.map(String));

          const allResponse = await getSubjects({
            page: 1,
            limit: 100,
            status: "Active",
          });

          linkedSubjects = getArray(allResponse, ["subjects"]).filter(
            (subject) => ids.has(String(subject._id))
          );
        }
      } catch {
        // Use the existing fallback below if course lookup fails.
      }

      if (linkedSubjects.length === 0) {
        const response = await getSubjects({
          page: 1,
          limit: 100,
          status: "Active",
        });

        const allSubjects = getArray(response, ["subjects"]);

        linkedSubjects = allSubjects.filter(
          (subject) => String(getId(subject.course_id)) === String(courseId)
        );
      }

      linkedSubjects = linkedSubjects.filter(
        (subject) => subject.status !== "Inactive"
      );

      setSubjects(linkedSubjects);
      setQuestions(await fetchSubjectQuestions(linkedSubjects));
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setLoadingQuestions(false);
    }
  };

  const loadCourseQuestionsForEdit = async (courseId, selected) => {
    setLoadingQuestions(true);

    try {
      let linkedSubjects = [];

      const courseResponse = await getCourse(courseId);
      const root = unwrap(courseResponse);
      const course = root?.data?.course ?? root?.data ?? root;

      if (Array.isArray(course?.subjects)) {
        const ids = course.subjects.map((item) => String(getId(item)));

        if (course.subjects.some((item) => typeof item === "object")) {
          linkedSubjects = course.subjects;
        } else {
          const response = await getSubjects({
            page: 1,
            limit: 100,
            status: "Active",
          });

          linkedSubjects = getArray(response, ["subjects"]).filter((subject) =>
            ids.includes(String(subject._id))
          );
        }
      }

      if (linkedSubjects.length === 0) {
        const response = await getSubjects({
          page: 1,
          limit: 100,
          status: "Active",
        });

        const ids = new Set(
          selected.map((item) => String(getId(item.subject_id)))
        );

        linkedSubjects = getArray(response, ["subjects"]).filter(
          (subject) =>
            ids.has(String(subject._id)) ||
            String(getId(subject.course_id)) === String(courseId)
        );
      }

      setSubjects(linkedSubjects);
      setQuestions(await fetchSubjectQuestions(linkedSubjects));
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setLoadingQuestions(false);
    }
  };

  const openEdit = async (exam) => {
    setError("");
    setSuccess("");
    setEditingId(exam._id);
    setFormOpen(true);
    setSearch("");
    setSubjectFilter("all");

    const courseId = String(getId(exam.course_id) || "");

    setForm({
      course_id: courseId,
      totalQuestions: String(exam.totalQuestions ?? ""),
      totalMarks: String(exam.totalMarks ?? ""),
      selectedQuestions: (exam.selectedQuestions || []).map((item) => ({
        subject_id: String(getId(item.subject_id)),
        question_id: String(getId(item.question_id)),
      })),
    });

    await loadCourseQuestionsForEdit(courseId, exam.selectedQuestions || []);
  };

  const toggleQuestion = (question) => {
    const subjectId = String(question.subject_id);
    const questionId = String(question._id);
    const key = `${subjectId}:${questionId}`;

    // NEW: once the limit is reached, no new question can be added
    if (!selectedKeys.has(key) && limitReached) {
      notification.warning(
        `You can select only ${totalQuestions} question(s) for this exam.`
      );
      return;
    }

    setForm((current) => {
      const exists = current.selectedQuestions.some(
        (item) => `${item.subject_id}:${item.question_id}` === key
      );

      return {
        ...current,
        selectedQuestions: exists
          ? current.selectedQuestions.filter(
              (item) => `${item.subject_id}:${item.question_id}` !== key
            )
          : [
              ...current.selectedQuestions,
              { subject_id: subjectId, question_id: questionId },
            ],
      };
    });
  };

  const selectVisibleQuestions = (checked) => {
    setForm((current) => {
      const next = new Map(
        current.selectedQuestions.map((item) => [
          `${item.subject_id}:${item.question_id}`,
          item,
        ])
      );

      filteredQuestions.forEach((question) => {
        const item = {
          subject_id: String(question.subject_id),
          question_id: String(question._id),
        };

        const key = `${item.subject_id}:${item.question_id}`;

        if (checked) {
          // NEW: never add more than the allowed number of questions
          if (marksOk && next.size >= totalQuestions) return;
          next.set(key, item);
        } else {
          next.delete(key);
        }
      });

      return { ...current, selectedQuestions: Array.from(next.values()) };
    });
  };

  const clearSelection = () => {
    setForm((current) => ({ ...current, selectedQuestions: [] }));
  };

  // Randomly picks exactly "Total Questions" MCQs from the whole course
  const randomPick = () => {
    if (!Number.isInteger(totalQuestions) || totalQuestions < 1) {
      notification.warning("Enter a valid number of total questions first.");
      return;
    }

    if (questions.length < totalQuestions) {
      notification.warning(
        `Only ${questions.length} question(s) are available for this course.`
      );
      return;
    }

    const pool = [...questions];

    for (let i = pool.length - 1; i > 0; i -= 1) {
      const j = Math.floor(Math.random() * (i + 1));
      [pool[i], pool[j]] = [pool[j], pool[i]];
    }

    setForm((current) => ({
      ...current,
      selectedQuestions: pool.slice(0, totalQuestions).map((question) => ({
        subject_id: String(question.subject_id),
        question_id: String(question._id),
      })),
    }));
  };

  const handleSubmit = async (event) => {
    event.preventDefault();

    setError("");
    setSuccess("");

    if (!form.course_id) {
      notification.warning("Please select a course.");
      return;
    }

    if (!Number.isInteger(totalQuestions) || totalQuestions < 1) {
      notification.warning("Total questions must be a positive whole number.");
      return;
    }

    if (!Number.isFinite(totalMarks) || totalMarks <= 0) {
      notification.warning("Total marks must be greater than zero.");
      return;
    }

    if (selectedCount !== totalQuestions) {
      notification.warning(
        `Select exactly ${totalQuestions} questions. You selected ${selectedCount}.`
      );
      return;
    }

    setSaving(true);

    try {
      const payload = {
        course_id: form.course_id,
        totalQuestions,
        totalMarks,
        selectedQuestions: form.selectedQuestions,
      };

      if (editingId) {
        await updateExam(editingId, payload);
        notification.success("Exam updated successfully.");
      } else {
        await createExam(payload);
        notification.success("Exam created successfully.");
      }

      resetForm();
      setPage(1);

      // Refresh the list using the first page after saving.
      if (page === 1) {
        await loadExams();
      }
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (exam) => {
    const confirmed = await notification.confirmDelete("this exam");

    if (!confirmed) return;

    setError("");
    setSuccess("");

    try {
      await deleteExam(exam._id);

      notification.success("Exam deleted successfully.");

      // If the deleted exam was the only row on this page,
      // move to the previous page when possible.
      if (exams.length === 1 && page > 1) {
        setPage((current) => current - 1);
      } else {
        await loadExams();
      }
    } catch (err) {
      setError(getErrorMessage(err));
    }
  };

  const handleLimitChange = (nextLimit) => {
    setLimit(nextLimit);
    setPage(1);
  };

  const handlePageChange = (nextPage) => {
    setPage(nextPage);
  };

  /* ───────── render ───────── */

  const steps = [
    { n: 1, title: "Course and marks", done: courseOk && marksOk },
    { n: 2, title: "Choose questions", done: countOk },
    { n: 3, title: "Review and save", done: canSubmit },
  ];

  return (
    <main className="ce-page">
      {/* Alerts */}
      {error && (
        <div className="ce-alert ce-alert--error" role="alert">
          <FiAlertCircle />
          <span>{error}</span>
          <button type="button" onClick={() => setError("")} aria-label="Dismiss">
            <FiX />
          </button>
        </div>
      )}

      {success && (
        <div className="ce-alert ce-alert--success" role="status">
          <FiCheckCircle />
          <span>{success}</span>
          <button type="button" onClick={() => setSuccess("")} aria-label="Dismiss">
            <FiX />
          </button>
        </div>
      )}

      {/* ───────── Create / edit form ───────── */}
      {formOpen && (
        <section className="ce-card ce-form" ref={formRef}>
          <div className="page-header">
            <div>
              <h1>{editingId ? "Editing Exam" : "Add New Exam"}</h1>
              <p>Pick a course, set the marks, then choose its MCQs.</p>
            </div>

            <button
              type="button"
              className="themebtn"
              onClick={resetForm}
              aria-label="Close form"
            >
              Back to Exams
            </button>
          </div>

          <ol className="ce-steps" aria-label="Progress">
            {steps.map((step) => (
              <li
                key={step.n}
                className={`ce-steps__item ${step.done ? "is-done" : ""} ${
                  steps.findIndex((s) => !s.done) === step.n - 1
                    ? "is-current"
                    : ""
                }`}
              >
                <span className="ce-steps__dot">
                  {step.done ? <FiCheck /> : step.n}
                </span>
                <span>{step.title}</span>
              </li>
            ))}
          </ol>

          <form onSubmit={handleSubmit} className="ce-layout">
            {/* Left column */}
            <div className="ce-main">
              {/* Setup */}
              <section className="common-card">
                <div className="panel-header">
                  <div>
                    <h3 className="ce-panel__title">
                      <span>1</span> Course and marks
                    </h3>
                  </div>
                </div>

                <div className="cardbody">
                  <div className="ce-grid">
                    <div className="input-felid admission-form-full">
                      <label >
                        Select course <span className="required">*</span>
                      </label>
                      <select
                        value={form.course_id}
                        onChange={(event) =>
                          loadCourseQuestions(event.target.value)
                        }
                        disabled={loadingCourses || loadingQuestions || saving}
                        required
                      >
                        <option value="">
                          {loadingCourses
                            ? "Loading courses..."
                            : "Select course"}
                        </option>

                        {courses.map((course) => (
                          <option key={course._id} value={course._id}>
                            {course.courseTitle}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="input-felid">
                      <label className="ce-div">
                        Total questions <span className="required">*</span>
                      </label>
                      <input
                        type="number"
                        min="1"
                        max="500"
                        step="1"
                        value={form.totalQuestions}
                        onChange={(event) =>
                          setForm((current) => ({
                            ...current,
                            totalQuestions: event.target.value,
                          }))
                        }
                        required
                      />
                      <small>How many MCQs will the exam have?</small>
                    </div>

                    <div className="input-felid">
                      <label>
                        Total marks <span className="required">*</span>
                      </label>
                      <input
                        type="number"
                        min="0.01"
                        step="any"
                        value={form.totalMarks}
                        onChange={(event) =>
                          setForm((current) => ({
                            ...current,
                            totalMarks: event.target.value,
                          }))
                        }
                        required
                      />
                      <small>
                        Each question carries{" "}
                        <strong>
                          {marksPerQuestion > 0
                            ? formatNumber(marksPerQuestion)
                            : "—"}
                        </strong>{" "}
                        mark(s).
                      </small>
                    </div>
                  </div>
                </div>
              </section>

              {/* Questions */}
              <section className="common-card">
                <div className="panel-header">
                  <div>
                    <h3 className="ce-panel__title">
                      <span>2</span> Choose Questions
                    </h3>
                  </div>

                  <div className="ce-panel__tools">
                    <button
                      type="button"
                      className="ce-btn ce-btn--soft ce-btn--sm"
                      onClick={randomPick}
                      disabled={!form.course_id || loadingQuestions}
                      title="Randomly select the required number of questions"
                    >
                      <FiShuffle /> Random pick
                    </button>

                    <button
                      type="button"
                      className="ce-btn ce-btn--ghost ce-btn--sm"
                      onClick={clearSelection}
                      disabled={selectedCount === 0}
                    >
                      Clear
                    </button>
                  </div>
                </div>

                <div className="cardbody">
                  <div className="ce-toolbar">
                    <label className="ce-search">
                      <FiSearch aria-hidden="true" />
                      <input
                        type="search"
                        value={search}
                        onChange={(event) => setSearch(event.target.value)}
                        placeholder="Search question, option or subject..."
                        disabled={!form.course_id}
                      />
                    </label>

                    <label className="ce-check-all">
                      <input
                        type="checkbox"
                        checked={allVisibleSelected}
                        onChange={(event) =>
                          selectVisibleQuestions(event.target.checked)
                        }
                        disabled={
                          filteredQuestions.length === 0 ||
                          (limitReached && !allVisibleSelected)
                        }
                      />
                      Select visible
                    </label>
                  </div>

                  {/* NEW: info shown when the question limit is reached */}
                  {limitReached && (
                    <div className="ce-limit-note" role="status">
                      <FiInfo />
                      <span>
                        {selectedCount > totalQuestions
                          ? `You selected ${selectedCount} questions but this exam allows only ${totalQuestions}. Remove ${selectedCount - totalQuestions} to continue.`
                          : `You can select only ${totalQuestions} question(s) and you have selected all of them. To pick a different one, remove a selected question first.`}
                      </span>
                    </div>
                  )}

                  {subjectStats.length > 1 && (
                    <div
                      className="ce-chips"
                      role="tablist"
                      aria-label="Subjects"
                    >
                      <button
                        type="button"
                        className={`ce-chip ${subjectFilter === "all" ? "is-active" : ""}`}
                        onClick={() => setSubjectFilter("all")}
                      >
                        All <em>{questions.length}</em>
                      </button>

                      {subjectStats.map((subject) => (
                        <button
                          type="button"
                          key={subject.id}
                          className={`ce-chip ${subjectFilter === subject.id ? "is-active" : ""}`}
                          onClick={() => setSubjectFilter(subject.id)}
                        >
                          {subject.name} <em>{subject.available}</em>
                        </button>
                      ))}
                    </div>
                  )}

                  {!form.course_id ? (
                    <div className="ce-empty">
                      <span className="ce-empty__icon">
                        <FiBookOpen />
                      </span>
                      <strong>Select a course first</strong>
                      <span>
                        Its linked subjects and MCQs will appear here.
                      </span>
                    </div>
                  ) : loadingQuestions ? (
                    <div className="ce-qlist" aria-busy="true">
                      {[0, 1, 2, 3].map((n) => (
                        <div className="ce-skeleton ce-skeleton--q" key={n} />
                      ))}
                    </div>
                  ) : questions.length === 0 ? (
                    <div className="ce-empty">
                      <span className="ce-empty__icon">
                        <FiBookOpen />
                      </span>
                      <strong>No questions found</strong>
                      <span>
                        Add MCQs to this course&apos;s linked subjects first.
                      </span>
                    </div>
                  ) : filteredQuestions.length === 0 ? (
                    <div className="ce-empty">
                      <span className="ce-empty__icon">
                        <FiSearch />
                      </span>
                      <strong>No matching questions</strong>
                      <span>Try a different search or subject.</span>
                    </div>
                  ) : (
                    <div className="ce-qlist">
                      {filteredQuestions.map((question, index) => {
                        const key = `${question.subject_id}:${question._id}`;
                        const checked = selectedKeys.has(key);

                        // NEW: lock unselected questions once the limit is reached
                        const locked = limitReached && !checked;

                        return (
                          <label
                            key={key}
                            className={`ce-q ${checked ? "is-selected" : ""} ${locked ? "is-disabled" : ""}`}
                            title={
                              locked
                                ? `Limit reached: only ${totalQuestions} question(s) allowed`
                                : undefined
                            }
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              disabled={locked}
                              onChange={() => toggleQuestion(question)}
                            />

                            <span className="ce-q__box" aria-hidden="true">
                              <FiCheck />
                            </span>

                            <span className="ce-q__body">
                              <span className="ce-q__top">
                                <span className="ce-q__no">Q{index + 1}</span>
                                <span className="ce-q__subject">
                                  {question.subjectName}
                                  {question.subjectCode
                                    ? ` (${question.subjectCode})`
                                    : ""}
                                </span>
                              </span>

                              <strong className="ce-q__text">
                                {getQuestionText(question)}
                              </strong>

                              <span className="ce-q__options">
                                {OPTION_KEYS.filter(
                                  ([, field]) => question[field]
                                ).map(([letter, field]) => (
                                  <span key={letter}>
                                    <b>{letter}</b>
                                    {question[field]}
                                  </span>
                                ))}
                              </span>
                            </span>
                          </label>
                        );
                      })}
                    </div>
                  )}
                </div>
              </section>
            </div>

            {/* Right column: live summary */}
            <aside className="ce-aside">
              <div className="common-card">
                <div className="panel-header">
                  <div>
                    <h3 className="ce-panel__title">
                      <span>3</span> Review and save
                    </h3>
                  </div>
                </div>

                <div className="cardbody">
                  <div className={`ce-progress is-${selectionState}`}>
                    <div
                      className="ce-ring"
                      style={{ "--p": progress }}
                      role="img"
                      aria-label={`${selectedCount} of ${totalQuestions || 0} questions selected`}
                    >
                      <span>
                        <strong>{selectedCount}</strong>/{totalQuestions || 0}
                      </span>
                    </div>

                    <div className="ce-progress__text">
                      <strong>Questions selected</strong>
                      <span>{selectionMessage}</span>
                    </div>
                  </div>

                  <dl className="ce-facts">
                    <div>
                      <dt>Course</dt>
                      <dd>{selectedCourse?.courseTitle || "—"}</dd>
                    </div>
                    <div>
                      <dt>Total marks</dt>
                      <dd>{totalMarks > 0 ? formatNumber(totalMarks) : "—"}</dd>
                    </div>
                    <div>
                      <dt>Marks / question</dt>
                      <dd>
                        {marksPerQuestion > 0
                          ? formatNumber(marksPerQuestion)
                          : "—"}
                      </dd>
                    </div>
                    <div>
                      <dt>Available MCQs</dt>
                      <dd>{questions.length}</dd>
                    </div>
                  </dl>

                  {subjectStats.length > 0 && (
                    <div className="ce-breakdown">
                      <span className="ce-breakdown__title">By subject</span>
                      {subjectStats.map((subject) => (
                        <div className="ce-breakdown__row" key={subject.id}>
                          <span title={subject.name}>{subject.name}</span>
                          <b>
                            {subject.selected}
                            <small> / {subject.available}</small>
                          </b>
                        </div>
                      ))}
                    </div>
                  )}

                  <ul className="ce-checklist">
                    <li className={courseOk ? "is-done" : ""}>
                      <FiCheck /> Course selected
                    </li>
                    <li className={marksOk ? "is-done" : ""}>
                      <FiCheck /> Valid questions and marks
                    </li>
                    <li className={countOk ? "is-done" : ""}>
                      <FiCheck /> Exactly {totalQuestions || 0} questions chosen
                    </li>
                  </ul>

                  <div className="ce-summary__actions">
                    <button
                      type="submit"
                      className="themebtn"
                      disabled={!canSubmit}
                    >
                      {saving
                        ? "Saving..."
                        : editingId
                          ? "Update Exam"
                          : "Create Exam"}
                    </button>

                    <button
                      type="button"
                      className="themebtn themebtnline"
                      onClick={resetForm}
                      disabled={saving}
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              </div>
            </aside>

            {/* Mobile sticky bar */}
            <div className="ce-mobilebar">
              <div className={`ce-mobilebar__info is-${selectionState}`}>
                <strong>
                  {selectedCount} / {totalQuestions || 0}
                </strong>
                <span>selected</span>
              </div>

              <button
                type="submit"
                className="ce-btn ce-btn--primary"
                disabled={!canSubmit}
              >
                {saving ? "Saving..." : editingId ? "Update" : "Create Exam"}
              </button>
            </div>
          </form>
        </section>
      )}

      {/* ───────── Created exams ───────── */}
      {!formOpen && (
        <section className="ce-card">
          <div className="page-header">
            <div>
              <h1>Exams Schedule</h1>
              <p>Manage your exam schedule and view upcoming exams.</p>
            </div>

            <button type="button" className="themebtn" onClick={openCreate}>
              <FiPlus /> Create Exam
            </button>
          </div>

          {/* Quick stats */}
          <div className="ce-stats">
            <article className="dashboard-stat-card card-success">
              <div className="stat-card-top">
                <div className="stat-icon stat-icon-success">
                  <FiClipboard />
                </div>
              </div>
              <div className="stat-card-body">
                <span className="stat-card-title">Total Exams</span>
                <strong className="stat-card-value">
                  {pagination.total || 0}
                </strong>
              </div>
            </article>

            <article className="dashboard-stat-card card-purple">
              <div className="stat-card-top">
                <div className="stat-icon stat-icon-purple">
                  <FiLayers />
                </div>
              </div>
              <div className="stat-card-body">
                <span className="stat-card-title">Courses Available</span>
                <strong className="stat-card-value">{courses.length}</strong>
              </div>
            </article>
          </div>

          <div className="common-card-filters">
            <div className="input-search">
              <select
                value={courseSearch}
                onChange={(event) => {
                  setCourseSearch(event.target.value);
                  setPage(1);
                }}
              >
                <option value="">All courses</option>

                {courses.map((course) => (
                  <option key={course._id} value={course._id}>
                    {course.courseTitle}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="common-card">
            <div className="common-table-wrapper">
              <table className="common-table">
                <thead>
                  <tr>
                    <th>#</th>
                    <th>Course</th>
                    <th>Questions</th>
                    <th>Total marks</th>
                    <th>Marks / question</th>
                    <th>Created</th>
                    <th className="ce-th-actions">Actions</th>
                  </tr>
                </thead>

                <tbody>
                  {loading ? (
                    [0, 1, 2, 3, 4].map((n) => (
                      <tr key={n}>
                        <td colSpan="7">
                          <div className="ce-skeleton ce-skeleton--row" />
                        </td>
                      </tr>
                    ))
                  ) : exams.length === 0 ? (
                    <tr>
                      <td colSpan="7">
                        <div className="ce-empty ce-empty--table">
                          <span className="ce-empty__icon">
                            <FiClipboard />
                          </span>
                          <strong>No exams created yet</strong>
                          <span>Create your first exam to see it here.</span>
                          <button
                            type="button"
                            className="ce-btn ce-btn--primary ce-btn--sm"
                            onClick={openCreate}
                          >
                            <FiPlus /> Create Exam
                          </button>
                        </div>
                      </td>
                    </tr>
                  ) : (
                    exams.map((exam, index) => (
                      <tr key={exam._id}>
                        <td data-label="#">{(page - 1) * limit + index + 1}</td>

                        <td data-label="Course">
                          <div className="admission-student-info">
                            <strong>
                              {exam.course_id?.courseTitle || "Course"}
                            </strong>
                          </div>
                        </td>

                        <td data-label="Questions">
                          <span className="tag-success">
                            {exam.totalQuestions}
                          </span>
                        </td>

                        <td data-label="Total marks">
                          <span className="tag-purple">{exam.totalMarks}</span>
                        </td>

                        <td data-label="Marks / question">
                          {formatNumber(exam.marksPerQuestion)}
                        </td>

                        <td data-label="Created">
                          {exam.createdAt
                            ? new Date(exam.createdAt).toLocaleDateString(
                                "en-IN"
                              )
                            : "—"}
                        </td>

                        <td data-label="Actions">
                          <div className="admission-actions">
                            <button
                              className="tooltip"
                              data-tooltip="Edit exam"
                              type="button"
                              aria-label="Edit exam"
                              onClick={() => openEdit(exam)}
                            >
                              <FiEdit2 />
                            </button>

                            <button
                              type="button"
                              className="tooltip"
                              data-tooltip="Delete exam"
                              aria-label="Delete exam"
                              onClick={() => handleDelete(exam)}
                            >
                              <FiTrash2 />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            <Pagination
              page={page}
              totalPages={pagination.totalPages || 1}
              total={pagination.total || 0}
              itemCount={exams.length}
              itemLabel="exams"
              limit={limit}
              loading={loading}
              onPageChange={handlePageChange}
              onLimitChange={handleLimitChange}
            />
          </div>
        </section>
      )}
    </main>
  );
}