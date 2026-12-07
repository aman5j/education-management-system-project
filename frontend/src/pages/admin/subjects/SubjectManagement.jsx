import { useCallback, useEffect, useRef, useState } from "react";
import {
  useLocation,
  useNavigate,
  useSearchParams,
  Navigate,
} from "react-router-dom";
import { FiPlus, FiRefreshCw } from "react-icons/fi";

import { useAuth } from "../../../context/AuthContext";
import { hasPermission } from "../../../utils/permissions";

import {
  getSubjects,
  deleteSubject,
} from "../../../services/subjectService";

import SubjectFilters from "../../../components/subjects/SubjectFilters";
import SubjectTable from "../../../components/subjects/SubjectTable";
import Pagination from "../../../components/common/Pagination";

import notification, {
  getApiErrorMessage,
} from "../../../utils/notification";

import "../../../styles/SubjectManagement.css";

const INITIAL_FILTERS = {
  search: "",
  status: "",
};

const DEFAULT_PAGE = 1;
const DEFAULT_LIMIT = 10;
const MAX_LIMIT = 100;
const SEARCH_DEBOUNCE_MS = 400;

const toPositiveInt = (value, fallback, max = Infinity) => {
  const number = parseInt(value, 10);

  if (!Number.isFinite(number) || number < 1) return fallback;

  return Math.min(number, max);
};

export default function SubjectManagement() {
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();

  const basePath = location.pathname.startsWith("/staff")
    ? "/staff"
    : "/admin";

  const { user, loading: authLoading } = useAuth();

  const canView = hasPermission(user, "subjects.view");
  const canCreate = hasPermission(user, "subjects.create");
  const canUpdate = hasPermission(user, "subjects.update");
  const canDelete = hasPermission(user, "subjects.delete");
  const canViewQuestionBank = hasPermission(
    user,
    "question_bank.view"
  );
  const canManageQuestionBank = hasPermission(
    user,
    "question_bank.manage"
  );

  const [subjects, setSubjects] = useState([]);

  // Filters, page and limit start from the URL, so a refresh or the
  // browser Back button (e.g. returning from the Question Bank) keeps
  // the admin exactly where they were.
  const [filters, setFilters] = useState(() => ({
    search: searchParams.get("search") || INITIAL_FILTERS.search,
    status: searchParams.get("status") || INITIAL_FILTERS.status,
  }));

  const [searchInput, setSearchInput] = useState(filters.search);

  const [page, setPage] = useState(() =>
    toPositiveInt(searchParams.get("page"), DEFAULT_PAGE)
  );

  const [limit, setLimit] = useState(() =>
    toPositiveInt(searchParams.get("limit"), DEFAULT_LIMIT, MAX_LIMIT)
  );

  const [pagination, setPagination] = useState({
    total: 0,
    totalPages: 0,
  });

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [refreshKey, setRefreshKey] = useState(0);

  const listRef = useRef(null);

  // --------------------------------------------------
  // KEEP URL IN SYNC (shareable / refresh-safe)
  // --------------------------------------------------

  useEffect(() => {
    const next = new URLSearchParams();

    if (filters.search) next.set("search", filters.search);
    if (filters.status) next.set("status", filters.status);
    if (page !== DEFAULT_PAGE) next.set("page", String(page));
    if (limit !== DEFAULT_LIMIT) next.set("limit", String(limit));

    if (next.toString() !== searchParams.toString()) {
      setSearchParams(next, { replace: true });
    }
  }, [filters, page, limit, searchParams, setSearchParams]);

  // --------------------------------------------------
  // DEBOUNCED SEARCH (no API call on every key press)
  // --------------------------------------------------

  useEffect(() => {
    const value = searchInput.trim();

    if (value === filters.search) return undefined;

    const timer = setTimeout(() => {
      setFilters((previous) => ({ ...previous, search: value }));
      setPage(DEFAULT_PAGE);
    }, SEARCH_DEBOUNCE_MS);

    return () => clearTimeout(timer);
  }, [searchInput, filters.search]);

  // --------------------------------------------------
  // LOAD SUBJECTS
  // --------------------------------------------------

  useEffect(() => {
    if (authLoading) return undefined;

    if (!user || !canView) {
      setSubjects([]);
      setPagination({ total: 0, totalPages: 0 });
      setLoading(false);
      return undefined;
    }

    const controller = new AbortController();

    const loadSubjects = async () => {
      try {
        setLoading(true);
        setLoadError("");

        const response = await getSubjects(
          {
            page,
            limit,
            search: filters.search,
            status: filters.status,
            sortBy: "subjectName",
            sortOrder: "asc",
          },
          {
            signal: controller.signal,
          }
        );

        const payload = response?.data;

        const total = Number(payload?.pagination?.total) || 0;
        const totalPages =
          Number(payload?.pagination?.totalPages) || 0;

        setSubjects(Array.isArray(payload?.data) ? payload.data : []);
        setPagination({ total, totalPages });

        // The current page no longer exists (e.g. after deleting or
        // filtering), so move to the last available page.
        if (totalPages > 0 && page > totalPages) {
          setPage(totalPages);
        }
      } catch (error) {
        if (
          error.code === "ERR_CANCELED" ||
          error.name === "CanceledError"
        ) {
          return;
        }

        const message = getApiErrorMessage(error);

        setSubjects([]);
        setPagination({ total: 0, totalPages: 0 });
        setLoadError(message);
        notification.error(message);
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      }
    };

    loadSubjects();

    return () => {
      controller.abort();
    };
  }, [
    authLoading,
    user,
    canView,
    filters,
    page,
    limit,
    refreshKey,
  ]);

  // --------------------------------------------------
  // HANDLERS
  // --------------------------------------------------

  const scrollToList = useCallback(() => {
    listRef.current?.scrollIntoView({
      behavior: "smooth",
      block: "start",
    });
  }, []);

  const handleFilterChange = useCallback((name, value) => {
    if (name === "search") {
      setSearchInput(value);
      return;
    }

    setFilters((previous) => ({
      ...previous,
      [name]: value,
    }));

    setPage(DEFAULT_PAGE);
  }, []);

  const handleReset = useCallback(() => {
    setSearchInput("");
    setFilters({ ...INITIAL_FILTERS });
    setPage(DEFAULT_PAGE);
  }, []);

  const handleLimitChange = useCallback(
    (nextLimit) => {
      setLimit(toPositiveInt(nextLimit, DEFAULT_LIMIT, MAX_LIMIT));
      setPage(DEFAULT_PAGE);
      scrollToList();
    },
    [scrollToList]
  );

  const handlePageChange = useCallback(
    (nextPage) => {
      setPage(nextPage);
      scrollToList();
    },
    [scrollToList]
  );

  const handleRefresh = useCallback(() => {
    setRefreshKey((previous) => previous + 1);
  }, []);

  const handleDelete = useCallback(
    async (subject) => {
      if (!canDelete) {
        notification.error(
          "You do not have permission to delete subjects."
        );
        return;
      }

      const subjectId = subject?._id || subject?.id;

      if (!subjectId) {
        notification.error("Subject ID is missing.");
        return;
      }

      const subjectName = subject?.subjectName || "this subject";

      const confirmed = await notification.confirmDelete(
        `"${subjectName}"`
      );

      if (!confirmed) return;

      try {
        await deleteSubject(subjectId);

        notification.success("Subject deleted successfully.");

        if (subjects.length === 1 && page > 1) {
          setPage((previous) => previous - 1);
        } else {
          setRefreshKey((previous) => previous + 1);
        }
      } catch (error) {
        notification.error(getApiErrorMessage(error));
      }
    },
    [subjects.length, page, canDelete]
  );

  // --------------------------------------------------
  // PERMISSION STATES
  // --------------------------------------------------

  if (authLoading) {
    return (
      <div className="subject-page">
        <p>Checking permissions...</p>
      </div>
    );
  }

  if (!user) {
    return <Navigate to="/login" replace />;
  }

  if (!canView) {
    return (
      <div className="subject-page">
        <div className="subject-alert subject-alert-error" role="alert">
          You do not have permission to view Subjects.
        </div>
      </div>
    );
  }

  // --------------------------------------------------
  // PAGE UI
  // --------------------------------------------------

  const hasActiveFilters = Boolean(
    searchInput.trim() || filters.status
  );

  return (
    <div className="subject-page">
      <div className="page-header">
        <div>
          <h1>Subject Management</h1>

          <p className="subject-subtitle">
            {loading && !subjects.length
              ? "Loading subjects..."
              : `${pagination.total} subject${
                  pagination.total === 1 ? "" : "s"
                }${hasActiveFilters ? " found" : " in total"}`}
          </p>
        </div>

        <div className="subject-header-actions">
          <button
            type="button"
            className="themebtn themebtnline"
            onClick={handleRefresh}
            disabled={loading}
            title="Refresh list"
            aria-label="Refresh subjects"
          >
            <FiRefreshCw
              aria-hidden="true"
              className={loading ? "subject-spin" : ""}
            />
            Refresh
          </button>

          {canCreate && (
            <button
              type="button"
              className="themebtn"
              onClick={() => navigate(`${basePath}/subjects/add`)}
            >
              <FiPlus aria-hidden="true" />
              Add Subject
            </button>
          )}
        </div>
      </div>

      <SubjectFilters
        filters={{ ...filters, search: searchInput }}
        onChange={handleFilterChange}
        onReset={handleReset}
      />

      {loadError && !loading && (
        <div
          className="subject-alert subject-alert-error subject-alert-retry"
          role="alert"
        >
          <span>{loadError}</span>

          <button
            type="button"
            className="subject-retry"
            onClick={handleRefresh}
          >
            <FiRefreshCw aria-hidden="true" />
            Try again
          </button>
        </div>
      )}

      <div className="common-card" ref={listRef}>
        <SubjectTable
          subjects={subjects}
          loading={loading}
          canView={canView}
          canUpdate={canUpdate}
          canDelete={canDelete}
          canViewQuestionBank={canViewQuestionBank}
          canManageQuestionBank={canManageQuestionBank}
          onView={(id) =>
            navigate(`${basePath}/subjects/view/${id}`)
          }
          onEdit={(id) => {
            if (canUpdate) {
              navigate(`${basePath}/subjects/edit/${id}`);
            }
          }}
          onDelete={handleDelete}
          onQuestionBank={(id) => {
            if (canViewQuestionBank) {
              navigate(`${basePath}/subjects/${id}/question-bank`);
            }
          }}
        />

        {!loading && pagination.total > 0 && (
          <Pagination
            page={page}
            totalPages={pagination.totalPages}
            total={pagination.total}
            itemCount={subjects.length}
            itemLabel="subjects"
            limit={limit}
            loading={loading}
            onPageChange={handlePageChange}
            onLimitChange={handleLimitChange}
          />
        )}
      </div>
    </div>
  );
}