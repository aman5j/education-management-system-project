import api from "./api";

const dashboardService = {
  getSummary: ({ signal } = {}) =>
    api.get("/dashboard/summary", { signal }),
  getRecentAdmissions: ({ signal } = {}) =>
    api.get("/dashboard/recent-admissions", { signal }),
  getFeeSummary: ({ signal } = {}) =>
    api.get("/dashboard/fee-summary", { signal }),
  getPendingActions: ({ signal } = {}) =>
    api.get("/dashboard/pending-actions", { signal }),
  getOverview: ({ signal } = {}) =>
    api.get("/dashboard/overview", { signal }),
  searchStudents: (search, { signal } = {}) =>
    api.get("/students", {
      params: {
        search,
        page: 1,
        limit: 8,
        sortBy: "firstName",
        sortOrder: "asc",
      },
      signal,
    }),
};

export default dashboardService;
