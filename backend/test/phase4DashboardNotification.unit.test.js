import test from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";

import Student from "../src/models/Student.js";
import StudentAdmission from "../src/models/StudentAdmission.js";
import Course from "../src/models/Course.js";
import Payment from "../src/models/Payment.js";
import Expense from "../src/models/Expense.js";
import User from "../src/models/User.js";
import InstituteSettings from "../src/models/InstituteSettings.js";
import Notification from "../src/models/Notification.js";

import {
  getDashboardSummary,
  getRecentAdmissions,
} from "../src/controllers/dashboard.controller.js";
import {
  getNotifications,
  getUnreadCount,
  markNotificationAsRead,
  markAllNotificationsAsRead,
  deleteNotification,
} from "../src/controllers/notification.controller.js";

const INSTITUTE_A = new mongoose.Types.ObjectId("660000000000000000000501");
const USER_1 = new mongoose.Types.ObjectId("660000000000000000000502");
const NOTIF_1 = new mongoose.Types.ObjectId("660000000000000000000503");

const createMockRes = () => ({
  statusCode: 200,
  body: null,
  status(code) {
    this.statusCode = code;
    return this;
  },
  json(payload) {
    this.body = payload;
    return this;
  },
});

const createChain = (result) => {
  const chain = {
    populateArgs: [],
    select() {
      return chain;
    },
    sort() {
      return chain;
    },
    skip() {
      return chain;
    },
    limit() {
      return chain;
    },
    populate(arg) {
      chain.populateArgs.push(arg);
      return chain;
    },
    lean() {
      return Promise.resolve(result);
    },
  };
  return chain;
};

const patch = (obj, key, fn) => {
  const orig = obj[key];
  obj[key] = fn;
  return () => {
    obj[key] = orig;
  };
};

// ==================================================
// ADMIN DASHBOARD SUMMARY — $FACET CONSOLIDATION
// ==================================================

test("getDashboardSummary consolidates counts/totals into $facet pipelines (15 -> 7 DB ops)", async () => {
  const calls = [];
  const restores = [
    patch(Student, "aggregate", (pipeline) => {
      calls.push({ model: "Student", method: "aggregate", pipeline });
      assert.equal(String(pipeline[0].$match.instituteId), String(INSTITUTE_A));
      return Promise.resolve([
        {
          total: [{ count: 50 }],
          active: [{ count: 42 }],
          newThisMonth: [{ count: 5 }],
        },
      ]);
    }),
    patch(Course, "countDocuments", (q) => {
      calls.push({ model: "Course", method: "countDocuments", q });
      return Promise.resolve(8);
    }),
    patch(StudentAdmission, "aggregate", (pipeline) => {
      calls.push({ model: "StudentAdmission", method: "aggregate", pipeline });
      return Promise.resolve([
        {
          total: [{ count: 60 }],
          newThisMonth: [{ count: 7 }],
          pendingFees: [{ total: 12500.5 }],
        },
      ]);
    }),
    patch(Payment, "aggregate", (pipeline) => {
      calls.push({ model: "Payment", method: "aggregate", pipeline });
      return Promise.resolve([{ total: 40000 }]);
    }),
    patch(Expense, "aggregate", (pipeline) => {
      calls.push({ model: "Expense", method: "aggregate", pipeline });
      return Promise.resolve([
        {
          yearTotal: [{ total: 15000 }],
          monthTotal: [{ total: 2500 }],
        },
      ]);
    }),
    patch(User, "aggregate", (pipeline) => {
      calls.push({ model: "User", method: "aggregate", pipeline });
      return Promise.resolve([
        {
          total: [{ count: 20 }],
          active: [{ count: 18 }],
          suspended: [{ count: 2 }],
          todayNew: [{ count: 1 }],
        },
      ]);
    }),
    patch(InstituteSettings, "findOne", () =>
      createChain({ instituteName: "Alpha Academy" })
    ),
  ];

  try {
    const res = createMockRes();
    await getDashboardSummary(
      { institute: { instituteId: INSTITUTE_A } },
      res,
      (err) => {
        throw err;
      }
    );

    assert.equal(res.statusCode, 200);
    assert.equal(calls.length, 6); // + 1 InstituteSettings.findOne = 7 total DB ops
    assert.equal(res.body.data.totalStudents, 50);
    assert.equal(res.body.data.activeStudents, 42);
    assert.equal(res.body.data.newStudentsThisMonth, 5);
    assert.equal(res.body.data.totalAdmissions, 60);
    assert.equal(res.body.data.newAdmissions, 7);
    assert.equal(res.body.data.pendingFees, 12500.5);
    assert.equal(res.body.data.totalExpenses, 15000);
    assert.equal(res.body.data.thisMonthExpenses, 2500);
    assert.equal(res.body.data.totalUsers, 20);
    assert.equal(res.body.data.activeUsers, 18);
    assert.equal(res.body.data.suspendedUsers, 2);
    assert.equal(res.body.data.todayNewUsers, 1);
    assert.equal(res.body.data.instituteName, "Alpha Academy");
  } finally {
    restores.forEach((fn) => fn());
  }
});

test("getRecentAdmissions enforces match: { instituteId } on student and course populate", async () => {
  let capturedChain = null;
  const restore = patch(StudentAdmission, "find", (q) => {
    assert.equal(String(q.instituteId), String(INSTITUTE_A));
    capturedChain = createChain([
      {
        _id: new mongoose.Types.ObjectId(),
        student_id: { firstName: "Ravi", surname: "Kumar", email: "r@e.com", rollNo: "R1" },
        course_id: { courseTitle: "BCA" },
        status: "Active",
        admission_date: new Date("2026-10-01T00:00:00.000Z"),
      },
    ]);
    return capturedChain;
  });

  try {
    const res = createMockRes();
    await getRecentAdmissions(
      { institute: { instituteId: INSTITUTE_A } },
      res,
      (err) => {
        throw err;
      }
    );

    assert.equal(res.statusCode, 200);
    assert.equal(capturedChain.populateArgs.length, 2);
    assert.equal(
      String(capturedChain.populateArgs[0].match.instituteId),
      String(INSTITUTE_A)
    );
    assert.equal(
      String(capturedChain.populateArgs[1].match.instituteId),
      String(INSTITUTE_A)
    );
  } finally {
    restore();
  }
});

// ==================================================
// NOTIFICATIONS — TENANT GUARD & DEDUPED COUNT
// ==================================================

test("notification handlers reject missing/invalid institute context with 403", async () => {
  const handlers = [
    getNotifications,
    getUnreadCount,
    markNotificationAsRead,
    markAllNotificationsAsRead,
    deleteNotification,
  ];
  for (const handler of handlers) {
    const res = createMockRes();
    await handler(
      { query: {}, params: { id: String(NOTIF_1) }, user: { _id: USER_1 }, institute: null },
      res
    );
    assert.equal(res.statusCode, 403);
    assert.equal(res.body.success, false);
  }
});

test("getNotifications skips duplicate countDocuments when unreadOnly=true", async () => {
  let countCalls = 0;
  const restores = [
    patch(Notification, "find", (q) => {
      assert.equal(String(q.instituteId), String(INSTITUTE_A));
      assert.equal(String(q.recipient), String(USER_1));
      assert.equal(q.isRead, false);
      return createChain([{ _id: NOTIF_1, title: "Fee due", isRead: false }]);
    }),
    patch(Notification, "countDocuments", () => {
      countCalls += 1;
      return Promise.resolve(3);
    }),
  ];

  try {
    const res = createMockRes();
    await getNotifications(
      {
        query: { page: "1", limit: "10", unreadOnly: "true" },
        user: { _id: USER_1 },
        institute: { instituteId: INSTITUTE_A },
      },
      res
    );

    assert.equal(res.statusCode, 200);
    assert.equal(countCalls, 1, "Expected duplicate countDocuments to be skipped");
    assert.equal(res.body.data.unreadCount, 3);
    assert.equal(res.body.data.pagination.total, 3);
  } finally {
    restores.forEach((fn) => fn());
  }
});

test("notification mutations enforce invalid ID 400 and recipient+instituteId scoping", async () => {
  const resInvalid = createMockRes();
  await markNotificationAsRead(
    { params: { id: "bad-id" }, user: { _id: USER_1 }, institute: { instituteId: INSTITUTE_A } },
    resInvalid
  );
  assert.equal(resInvalid.statusCode, 400);

  let updateQuery = null;
  const restoreUpdate = patch(Notification, "findOneAndUpdate", (q) => {
    updateQuery = q;
    return createChain({ _id: NOTIF_1, isRead: true });
  });
  try {
    const res = createMockRes();
    await markNotificationAsRead(
      { params: { id: String(NOTIF_1) }, user: { _id: USER_1 }, institute: { instituteId: INSTITUTE_A } },
      res
    );
    assert.equal(res.statusCode, 200);
    assert.equal(String(updateQuery.recipient), String(USER_1));
    assert.equal(String(updateQuery.instituteId), String(INSTITUTE_A));
  } finally {
    restoreUpdate();
  }
});
