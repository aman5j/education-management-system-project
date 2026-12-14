export const EMPTY_LIVE_CLASS_FORM = {
  title: "",
  description: "",
  course_id: "",
  subject_id: "",
  batch_id: "",
  facultyId: "",
  scheduledStartAt: "",
  scheduledEndAt: "",
};

export const DEFAULT_LIVE_CLASS_SUMMARY = {
  total: 0,
  upcoming: 0,
  live: 0,
  completed: 0,
  cancelled: 0,
  draft: 0,
};

export const DEFAULT_PAGINATION = {
  total: 0,
  page: 1,
  limit: 10,
  totalPages: 0,
};

export const getResponseData = (response) =>
  response?.data?.data ?? response?.data ?? {};

export const getId = (item) => String(item?._id || item?.id || item || "");

export const toDateTimeLocal = (value) => {
  if (!value) return "";

  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";

  const offsetMs = date.getTimezoneOffset() * 60000;
  return new Date(date.getTime() - offsetMs).toISOString().slice(0, 16);
};

export const formatScheduleDateTime = (value) => {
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

export const getStatusClassName = (status) => {
  switch (status) {
    case "Scheduled":
      return "is-scheduled";
    case "Live":
      return "is-live";
    case "Completed":
      return "is-completed";
    case "Cancelled":
      return "is-cancelled";
    default:
      return "is-draft";
  }
};

export const getProvisioningMeta = (item) => {
  const status = item?.meetingProvisioning?.status || "not_started";
  switch (status) {
    case "ready":
      return {
        status,
        label: "Ready",
        className: "is-ready",
      };
    case "pending":
      return {
        status,
        label: "Pending",
        className: "is-pending",
      };
    case "failed":
      return {
        status,
        label: "Failed",
        className: "is-failed",
      };
    case "unknown":
      return {
        status,
        label: "Outcome unknown",
        className: "is-unknown",
      };
    default:
      return {
        status: "not_started",
        label: "Not created",
        className: "is-not-started",
      };
  }
};

export const formatProviderLabel = (provider) => {
  if (provider === "google_meet") return "Google Meet";
  if (provider === "jitsi") return "Jitsi";
  return provider || "Google Meet";
};

export const buildLocalDateBoundsUtc = (dateText) => {
  if (!dateText || !/^\d{4}-\d{2}-\d{2}$/.test(dateText)) {
    return null;
  }

  const [year, month, day] = dateText.split("-").map(Number);
  const start = new Date(year, month - 1, day, 0, 0, 0, 0);
  const end = new Date(year, month - 1, day, 23, 59, 59, 999);

  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) {
    return null;
  }

  return {
    dateFrom: start.toISOString(),
    dateTo: end.toISOString(),
  };
};
