
import api from "./api";

export const getHallTickets = (params = {}) =>
  api.get("/hall-tickets", {
    params,
    silent: true,
  });

export const getHallTicket = (id) => {
  if (!id) {
    throw new Error("Hall ticket ID is required.");
  }

  return api.get(`/hall-tickets/${id}`, {
    silent: true,
  });
};

export const getEligibleHallTicketStudents = (courseId) =>
  api.get("/hall-tickets/eligible-students", {
    params: { course_id: courseId },
    silent: true,
  });

export const generateHallTickets = (payload) =>
  api.post("/hall-tickets/generate", payload, {
    silent: true,
  });

export const cancelHallTicket = (id) => {
  if (!id) {
    throw new Error("Hall ticket ID is required.");
  }

  return api.patch(`/hall-tickets/${id}/cancel`, {}, {
    silent: true,
  });
};

export const rescheduleMissedHallTicket = (id, payload) => {
  if (!id) {
    throw new Error("Hall ticket ID is required.");
  }

  return api.patch(
    `/hall-tickets/${id}/reschedule-missed`,
    payload,
    {
      silent: true,
    }
  );
};
