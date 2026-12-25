import api from "./api";

const dashboardService = {
  getSummary: () => api.get("/dashboard/summary"),
  getRecentAdmissions: () => api.get("/dashboard/recent-admissions"),
  getFeeSummary: () => api.get("/dashboard/fee-summary"),
  getPendingActions: () => api.get("/dashboard/pending-actions"),
  getOverview: () => api.get("/dashboard/overview"),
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
