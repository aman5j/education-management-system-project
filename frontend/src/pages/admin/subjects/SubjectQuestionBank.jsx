import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { GoChecklist } from "react-icons/go";


import { useAuth } from "../../../context/AuthContext";
import { hasPermission } from "../../../utils/permissions";
import notification, {
  getApiErrorMessage,
} from "../../../utils/notification";

import {
  useLocation,
  useNavigate,
  useParams,
} from "react-router-dom";

import * as XLSX from "xlsx";

import {
  FiAlertCircle,
  FiArrowLeft,
  FiCheck,
  FiCheckCircle,
  FiChevronLeft,
  FiChevronRight,
  FiDownload,
  FiEdit2,
  FiFileText,
  FiList,
  FiPlus,
  FiSave,
  FiSearch,
  FiTrash2,
  FiUploadCloud,
  FiX,
} from "react-icons/fi";

import { getSubjectById } from "../../../services/subjectService";

import {
  getSubjectQuestionBank,
  addSubjectQuestion,
  updateSubjectQuestion,
  deleteSubjectQuestion,
  importSubjectQuestions,
} from "../../../services/subjectQuestionBankService";

import "../../../styles/SubjectQuestionBank.css";

const OPTION_KEYS = ["A", "B", "C", "D"];
const PAGE_SIZE_OPTIONS = [10, 20, 50, 100];
const MAX_FILE_SIZE = 5 * 1024 * 1024;

const EMPTY_FORM = {
  questionText: "",
  optionA: "",
  optionB: "",
  optionC: "",
  optionD: "",
  correctAnswer: "A",
};

const REQUIRED_COLUMNS = [
  "questionText",
  "optionA",
  "optionB",
  "optionC",
  "optionD",
  "correctAnswer",
];

const getPayload = (response) =>
  response?.data?.data ?? response?.data;

const normalizeExcelRow = (row = {}) => {
  const normalized = {};

  Object.entries(row).forEach(([key, value]) => {
    normalized[String(key).trim().toLowerCase()] = value;
  });

  return {
    questionText: String(normalized.questiontext ?? "").trim(),
    optionA: String(normalized.optiona ?? "").trim(),
    optionB: String(normalized.optionb ?? "").trim(),
    optionC: String(normalized.optionc ?? "").trim(),
    optionD: String(normalized.optiond ?? "").trim(),
    correctAnswer: String(normalized.correctanswer ?? "")
      .trim()
      .toUpperCase(),
  };
};

const validateQuestion = (form) => {
  const errors = {};

  if (!form.questionText.trim()) {
    errors.questionText = "Question is required.";
  } else if (form.questionText.trim().length < 3) {
    errors.questionText =
      "Question must contain at least 3 characters.";
  }

  OPTION_KEYS.forEach((key) => {
    if (!form[`option${key}`].trim()) {
      errors[`option${key}`] = `Option ${key} is required.`;
    }
  });

  if (!OPTION_KEYS.includes(form.correctAnswer)) {
    errors.correctAnswer = "Please select the correct answer.";
  }

  return errors;
};

const normalizeText = (value) =>
  String(value || "").trim().toLowerCase().replace(/\s+/g, " ");

// Example: [1, "...", 4, 5, 6, "...", 20]
const getPageNumbers = (current, total) => {
  if (total <= 7) {
    return Array.from({ length: total }, (_, index) => index + 1);
  }

  const pages = new Set([1, total, current, current - 1, current + 1]);

  if (current <= 3) {
    [2, 3, 4].forEach((value) => pages.add(value));
  }

  if (current >= total - 2) {
    [total - 1, total - 2, total - 3].forEach((value) => pages.add(value));
  }

  const sorted = Array.from(pages)
    .filter((value) => value >= 1 && value <= total)
    .sort((a, b) => a - b);

  const result = [];

  sorted.forEach((value, index) => {
    if (index > 0 && value - sorted[index - 1] > 1) {
      result.push(`gap-${value}`);
    }

    result.push(value);
  });

  return result;
};

export default function SubjectQuestionBank() {
  const { id: subjectId } = useParams();
  const navigate = useNavigate();
  const location = useLocation();

  const { user, loading: authLoading } = useAuth();

  const basePath = location.pathname.startsWith("/staff")
    ? "/staff"
    : "/admin";

  const canViewQuestionBank = hasPermission(
    user,
    "question_bank.view"
  );

  const canManageQuestionBank = hasPermission(
    user,
    "question_bank.manage"
  );

  const [subject, setSubject] = useState(null);
  const [questions, setQuestions] = useState([]);

  const [form, setForm] = useState({ ...EMPTY_FORM });
  const [fieldErrors, setFieldErrors] = useState({});

  const [editingId, setEditingId] = useState("");
  const [showForm, setShowForm] = useState(false);

  const [search, setSearch] = useState("");
  const [answerFilter, setAnswerFilter] = useState("ALL");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(PAGE_SIZE_OPTIONS[0]);

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [deletingId, setDeletingId] = useState("");

  const [excelRows, setExcelRows] = useState([]);
  const [excelFileName, setExcelFileName] = useState("");
  const [importing, setImporting] = useState(false);
  const [importReport, setImportReport] = useState(null);
  const [dragActive, setDragActive] = useState(false);

  const [error, setError] = useState("");

  const questionInputRef = useRef(null);
  const fileInputRef = useRef(null);

  // --------------------------------------------------
  // LOAD SUBJECT AND QUESTION BANK
  // --------------------------------------------------

  const loadData = useCallback(
    async ({ showToast = true } = {}) => {
      if (!subjectId) {
        const message = "Subject ID is missing.";
        setError(message);

        if (showToast) notification.error(message);

        return false;
      }

      try {
        setLoading(true);
        setError("");

        const [subjectResponse, questionResponse] =
          await Promise.all([
            getSubjectById(subjectId),
            getSubjectQuestionBank(subjectId),
          ]);

        const subjectPayload = getPayload(subjectResponse);

        const subjectData =
          subjectPayload?.subject ||
          subjectPayload?.data?.subject ||
          subjectPayload;

        const questionPayload = getPayload(questionResponse);

        const questionData = Array.isArray(questionPayload)
          ? questionPayload
          : Array.isArray(questionPayload?.questions)
            ? questionPayload.questions
            : Array.isArray(questionPayload?.data)
              ? questionPayload.data
              : [];

        if (!subjectData || !subjectData._id) {
          throw new Error("Subject details could not be found.");
        }

        setSubject(subjectData);
        setQuestions(questionData);

        return true;
      } catch (requestError) {
        const message = getApiErrorMessage(requestError);

        setError(message);

        if (showToast) notification.error(message);

        return false;
      } finally {
        setLoading(false);
      }
    },
    [subjectId]
  );

  useEffect(() => {
    if (authLoading) return;

    if (!canViewQuestionBank) {
      setLoading(false);
      return;
    }

    loadData();
  }, [authLoading, canViewQuestionBank, loadData]);

  // --------------------------------------------------
  // MODAL: FOCUS, ESC KEY, BODY SCROLL LOCK
  // --------------------------------------------------

  useEffect(() => {
    if (!showForm) return undefined;

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    const frameId = requestAnimationFrame(() => {
      questionInputRef.current?.focus({ preventScroll: true });
    });

    const onKeyDown = (event) => {
      if (event.key === "Escape" && !saving) {
        setForm({ ...EMPTY_FORM });
        setFieldErrors({});
        setEditingId("");
        setShowForm(false);
      }
    };

    window.addEventListener("keydown", onKeyDown);

    return () => {
      cancelAnimationFrame(frameId);
      window.removeEventListener("keydown", onKeyDown);
      document.body.style.overflow = previousOverflow;
    };
  }, [showForm, editingId, saving]);

  // --------------------------------------------------
  // SEARCH, FILTER, PAGINATION
  // --------------------------------------------------

  const visibleQuestions = useMemo(() => {
    const query = search.trim().toLowerCase();

    return questions.filter((question) => {
      if (
        answerFilter !== "ALL" &&
        question.correctAnswer !== answerFilter
      ) {
        return false;
      }

      if (!query) return true;

      return (
        question.questionText?.toLowerCase().includes(query) ||
        question.optionA?.toLowerCase().includes(query) ||
        question.optionB?.toLowerCase().includes(query) ||
        question.optionC?.toLowerCase().includes(query) ||
        question.optionD?.toLowerCase().includes(query)
      );
    });
  }, [questions, search, answerFilter]);

  const totalPages = Math.max(
    1,
    Math.ceil(visibleQuestions.length / pageSize)
  );

  const currentPage = Math.min(page, totalPages);

  const pagedQuestions = useMemo(
    () =>
      visibleQuestions.slice(
        (currentPage - 1) * pageSize,
        currentPage * pageSize
      ),
    [visibleQuestions, currentPage, pageSize]
  );

  const existingQuestionSet = useMemo(
    () =>
      new Set(
        questions.map((item) => normalizeText(item.questionText))
      ),
    [questions]
  );

  const validExcelRows = useMemo(
    () => excelRows.filter((row) => row.errors.length === 0),
    [excelRows]
  );

  const invalidExcelCount = excelRows.length - validExcelRows.length;

  // --------------------------------------------------
  // FORM HANDLERS
  // --------------------------------------------------

  const changeField = (event) => {
    const { name, value } = event.target;

    setForm((previous) => ({ ...previous, [name]: value }));
    setFieldErrors((previous) => ({ ...previous, [name]: "" }));
    setError("");
  };

  const resetForm = () => {
    setForm({ ...EMPTY_FORM });
    setFieldErrors({});
    setEditingId("");
    setShowForm(false);
  };

  const startNewQuestion = () => {
    if (!canManageQuestionBank) {
      notification.error("You do not have permission to manage MCQs.");
      return;
    }

    setForm({ ...EMPTY_FORM });
    setFieldErrors({});
    setEditingId("");
    setShowForm(true);
    setError("");
  };

  const startEdit = (question) => {
    if (!canManageQuestionBank) {
      notification.error("You do not have permission to manage MCQs.");
      return;
    }

    setForm({
      questionText: question.questionText || "",
      optionA: question.optionA || "",
      optionB: question.optionB || "",
      optionC: question.optionC || "",
      optionD: question.optionD || "",
      correctAnswer: question.correctAnswer || "A",
    });

    setFieldErrors({});
    setEditingId(question._id);
    setShowForm(true);
    setError("");
  };

  // --------------------------------------------------
  // ADD / UPDATE MCQ
  // --------------------------------------------------

  const handleSave = async (event) => {
    event.preventDefault();

    if (!canManageQuestionBank) {
      notification.error("You do not have permission to manage MCQs.");
      return;
    }

    const payload = {
      questionText: form.questionText.trim(),
      optionA: form.optionA.trim(),
      optionB: form.optionB.trim(),
      optionC: form.optionC.trim(),
      optionD: form.optionD.trim(),
      correctAnswer: form.correctAnswer,
    };

    const validationErrors = validateQuestion(form);

    setFieldErrors(validationErrors);

    if (Object.keys(validationErrors).length > 0) {
      notification.warning(
        "Please correct the highlighted fields before saving."
      );
      return;
    }

    try {
      setSaving(true);
      setError("");

      if (editingId) {
        await updateSubjectQuestion(subjectId, editingId, payload);
        notification.success("MCQ updated successfully.");
      } else {
        await addSubjectQuestion(subjectId, payload);
        notification.success("MCQ added successfully.");
      }

      resetForm();

      await loadData({ showToast: true });
    } catch (requestError) {
      notification.error(getApiErrorMessage(requestError));
    } finally {
      setSaving(false);
    }
  };

  // --------------------------------------------------
  // DELETE MCQ
  // --------------------------------------------------

  const handleDelete = async (question) => {
    if (!canManageQuestionBank) {
      notification.error("You do not have permission to manage MCQs.");
      return;
    }

    if (!question?._id) {
      notification.error("Question ID is missing.");
      return;
    }

    const confirmed = await notification.confirmDelete("this MCQ");

    if (!confirmed) return;

    try {
      setDeletingId(question._id);

      await deleteSubjectQuestion(subjectId, question._id);

      setQuestions((previous) =>
        previous.filter(
          (item) => String(item._id) !== String(question._id)
        )
      );

      notification.success("MCQ deleted successfully.");
    } catch (requestError) {
      notification.error(getApiErrorMessage(requestError));
    } finally {
      setDeletingId("");
    }
  };

  // --------------------------------------------------
  // DOWNLOAD EXCEL TEMPLATE
  // --------------------------------------------------

  const downloadTemplate = () => {
    try {
      const template = [
        {
          questionText: "What does HTML stand for?",
          optionA: "Hyper Text Markup Language",
          optionB: "High Text Machine Language",
          optionC: "Hyper Tool Multi Language",
          optionD: "Home Text Markup Language",
          correctAnswer: "A",
        },
        {
          questionText: "Which tag is used for the largest heading?",
          optionA: "<h6>",
          optionB: "<h1>",
          optionC: "<head>",
          optionD: "<heading>",
          correctAnswer: "B",
        },
      ];

      const workbook = XLSX.utils.book_new();

      const worksheet = XLSX.utils.json_to_sheet(template, {
        header: REQUIRED_COLUMNS,
      });

      worksheet["!cols"] = [
        { wch: 55 },
        { wch: 28 },
        { wch: 28 },
        { wch: 28 },
        { wch: 28 },
        { wch: 16 },
      ];

      XLSX.utils.book_append_sheet(workbook, worksheet, "MCQs");

      XLSX.writeFile(workbook, "subject-mcq-template.xlsx");

      notification.success("Excel template downloaded.");
    } catch (requestError) {
      notification.error(getApiErrorMessage(requestError));
    }
  };

  // --------------------------------------------------
  // READ AND VALIDATE EXCEL FILE
  // --------------------------------------------------

  const clearExcel = () => {
    setExcelRows([]);
    setExcelFileName("");
    setImportReport(null);
  };

  const processExcelFile = async (file) => {
    if (!file) return;

    setError("");
    setImportReport(null);
    setExcelRows([]);
    setExcelFileName("");

    if (!/\.(xlsx|xls)$/i.test(file.name)) {
      const message = "Please upload an Excel .xlsx or .xls file.";
      setError(message);
      notification.warning(message);
      return;
    }

    if (file.size > MAX_FILE_SIZE) {
      const message = "Excel file must be 5 MB or smaller.";
      setError(message);
      notification.warning(message);
      return;
    }

    try {
      const workbook = XLSX.read(await file.arrayBuffer(), {
        type: "array",
      });

      if (!workbook.SheetNames?.length) {
        throw new Error("The Excel file does not contain a worksheet.");
      }

      const firstSheet = workbook.Sheets[workbook.SheetNames[0]];

      if (!firstSheet) {
        throw new Error(
          "The Excel file does not contain a valid worksheet."
        );
      }

      const rows = XLSX.utils.sheet_to_json(firstSheet, {
        defval: "",
        raw: false,
      });

      if (!rows.length) {
        throw new Error("The selected Excel sheet has no MCQ rows.");
      }

      const actualColumns = Object.keys(rows[0]).map((key) =>
        key.trim().toLowerCase()
      );

      const missingColumns = REQUIRED_COLUMNS.filter(
        (column) => !actualColumns.includes(column.toLowerCase())
      );

      if (missingColumns.length > 0) {
        throw new Error(
          `Missing Excel column(s): ${missingColumns.join(", ")}. Download the template and use its exact column names.`
        );
      }

      const seenInFile = new Set();

      const prepared = rows
        .map((row, index) => {
          const normalized = normalizeExcelRow(row);
          const rowNumber = index + 2;

          const isEmpty = Object.values(normalized).every(
            (value) => !value
          );

          if (isEmpty) return null;

          const errors = Object.values(validateQuestion(normalized));
          const warnings = [];

          const key = normalizeText(normalized.questionText);

          if (key) {
            if (existingQuestionSet.has(key)) {
              warnings.push("Already exists in this subject");
            } else if (seenInFile.has(key)) {
              warnings.push("Duplicate inside this file");
            }

            seenInFile.add(key);
          }

          return { ...normalized, rowNumber, errors, warnings };
        })
        .filter(Boolean);

      if (!prepared.length) {
        throw new Error("The selected Excel sheet has no MCQ rows.");
      }

      setExcelRows(prepared);
      setExcelFileName(file.name);

      const validCount = prepared.filter(
        (row) => row.errors.length === 0
      ).length;

      if (validCount === prepared.length) {
        notification.success(
          `${prepared.length} MCQ row(s) are ready to import.`
        );
      } else {
        notification.warning(
          `${validCount} valid and ${prepared.length - validCount} invalid row(s) found. Review the preview below.`
        );
      }
    } catch (requestError) {
      const message =
        requestError?.message ||
        "Unable to read the Excel file. Please check its format.";

      setError(message);
      notification.error(message);
    }
  };

  const handleExcelFile = async (event) => {
    const file = event.target.files?.[0];

    // Allow selecting the same file again.
    event.target.value = "";

    await processExcelFile(file);
  };

  const handleDrop = async (event) => {
    event.preventDefault();
    setDragActive(false);

    if (!canManageQuestionBank || importing) return;

    await processExcelFile(event.dataTransfer.files?.[0]);
  };

  // --------------------------------------------------
  // IMPORT EXCEL MCQS
  // --------------------------------------------------

  const handleImport = async () => {
    if (!canManageQuestionBank) {
      notification.error("You do not have permission to import MCQs.");
      return;
    }

    if (!validExcelRows.length) {
      notification.warning("There are no valid MCQ rows to import.");
      return;
    }

    // Rows sent to the server (without UI-only fields).
    const sentRows = validExcelRows;

    const requestRows = sentRows.map(
      ({ rowNumber, errors, warnings, ...rest }) => rest
    );

    try {
      setImporting(true);
      setError("");
      setImportReport(null);

      const response = await importSubjectQuestions(
        subjectId,
        requestRows
      );

      const result = response?.data || {};

      const importedCount = Number(result.importedCount) || 0;

      const rejected = Array.isArray(result.rejected)
        ? result.rejected
        : [];

      // Server row numbers are (index + 2) of the rows we sent.
      // Convert them back to the original Excel row numbers.
      const rejectedMap = new Map();

      rejected.forEach((item) => {
        const sent = sentRows[Number(item.row) - 2];
        const originalRow = sent ? sent.rowNumber : Number(item.row);

        rejectedMap.set(originalRow, item.message);
      });

      setImportReport({
        importedCount,
        rejected: Array.from(rejectedMap.entries()).map(
          ([row, message]) => ({ row, message })
        ),
      });

      if (importedCount > 0) {
        const refreshed = await loadData({ showToast: false });

        if (!refreshed) {
          notification.warning(
            "MCQs were imported, but the list could not be refreshed. Please reload the page."
          );
        }
      }

      const leftover = excelRows
        .filter(
          (row) =>
            row.errors.length > 0 || rejectedMap.has(row.rowNumber)
        )
        .map((row) =>
          rejectedMap.has(row.rowNumber)
            ? { ...row, errors: [rejectedMap.get(row.rowNumber)] }
            : row
        );

      if (leftover.length > 0) {
        setExcelRows(leftover);
        setExcelFileName("Rows needing correction");

        notification.warning(
          `Imported ${importedCount} MCQ(s). ${leftover.length} row(s) need correction.`
        );
      } else {
        setExcelRows([]);
        setExcelFileName("");

        if (importedCount > 0) {
          notification.success(
            `Successfully imported ${importedCount} MCQ(s).`
          );
        } else {
          notification.info("No MCQs were imported.");
        }
      }
    } catch (requestError) {
      notification.error(getApiErrorMessage(requestError));
    } finally {
      setImporting(false);
    }
  };

  // --------------------------------------------------
  // PERMISSION / LOADING STATES
  // --------------------------------------------------

  if (authLoading) {
    return (
      <div className="sqb-page">
        <div className="sqb-card common-card sqb-state">
          <div className="sqb-spinner" />
          Checking permissions...
        </div>
      </div>
    );
  }

  if (!canViewQuestionBank) {
    return (
      <div className="sqb-page">
        <div className="sqb-card common-card sqb-state" role="alert">
          <h2>Access Denied</h2>

          <p>You do not have permission to view the Question Bank.</p>

          <button
            type="button"
            className="sqb-secondary"
            onClick={() => navigate(`${basePath}/subjects`)}
          >
            <FiArrowLeft />
            Back to Subjects
          </button>
        </div>
      </div>
    );
  }

  if (loading && !subject) {
    return (
      <div className="sqb-page">
        <div className="sqb-card common-card sqb-state">
          <div className="sqb-spinner" />
          Loading Question Bank...
        </div>
      </div>
    );
  }

  // --------------------------------------------------
  // PAGE UI
  // --------------------------------------------------

  const answerCounts = OPTION_KEYS.reduce((accumulator, key) => {
    accumulator[key] = questions.filter(
      (item) => item.correctAnswer === key
    ).length;

    return accumulator;
  }, {});

  const hasFilters = Boolean(search.trim()) || answerFilter !== "ALL";

  return (
    <div className="sqb-page">
      {/* HEADER */}


      <div class="page-header"><div>
        <h1>Question Bank</h1>
        <p>
          Subject:{" "}
          <strong>{subject?.subjectName || "Subject"}</strong>
          {subject?.subjectCode ? ` (${subject.subjectCode})` : ""}
        </p>

      </div>

        <div className="student-report-actions">
          <button
            type="button"
            className="themebtn themebtnline"
            onClick={() => navigate(`${basePath}/subjects`)}
          >
            <FiArrowLeft />
            Back to Subjects
          </button>

          {canManageQuestionBank && (
            <button
              type="button"
              className="themebtn"
              onClick={startNewQuestion}
            >
              <FiPlus />
              Add MCQ
            </button>
          )}
        </div>

      </div>


      {/* STATS */}

      <div className="sqb-stats">
       

        <article class="dashboard-stat-card card-purple">
          <div class="stat-card-top">
            <div class="stat-icon stat-icon-purple">
               <FiList />
            </div>
            </div>
            <div class="stat-card-body">
              <span class="stat-card-title">Total MCQs</span>
              <strong class="stat-card-value">{questions.length}</strong>
              {/* <small class="db-kpi-note">Enrolled in institute</small> */}
              </div>
              </article>


        {OPTION_KEYS.map((key) => (
          // <div className="sqb-stat" key={key}>
          //   <span className="sqb-stat-icon sqb-green">{key}</span>
          //   <div>
          //     <strong>{answerCounts[key]}</strong>
          //     <span>Correct = {key}</span>
          //   </div>
          // </div>
           <article class="dashboard-stat-card card-success" key={key}>
          <div class="stat-card-top">
            <div class="stat-icon stat-icon-success">
              <GoChecklist />


            </div>
            </div>
            <div class="stat-card-body">
              <span class="stat-card-title">Correct = {key}</span>
              <strong class="stat-card-value">{answerCounts[key]}</strong>
              {/* <small class="db-kpi-note">Enrolled in institute</small> */}
              </div>
              </article>

        ))}
      </div>

      {error && (
        <div className="sqb-alert sqb-alert-error" role="alert">
          <FiAlertCircle />
          <span>{error}</span>
        </div>
      )}

      {/* EXCEL IMPORT */}

      {canManageQuestionBank && (
        <section className="sqb-card common-card">
          <div className="panel-header">
            <div>
              <h3>Bulk Import from Excel</h3>
              <p>Add many MCQs at once in three simple steps.</p>
            </div>
          </div>

          <div className="cardbody">
            <div className="sqb-steps">
              <div className="sqb-step">
                <span className="sqb-step-number">1</span>
                <div>
                  <strong>Download template</strong>
                  <p>Use the exact column names.</p>
                  <button
                    type="button"
                    className="sqb-secondary sqb-small"
                    onClick={downloadTemplate}
                  >
                    <FiDownload />
                    Template
                  </button>
                </div>
              </div>

              <div className="sqb-step">
                <span className="sqb-step-number">2</span>
                <div>
                  <strong>Fill your questions</strong>
                  <p>
                    correctAnswer must be A, B, C or D. No marks column needed.
                  </p>
                </div>
              </div>

              <div className="sqb-step">
                <span className="sqb-step-number">3</span>
                <div>
                  <strong>Upload and import</strong>
                  <p>Review the preview, then click Import.</p>
                </div>
              </div>
            </div>

            <div
              className={`sqb-dropzone ${dragActive ? "is-active" : ""}`}
              onDragOver={(event) => {
                event.preventDefault();
                setDragActive(true);
              }}
              onDragLeave={() => setDragActive(false)}
              onDrop={handleDrop}
              onClick={() => fileInputRef.current?.click()}
              role="button"
              tabIndex={0}
              onKeyDown={(event) => {
                if (event.key === "Enter" || event.key === " ") {
                  event.preventDefault();
                  fileInputRef.current?.click();
                }
              }}
            >
              <FiUploadCloud />

              <strong>
                {excelFileName
                  ? excelFileName
                  : "Drag & drop your Excel file here, or click to browse"}
              </strong>

              <span>.xlsx or .xls, maximum 5 MB</span>

              <input
                ref={fileInputRef}
                type="file"
                accept=".xlsx,.xls"
                onChange={handleExcelFile}
                hidden
              />
            </div>

            {importReport && (
              <div
                className={`sqb-alert ${importReport.rejected.length > 0
                    ? "sqb-alert-warning"
                    : "sqb-alert-success"
                  }`}
                role="status"
              >
                {importReport.rejected.length > 0 ? (
                  <FiAlertCircle />
                ) : (
                  <FiCheckCircle />
                )}

                <div>
                  <strong>
                    {importReport.importedCount} MCQ(s) imported.
                  </strong>

                  {importReport.rejected.length > 0 && (
                    <ul className="sqb-rejected-list">
                      {importReport.rejected.map((item) => (
                        <li key={`${item.row}-${item.message}`}>
                          Excel row {item.row}: {item.message}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>
            )}

            {excelRows.length > 0 && (
              <>
                <div className="sqb-import-summary">
                  <div className="sqb-badges">
                    <span className="sqb-badge sqb-badge-ok">
                      <FiCheck /> {validExcelRows.length} valid
                    </span>

                    {invalidExcelCount > 0 && (
                      <span className="sqb-badge sqb-badge-error">
                        <FiAlertCircle /> {invalidExcelCount} need correction
                      </span>
                    )}
                  </div>

                  <div className="sqb-import-actions">
                    <button
                      type="button"
                      className="sqb-secondary"
                      onClick={clearExcel}
                      disabled={importing}
                    >
                      <FiX />
                      Clear
                    </button>

                    <button
                      type="button"
                      className="sqb-primary"
                      disabled={!validExcelRows.length || importing}
                      onClick={handleImport}
                    >
                      <FiUploadCloud />
                      {importing
                        ? "Importing..."
                        : `Import ${validExcelRows.length} MCQ(s)`}
                    </button>
                  </div>
                </div>

                {invalidExcelCount > 0 && (
                  <p className="sqb-hint">
                    Invalid rows will be skipped. Fix them in Excel and upload
                    again to add them.
                  </p>
                )}

                <div className="sqb-table-wrap">
                  <table className="sqb-table">
                    <thead>
                      <tr>
                        <th>Row</th>
                        <th>Status</th>
                        <th>Question</th>
                        <th>A</th>
                        <th>B</th>
                        <th>C</th>
                        <th>D</th>
                        <th>Answer</th>
                      </tr>
                    </thead>

                    <tbody>
                      {excelRows.map((row) => (
                        <tr
                          key={row.rowNumber}
                          className={
                            row.errors.length ? "sqb-row-error" : ""
                          }
                        >
                          <td>{row.rowNumber}</td>

                          <td>
                            {row.errors.length > 0 ? (
                              <div className="sqb-row-messages">
                                {row.errors.map((message) => (
                                  <span
                                    key={message}
                                    className="sqb-badge sqb-badge-error"
                                  >
                                    {message}
                                  </span>
                                ))}
                              </div>
                            ) : (
                              <div className="sqb-row-messages">
                                <span className="sqb-badge sqb-badge-ok">
                                  Ready
                                </span>

                                {row.warnings.map((message) => (
                                  <span
                                    key={message}
                                    className="sqb-badge sqb-badge-warn"
                                  >
                                    {message}
                                  </span>
                                ))}
                              </div>
                            )}
                          </td>

                          <td className="sqb-cell-question">
                            {row.questionText}
                          </td>
                          <td>{row.optionA}</td>
                          <td>{row.optionB}</td>
                          <td>{row.optionC}</td>
                          <td>{row.optionD}</td>
                          <td>
                            <span className="sqb-answer-pill">
                              {row.correctAnswer || "-"}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </div>
        </section>
      )}

      {/* QUESTION LIST */}

      <section className="sqb-card common-card">
        <div className="panel-header">
          <div>
            <h3>MCQs in this Subject</h3>
            <p>
              Showing {visibleQuestions.length} of {questions.length}{" "}
              question(s)
            </p>
          </div>

          <div className="sqb-filters">
            <div className="input-search">
              <FiSearch />
              <input
                aria-label="Search MCQs"
                placeholder="Search question or option..."
                value={search}
                onChange={(event) => {
                  setSearch(event.target.value);
                  setPage(1);
                }}
              />

            </div>

            {/* <div className="sqb-chip-group" role="group" aria-label="Filter by correct answer">
            {["ALL", ...OPTION_KEYS].map((key) => (
              <button
                key={key}
                type="button"
                className={`sqb-chip ${
                  answerFilter === key ? "is-active" : ""
                }`}
                onClick={() => {
                  setAnswerFilter(key);
                  setPage(1);
                }}
              >
                {key === "ALL" ? "All answers" : `Answer ${key}`}
              </button>
            ))}
          </div> */}
          </div>

        </div>


        <div className="cardbody">
          {visibleQuestions.length === 0 ? (
            <div className="sqb-empty">
              <FiFileText />

              <h3>{hasFilters ? "No matching MCQs" : "No MCQs yet"}</h3>

              <p>
                {hasFilters
                  ? "Try a different search or filter."
                  : "Add an MCQ manually or import many from Excel."}
              </p>

              {hasFilters ? (
                <button
                  type="button"
                  className="sqb-secondary"
                  onClick={() => {
                    setSearch("");
                    setAnswerFilter("ALL");
                    setPage(1);
                  }}
                >
                  Clear filters
                </button>
              ) : (
                canManageQuestionBank && (
                  <button
                    type="button"
                    className="sqb-primary"
                    onClick={startNewQuestion}
                  >
                    <FiPlus />
                    Add first MCQ
                  </button>
                )
              )}
            </div>
          ) : (
            <>
              <div className="sqb-question-list">
                {pagedQuestions.map((question, index) => (
                  <article
                    className="sqb-question"
                    key={question._id}
                  >
                    <div className="sqb-question-head">
                      <span className="sqb-question-number">
                        Q{(currentPage - 1) * pageSize + index + 1}
                      </span>

                      <p>{question.questionText}</p>

                      <div className="sqb-inline-actions">
                        {canManageQuestionBank ? (
                          <>
                            <button
                              type="button"
                              className="sqb-icon-button"
                              title="Edit MCQ"
                              aria-label="Edit MCQ"
                              onClick={() => startEdit(question)}
                            >
                              <FiEdit2 />
                            </button>

                            <button
                              type="button"
                              className="sqb-icon-button sqb-delete"
                              title="Delete MCQ"
                              aria-label="Delete MCQ"
                              disabled={deletingId === question._id}
                              onClick={() => handleDelete(question)}
                            >
                              <FiTrash2 />
                            </button>
                          </>
                        ) : (
                          <span className="sqb-readonly">Read only</span>
                        )}
                      </div>
                    </div>

                    <div className="sqb-option-grid">
                      {OPTION_KEYS.map((key) => {
                        const isCorrect = question.correctAnswer === key;

                        return (
                          <div
                            key={key}
                            className={`sqb-option ${isCorrect ? "is-correct" : ""
                              }`}
                          >
                            <span className="sqb-option-key">{key}</span>
                            <span className="sqb-option-text">
                              {question[`option${key}`]}
                            </span>
                            {isCorrect && (
                              <FiCheckCircle
                                className="sqb-option-check"
                                aria-label="Correct answer"
                              />
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </article>
                ))}
              </div>

              
            </>
          )}
        </div>
        <div className="ems-pagination-footer">
                <div className="ems-pagination-count">
                  Showing <strong className="heiglight-cout">{pagedQuestions.length}</strong> Of{" "}
                  <strong className="heiglight-cout" >{visibleQuestions.length}</strong> MCQs
                </div>

                <nav
                  className="ems-pagination-buttons"
                  aria-label="Pagination"
                >
                  <button
                    type="button"
                    className="sqb-page-nav"
                    disabled={currentPage === 1}
                    onClick={() => setPage(currentPage - 1)}
                  >
                    <FiChevronLeft />
                    Prev
                  </button>

                  {getPageNumbers(currentPage, totalPages).map((item) =>
                    typeof item === "string" ? (
                      <span key={item} className="sqb-page-gap">
                        …
                      </span>
                    ) : (
                      <button
                        key={item}
                        type="button"
                        className={`sqb-page-number ${item === currentPage ? "ems-pagination-active" : ""
                          }`}
                        aria-current={
                          item === currentPage ? "page" : undefined
                        }
                        onClick={() => setPage(item)}
                      >
                        {item}
                      </button>
                    )
                  )}

                  <button
                    type="button"
                    className="sqb-page-nav"
                    disabled={currentPage === totalPages}
                    onClick={() => setPage(currentPage + 1)}
                  >
                    Next
                    <FiChevronRight />
                  </button>
                </nav>

                <select
                  className="sqb-page-size"
                  aria-label="Rows per page"
                  value={pageSize}
                  onChange={(event) => {
                    setPageSize(Number(event.target.value));
                    setPage(1);
                  }}
                >
                  {PAGE_SIZE_OPTIONS.map((size) => (
                    <option key={size} value={size}>
                      {size} / Page
                    </option>
                  ))}
                </select>
              </div>

      </section>

      {/* ADD / EDIT MODAL */}

      {canManageQuestionBank && showForm && (
        <div
          className="sqb-modal-backdrop"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget && !saving) {
              resetForm();
            }
          }}
        >
          <section
            className="sqb-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="sqb-modal-title"
          >
            <div className="sqb-modal-header">
              <h2 id="sqb-modal-title">
                {editingId ? "Edit MCQ" : "Add MCQ"}
              </h2>

              <button
                type="button"
                className="sqb-icon-button"
                onClick={resetForm}
                aria-label="Close form"
                disabled={saving}
              >
                <FiX />
              </button>
            </div>

            <form onSubmit={handleSave} noValidate>
              <div className="sqb-modal-body">
                <div className="input-felid">
                  <label>Question <span className="required">*</span> </label>

                  <textarea
                    id="sqb-question"
                    ref={questionInputRef}
                    name="questionText"
                    value={form.questionText}
                    onChange={changeField}
                    rows={3}
                    maxLength={5000}
                    placeholder="Type the question here"
                    aria-invalid={Boolean(fieldErrors.questionText)}
                  />

                  <div className="sqb-field-meta">
                    {fieldErrors.questionText ? (
                      <span className="sqb-field-error">
                        {fieldErrors.questionText}
                      </span>
                    ) : (
                      <span />
                    )}

                    <small>{form.questionText.length}/5000</small>
                  </div>
                </div>

                <div className="sqb-form-grid">
                  {OPTION_KEYS.map((key) => (
                    <div className="input-felid" key={key}>
                      <label htmlFor={`sqb-option-${key}`}>
                        Option {key} <span className="required">*</span>
                      </label>

                      <input
                        id={`sqb-option-${key}`}
                        name={`option${key}`}
                        value={form[`option${key}`]}
                        onChange={changeField}
                        maxLength={1000}
                        placeholder={`Answer option ${key}`}
                        aria-invalid={Boolean(
                          fieldErrors[`option${key}`]
                        )}
                      />

                      {fieldErrors[`option${key}`] && (
                        <span className="sqb-field-error">
                          {fieldErrors[`option${key}`]}
                        </span>
                      )}
                    </div>
                  ))}
                </div>

                <fieldset className="sqb-field">
                  <legend>Correct Answer <span className="required">*</span> </legend>
                  <div className="gap-blank-5"></div>
                  <div className="sqb-correct-grid">
                    {OPTION_KEYS.map((key) => (
                      <label
                        key={key}
                        className={`sqb-correct-choice ${form.correctAnswer === key ? "is-selected" : ""
                          }`}
                      >
                        <input
                          type="radio"
                          name="correctAnswer"
                          value={key}
                          checked={form.correctAnswer === key}
                          onChange={changeField}
                        />
                        Option {key}
                      </label>
                    ))}
                  </div>

                  {fieldErrors.correctAnswer && (
                    <span className="sqb-field-error">
                      {fieldErrors.correctAnswer}
                    </span>
                  )}
                </fieldset>
              </div>

              <div className="sqb-modal-footer">
                <button
                  type="button"
                  className="themebtn themebtnline"
                  onClick={resetForm}
                  disabled={saving}
                >
                  Cancel
                </button>

                <button
                  type="submit"
                  className="themebtn"
                  disabled={saving}
                >
                  <FiSave />
                  {saving
                    ? "Saving..."
                    : editingId
                      ? "Update MCQ"
                      : "Save MCQ"}
                </button>
              </div>
            </form>
          </section>
        </div>
      )}
    </div>
  );
}