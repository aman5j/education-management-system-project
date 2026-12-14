import mongoose from "mongoose";

import Payment from "../models/Payment.js";
import Student from "../models/Student.js";
import StudentAdmission from "../models/StudentAdmission.js";

import generateReceiptNumber from "../utils/generateReceiptNumber.js";

import {
  notifyAdmins,
} from "../services/notificationService.js";
import {
  createLedgerError,
  generateUniqueReceiptNumber,
  inspectAdmissionLedgerState,
  isTransactionUnsupportedError,
  roundCurrency,
  syncAdmissionPaidAmount,
} from "../services/admissionLedger.service.js";

const getAuthenticatedStudentId =
  async (req) => {
    const instituteId = req.institute?.instituteId;
    const studentRecordId = req.user?.studentRecord;

    if (
      !mongoose.isValidObjectId(instituteId) ||
      !mongoose.isValidObjectId(studentRecordId)
    ) {
      return null;
    }

    const student = await Student.findOne({
      _id: studentRecordId,
      instituteId,
    })
      .select("_id")
      .lean();

    return student?._id || null;
  };

const validateAdmissionAndStudent =
  async (
    studentId,
    admissionId,
    instituteId,
    session
  ) => {
    const admission =
      await StudentAdmission.findOne({ _id: admissionId, instituteId }).session(session);

    if (!admission) {
      const error =
        new Error(
          "Admission not found."
        );

      error.statusCode = 404;

      throw error;
    }

    if (
      String(admission.student_id) !==
      String(studentId)
    ) {
      const error =
        new Error(
          "Selected student does not belong to this admission."
        );

      error.statusCode = 400;

      throw error;
    }

    const student =
      await Student.findOne({ _id: studentId, instituteId }).session(session);

    if (!student) {
      const error =
        new Error(
          "Student not found."
        );

      error.statusCode = 404;

      throw error;
    }

    return {
      admission,
      student,
    };
  };

/*
|--------------------------------------------------------------------------
| GET /api/payments
|--------------------------------------------------------------------------
*/

// export const getPayments =
//   async (req, res) => {
//     try {
//       const {
//         search = "",
//         status = "",
//         payment_mode = "",
//         admission_id = "",
//         student_id = "",
//         page = 1,
//         limit = 10,
//         sort = "-payment_date",
//       } = req.query;

//       const currentPage = Math.max(
//         Number(page) || 1,
//         1
//       );

//       const perPage = Math.min(
//         Math.max(
//           Number(limit) || 10,
//           1
//         ),
//         100
//       );

//       const query = {};

//       if (req.user?.role === "student") {
//         const ownStudentId =
//           await getAuthenticatedStudentId(
//             req
//           );

//         if (!ownStudentId) {
//           return res.status(403).json({
//             success: false,
//             message:
//               "Student record could not be resolved.",
//           });
//         }

//         query.student_id =
//           ownStudentId;
//       } else {
//         if (student_id) {
//           query.student_id =
//             student_id;
//         }

//         if (admission_id) {
//           query.admission_id =
//             admission_id;
//         }
//       }

//       if (status) {
//         query.status = status;
//       }

//       if (payment_mode) {
//         query.payment_mode =
//           payment_mode;
//       }

//       /*
// |--------------------------------------------------------------------------
// | SEARCH
// |--------------------------------------------------------------------------
// |
// | Search:
// | 1. Receipt Number
// | 2. Notes
// | 3. Student Name
// | 4. Student Roll No
// |
// |--------------------------------------------------------------------------
// */

// if (search.trim()) {
//   const searchValue =
//     search.trim();

//   const escapedSearch =
//     searchValue.replace(
//       /[.*+?^${}()|[\]\\]/g,
//       "\\$&"
//     );

//   const regex =
//     new RegExp(
//       escapedSearch,
//       "i"
//     );

//   const matchingStudents =
//     await Student.find({
//       $or: [
//         {
//           firstName: regex,
//         },
//         {
//           surname: regex,
//         },
//         {
//           rollNo: regex,
//         },
//       ],
//     })
//       .select("_id")
//       .lean();

//   const studentIds =
//     matchingStudents.map(
//       (student) =>
//         student._id
//     );

//   paymentQuery.$or = [
//     {
//       receipt_no: regex,
//     },
//     {
//       notes: regex,
//     },
//     {
//       student_id: {
//         $in: studentIds,
//       },
//     },
//   ];
// }

//       // if (search.trim()) {
//       //   query.$or = [
//       //     {
//       //       receipt_no: {
//       //         $regex: search.trim(),
//       //         $options: "i",
//       //       },
//       //     },
//       //     {
//       //       notes: {
//       //         $regex: search.trim(),
//       //         $options: "i",
//       //       },
//       //     },
//       //   ];
//       // }

//       const sort = {};

//       sort[sortBy] =
//         sortOrder === "asc"
//           ? 1
//           : -1;

//       const skip =
//         (currentPage - 1) *
//         perPage;

//       const [
//         payments,
//         total,
//       ] = await Promise.all([
//         Payment.find(query)
//           // .populate(
//           //   "student_id",
//           //   "rollNo firstName surname mobile email"
//           // )
//           // .populate(
//           //   "admission_id",
//           //   "course_type course_fee final_amount paid_amount admission_date status"
//           // )
//           .populate({
//             path: "student_id",
//             select:
//               "rollNo firstName surname fatherName profileImage",
//           })
//           .populate({
//             path: "admission_id",
//             select:
//               "course_id batch_id course_type course_fee discount_type discount_value gst_amount final_amount paid_amount admission_fee admission_date status",
//             populate: [
//               {
//                 path: "course_id",
//                 select:
//                   "courseTitle courseType",
//               },
//               {
//                 path: "batch_id",
//                 select:
//                   "batch_name status",
//               },
//             ],
//           })
//           .sort(sort)
//           .skip(skip)
//           .limit(perPage)
//           .lean(),

//         Payment.countDocuments(query),
//       ]);

//       return res.status(200).json({
//         success: true,
//         data: {
//           payments,
//           pagination: {
//             page: currentPage,
//             limit: perPage,
//             total,
//             totalPages:
//               Math.ceil(
//                 total / perPage
//               ) || 1,
//           },
//         },
//       });
//     } catch (error) {
//       console.error(
//         "Get payments error:",
//         error
//       );

//       return res.status(500).json({
//         success: false,
//         message:
//           "Unable to load payments.",
//       });
//     }
//   };

/*
|--------------------------------------------------------------------------
| GET /api/payments
|--------------------------------------------------------------------------
*/

export const getPayments = async (req, res) => {
  try {
    const instituteId = req.institute?.instituteId;
    const {
      search = "",
      status = "",
      payment_mode = "",
      admission_id = "",
      student_id = "",
      page = 1,
      limit = 10,
      sort = "-payment_date",
    } = req.query;

    const currentPage = Math.max(Number(page) || 1, 1);

    const perPage = Math.min(
      Math.max(Number(limit) || 10, 1),
      100
    );

    const query = { instituteId };

    /*
    |--------------------------------------------------------------------------
    | STUDENT ACCESS
    |--------------------------------------------------------------------------
    */

    if (req.user?.role === "student") {
      const ownStudentId = await getAuthenticatedStudentId(req);

      if (!ownStudentId) {
        return res.status(403).json({
          success: false,
          message: "Student record could not be resolved.",
        });
      }

      query.student_id = ownStudentId;
    } else {
      /*
      |--------------------------------------------------------------------------
      | ADMIN / WEBSITE EDITOR FILTERS
      |--------------------------------------------------------------------------
      */

      if (student_id) {
        query.student_id = student_id;
      }

      if (admission_id) {
        query.admission_id = admission_id;
      }
    }

    /*
    |--------------------------------------------------------------------------
    | STATUS FILTER
    |--------------------------------------------------------------------------
    */

    if (status) {
      query.status = status;
    }

    /*
    |--------------------------------------------------------------------------
    | PAYMENT MODE FILTER
    |--------------------------------------------------------------------------
    */

    if (payment_mode) {
      query.payment_mode = payment_mode;
    }

    /*
    |--------------------------------------------------------------------------
    | SEARCH
    |--------------------------------------------------------------------------
    |
    | Search supports:
    |
    | 1. Receipt Number
    | 2. Notes
    | 3. Student First Name
    | 4. Student Surname
    | 5. Student Roll Number
    | 6. Full Student Name
    |
    |--------------------------------------------------------------------------
    */

    if (search.trim()) {
      const searchValue = search.trim();

      /*
      |--------------------------------------------------------------------------
      | Escape regex special characters
      |--------------------------------------------------------------------------
      */

      const escapeRegex = (value) => {
        return value.replace(
          /[.*+?^${}()|[\]\\]/g,
          "\\$&"
        );
      };

      const escapedSearch = escapeRegex(searchValue);

      const regex = new RegExp(
        escapedSearch,
        "i"
      );

      /*
      |--------------------------------------------------------------------------
      | Find students matching search
      |--------------------------------------------------------------------------
      */

      const searchTokens = searchValue
        .split(/\s+/)
        .filter(Boolean);

      let matchingStudents = [];

      /*
      |--------------------------------------------------------------------------
      | Single word search
      |--------------------------------------------------------------------------
      */

      if (searchTokens.length === 1) {
        matchingStudents = await Student.find({
          instituteId,
          $or: [
            {
              firstName: regex,
            },
            {
              surname: regex,
            },
            {
              rollNo: regex,
            },
          ],
        })
          .select("_id")
          .lean();
      } else {
        /*
        |--------------------------------------------------------------------------
        | Full name search
        |
        | Example:
        | Rahul Sharma
        |
        | Will match:
        | firstName = Rahul
        | surname = Sharma
        |--------------------------------------------------------------------------
        */

        const tokenConditions = searchTokens.map(
          (token) => {
            const tokenRegex = new RegExp(
              escapeRegex(token),
              "i"
            );

            return {
              $or: [
                {
                  firstName: tokenRegex,
                },
                {
                  surname: tokenRegex,
                },
                {
                  rollNo: tokenRegex,
                },
              ],
            };
          }
        );

        matchingStudents = await Student.find({
          instituteId,
          $and: tokenConditions,
        })
          .select("_id")
          .lean();
      }

      const studentIds = matchingStudents.map(
        (student) => student._id
      );

      /*
      |--------------------------------------------------------------------------
      | IMPORTANT:
      | Use query, NOT paymentQuery
      |--------------------------------------------------------------------------
      */

      query.$or = [
        {
          receipt_no: regex,
        },
        {
          notes: regex,
        },
        {
          student_id: {
            $in: studentIds,
          },
        },
      ];
    }

    /*
    |--------------------------------------------------------------------------
    | SORT
    |--------------------------------------------------------------------------
    */

    let sortObject = {
      payment_date: -1,
    };

    if (sort) {
      if (sort.startsWith("-")) {
        sortObject = {
          [sort.substring(1)]: -1,
        };
      } else {
        sortObject = {
          [sort]: 1,
        };
      }
    }

    /*
    |--------------------------------------------------------------------------
    | PAGINATION
    |--------------------------------------------------------------------------
    */

    const skip =
      (currentPage - 1) * perPage;

    /*
    |--------------------------------------------------------------------------
    | FETCH PAYMENTS
    |--------------------------------------------------------------------------
    */

    const [
      payments,
      total,
    ] = await Promise.all([
      Payment.find(query)
        .populate({
          path: "student_id",
          select:
            "rollNo firstName surname fatherName profileImage",
          match: { instituteId },
        })
        .populate({
          path: "admission_id",
          select:
            "course_id batch_id course_type course_fee discount_type discount_value gst_amount final_amount paid_amount admission_fee admission_date status",
          populate: [
            {
              path: "course_id",
              select:
                "courseTitle courseType",
              match: { instituteId },
            },
            {
              path: "batch_id",
              select:
                "batch_name status",
              match: { instituteId },
            },
          ],
          match: { instituteId },
        })
        .sort(sortObject)
        .skip(skip)
        .limit(perPage)
        .lean(),

      Payment.countDocuments(query),
    ]);

    /*
    |--------------------------------------------------------------------------
    | RESPONSE
    |--------------------------------------------------------------------------
    */

    return res.status(200).json({
      success: true,
      data: {
        payments,

        pagination: {
          page: currentPage,
          limit: perPage,
          total,

          totalPages:
            Math.ceil(
              total / perPage
            ) || 1,
        },
      },
    });
  } catch (error) {
    console.error(
      "Get payments error:",
      error
    );

    return res.status(500).json({
      success: false,
      message:
        error.message ||
        "Unable to load payments.",
    });
  }
};


/*
|--------------------------------------------------------------------------
| GET /api/payments/student/:studentId
|--------------------------------------------------------------------------
| Get complete payment history for one student
|--------------------------------------------------------------------------
*/

export const getStudentPaymentHistory = async (req, res) => {
  try {
    const instituteId = req.institute?.instituteId;
    const { studentId } = req.params;

    if (!mongoose.Types.ObjectId.isValid(studentId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid student ID.",
      });
    }

    /*
    |--------------------------------------------------------------------------
    | Get Student
    |--------------------------------------------------------------------------
    */

    const student = await Student.findOne({ _id: studentId, instituteId })
      .select(
        "rollNo firstName surname fatherName mobile email profileImage"
      )
      .lean();

    if (!student) {
      return res.status(404).json({
        success: false,
        message: "Student not found.",
      });
    }

    /*
    |--------------------------------------------------------------------------
    | Student authorization
    |--------------------------------------------------------------------------
    */

    if (req.user?.role === "student") {
      const authenticatedStudentId =
        await getAuthenticatedStudentId(req);

      if (
        !authenticatedStudentId ||
        String(authenticatedStudentId) !==
          String(studentId)
      ) {
        return res.status(403).json({
          success: false,
          message:
            "You are not authorized to access this student's payment history.",
        });
      }
    }

    /*
    |--------------------------------------------------------------------------
    | Get Payments
    |--------------------------------------------------------------------------
    */

    const payments = await Payment.find({
      student_id: studentId,
      instituteId,
    })
      .populate({
        path: "admission_id",
        select:
          "course_id batch_id course_type course_fee discount_type discount_value gst_amount final_amount paid_amount admission_fee admission_date status",
        populate: [
          {
            path: "course_id",
            select: "courseTitle courseType",
            match: { instituteId },
          },
          {
            path: "batch_id",
            select: "batch_name status",
            match: { instituteId },
          },
        ],
      })
      .sort({
        payment_date: -1,
        createdAt: -1,
      })
      .lean();

    /*
    |--------------------------------------------------------------------------
    | Calculate summary
    |--------------------------------------------------------------------------
    */

    const verifiedPayments = payments.filter(
      (payment) =>
        payment.status === "Verified"
    );

    const totalPaid = verifiedPayments.reduce(
      (total, payment) =>
        total + Number(payment.amount || 0),
      0
    );

    /*
    |--------------------------------------------------------------------------
    | Find latest admission
    |--------------------------------------------------------------------------
    */

    const latestAdmission =
      payments.find(
        (payment) =>
          payment.admission_id
      )?.admission_id || null;

    const totalFee = Number(
      latestAdmission?.final_amount || 0
    );

    const remainingAmount = Math.max(
      totalFee - totalPaid,
      0
    );

    /*
    |--------------------------------------------------------------------------
    | Response
    |--------------------------------------------------------------------------
    */

    return res.status(200).json({
      success: true,
      data: {
        student,

        admission: latestAdmission,

        summary: {
          totalFee: Number(
            totalFee.toFixed(2)
          ),

          totalPaid: Number(
            totalPaid.toFixed(2)
          ),

          remainingAmount: Number(
            remainingAmount.toFixed(2)
          ),

          totalPayments: payments.length,
        },

        payments,
      },
    });
  } catch (error) {
    console.error(
      "Get student payment history error:",
      error
    );

    return res.status(500).json({
      success: false,
      message:
        error.message ||
        "Unable to load student payment history.",
    });
  }
};

/*
|--------------------------------------------------------------------------
| GET /api/payments/:id
|--------------------------------------------------------------------------
*/

/*
|--------------------------------------------------------------------------
| GET /api/payments/:id
|--------------------------------------------------------------------------
*/

export const getPayment = async (req, res) => {
  try {
    const instituteId = req.institute?.instituteId;
    const payment =
      await Payment.findOne({ _id: req.params.id, instituteId })
        .populate({
          path: "student_id",
          select:
            "rollNo firstName surname fatherName motherName mobile email profileImage",
          match: { instituteId },
        })
        .populate({
          path: "admission_id",
          select:
            "student_id course_id batch_id course_type course_fee discount_type discount_value gst_amount final_amount paid_amount admission_fee admission_date status remark",
          populate: [
            {
              path: "course_id",
              select:
                "courseTitle courseType duration durationUnit",
              match: { instituteId },
            },
            {
              path: "batch_id",
              select:
                "batch_name max_seats available_seats status",
              match: { instituteId },
            },
          ],
          match: { instituteId },
        })
        .lean();

    if (!payment) {
      return res.status(404).json({
        success: false,
        message: "Payment not found.",
      });
    }

    /*
    |--------------------------------------------------------------------------
    | Student Ownership
    |--------------------------------------------------------------------------
    */

    if (req.user?.role === "student") {
      const ownStudentId =
        await getAuthenticatedStudentId(
          req
        );

      if (
        !ownStudentId ||
        String(
          payment.student_id?._id
        ) !==
          String(ownStudentId)
      ) {
        return res.status(403).json({
          success: false,
          message:
            "You are not authorized to access this payment.",
        });
      }
    }

    return res.status(200).json({
      success: true,
      data: payment,
    });
  } catch (error) {
    console.error(
      "Get payment error:",
      error
    );

    if (
      error instanceof
        mongoose.Error.CastError
    ) {
      return res.status(400).json({
        success: false,
        message: "Invalid payment ID.",
      });
    }

    return res.status(500).json({
      success: false,
      message:
        error.message ||
        "Unable to load payment.",
    });
  }
};

/*
|--------------------------------------------------------------------------
| POST /api/payments
|--------------------------------------------------------------------------
*/

export const createPayment =
  async (req, res) => {
    const instituteId = req.institute?.instituteId;
    if (!mongoose.isValidObjectId(instituteId)) {
      return res.status(403).json({
        success: false,
        message: "Institute context is missing or invalid.",
      });
    }

    const session =
      await mongoose.startSession();

    try {
      let createdPayment = null;
      let notificationPayload = null;

      await session.withTransaction(
        async () => {
          const {
            student_id,
            admission_id,
            amount,
            payment_date,
            payment_mode,
            notes,
            status = "Verified",
          } = req.body;

          const numericAmount =
            roundCurrency(amount);

          if (
            !Number.isFinite(
              Number(amount)
            ) ||
            numericAmount <= 0
          ) {
            throw createLedgerError(
              400,
              "Payment amount must be greater than zero."
            );
          }

          const {
            admission,
          } =
            await validateAdmissionAndStudent(
              student_id,
              admission_id,
              instituteId,
              session
            );

          const ledgerState =
            await inspectAdmissionLedgerState(
              admission,
              instituteId,
              session
            );

          if (ledgerState.hasUnledgeredLegacyBalance) {
            throw createLedgerError(
              409,
              `This legacy admission has a recorded paid amount of ₹${ledgerState.recordedPaidAmount.toFixed(
                2
              )} with no matching Payment records. Reconcile the legacy balance before recording new ledger payments.`
            );
          }

          const currentPaid =
            await syncAdmissionPaidAmount(
              admission_id,
              instituteId,
              session
            );

          if (
            status === "Verified"
          ) {
            const remaining =
              roundCurrency(
                Math.max(
                  Number(
                    admission.final_amount ||
                      0
                  ) -
                    Number(
                      currentPaid || 0
                    ),
                  0
                )
              );

            if (
              numericAmount >
              remaining
            ) {
              throw createLedgerError(
                400,
                `Payment amount cannot exceed remaining amount of ₹${remaining.toFixed(
                  2
                )}.`
              );
            }
          }

          let receiptNo =
            req.body.receipt_no?.trim();

          if (!receiptNo) {
            receiptNo =
              await generateUniqueReceiptNumber(
                instituteId,
                session
              );
          } else {
            receiptNo = receiptNo.toUpperCase();

            const duplicate =
              await Payment.findOne({
                receipt_no: receiptNo,
                instituteId,
              }).session(session);

            if (duplicate) {
              throw createLedgerError(
                409,
                "Receipt number already exists."
              );
            }
          }

          const [payment] =
            await Payment.create(
              [
                {
                  instituteId,
                  student_id,
                  admission_id,
                  amount: numericAmount,
                  payment_date:
                    payment_date ||
                    new Date(),
                  payment_mode,
                  receipt_no: receiptNo,
                  notes:
                    notes || "",
                  status,
                },
              ],
              {
                session,
              }
            );

          await syncAdmissionPaidAmount(
            admission_id,
            instituteId,
            session
          );

          createdPayment =
            payment;

          if (status === "Verified") {
            notificationPayload = {
              instituteId,
              title: "Payment Received",
              message: `A payment of ₹${numericAmount.toFixed(
                2
              )} has been received successfully.`,
              type: "payment_received",
              link: "/admin/payments",
              metadata: {
                paymentId: payment._id,
                admissionId: admission_id,
                studentId: student_id,
                amount: numericAmount,
                receiptNo,
              },
            };
          } else if (status === "Pending") {
            notificationPayload = {
              instituteId,
              title: "Payment Pending",
              message: `A payment of ₹${numericAmount.toFixed(
                2
              )} is pending verification.`,
              type: "payment_pending",
              link: "/admin/payments",
              metadata: {
                paymentId: payment._id,
                admissionId: admission_id,
                studentId: student_id,
                amount: numericAmount,
                receiptNo,
              },
            };
          }
        }
      );

      if (notificationPayload) {
        await notifyAdmins(notificationPayload);
      }

      const populatedPayment =
        await Payment.findOne({ _id: createdPayment._id, instituteId })
          .populate(
            "student_id",
            "rollNo firstName surname mobile email"
          )
          .populate(
            "admission_id",
            "course_type course_fee final_amount paid_amount admission_date status"
          );

      return res.status(201).json({
        success: true,
        message:
          "Payment created successfully.",
        data: populatedPayment,
      });
    } catch (error) {
      console.error(
        "Create payment error:",
        error
      );

      if (isTransactionUnsupportedError(error)) {
        return res.status(503).json({
          success: false,
          message:
            "Payment creation requires a MongoDB replica set or sharded cluster with transaction support.",
        });
      }

      if (
        error.code === 11000
      ) {
        return res.status(409).json({
          success: false,
          message:
            "Receipt number already exists.",
        });
      }

      return res
        .status(
          error.statusCode || 500
        )
        .json({
          success: false,
          message:
            error.message ||
            "Unable to create payment.",
        });
    } finally {
      await session.endSession();
    }
  };

/*
|--------------------------------------------------------------------------
| PUT /api/payments/:id
|--------------------------------------------------------------------------
*/

export const updatePayment =
  async (req, res) => {
    const instituteId = req.institute?.instituteId;
    if (!mongoose.isValidObjectId(instituteId)) {
      return res.status(403).json({
        success: false,
        message: "Institute context is missing or invalid.",
      });
    }

    const session =
      await mongoose.startSession();

    try {
      let updatedPayment = null;

      await session.withTransaction(
        async () => {
          const payment = await Payment.findOne({ _id: req.params.id, instituteId }).session(session);

          if (!payment) {
            throw createLedgerError(404, "Payment not found.");
          }

          const oldAdmissionId =
            payment.admission_id;

          const oldStudentId =
            payment.student_id;

          const newStudentId =
            req.body.student_id ||
            oldStudentId;

          const newAdmissionId =
            req.body.admission_id ||
            oldAdmissionId;

          const { admission } = await validateAdmissionAndStudent(
            newStudentId,
            newAdmissionId,
            instituteId,
            session
          );

          if (String(oldAdmissionId) !== String(newAdmissionId)) {
            const targetLedger = await inspectAdmissionLedgerState(
              admission,
              instituteId,
              session
            );
            if (targetLedger.hasUnledgeredLegacyBalance) {
              throw createLedgerError(
                409,
                "Target admission has an un-ledgered legacy paid amount. Reconcile it before reassigning payments."
              );
            }
          }

          const rawAmount =
            req.body.amount !== undefined
              ? Number(req.body.amount)
              : Number(payment.amount);
          const newAmount = roundCurrency(rawAmount);

          if (
            !Number.isFinite(rawAmount) ||
            newAmount <= 0
          ) {
            throw createLedgerError(
              400,
              "Payment amount must be greater than zero."
            );
          }

          const newStatus =
            req.body.status ||
            payment.status;

          if (
            newStatus ===
            "Verified"
          ) {
            const otherPayments =
              await Payment.aggregate([
                {
                  $match: {
                    admission_id:
                      new mongoose.Types.ObjectId(
                        newAdmissionId
                      ),
                    instituteId:
                      new mongoose.Types.ObjectId(
                        instituteId
                      ),
                    status: "Verified",
                    _id: {
                      $ne:
                        payment._id,
                    },
                  },
                },
                {
                  $group: {
                    _id: null,
                    totalPaid: {
                      $sum: "$amount",
                    },
                  },
                },
              ]).session(session);

            const paidByOthers = roundCurrency(
              otherPayments[0]?.totalPaid || 0
            );

            const remaining = roundCurrency(
              Math.max(
                Number(admission.final_amount || 0) - paidByOthers,
                0
              )
            );

            if (newAmount > remaining) {
              throw createLedgerError(
                400,
                `Payment amount cannot exceed remaining amount of ₹${remaining.toFixed(
                  2
                )}.`
              );
            }
          }

          if (
            req.body.receipt_no &&
            req.body.receipt_no.trim().toUpperCase() !==
              payment.receipt_no
          ) {
            const duplicate =
              await Payment.findOne({
                receipt_no:
                  req.body.receipt_no
                    .trim()
                    .toUpperCase(),
                instituteId,
                _id: {
                  $ne:
                    payment._id,
                },
              }).session(session);

            if (duplicate) {
              throw createLedgerError(
                409,
                "Receipt number already exists."
              );
            }
          }

          payment.student_id =
            newStudentId;

          payment.admission_id =
            newAdmissionId;

          payment.amount = newAmount;

          if (
            req.body.payment_date
          ) {
            payment.payment_date =
              req.body.payment_date;
          }

          if (
            req.body.payment_mode
          ) {
            payment.payment_mode =
              req.body.payment_mode;
          }

          if (
            req.body.receipt_no
          ) {
            payment.receipt_no =
              req.body.receipt_no
                .trim()
                .toUpperCase();
          }

          if (
            req.body.notes !==
            undefined
          ) {
            payment.notes =
              req.body.notes;
          }

          if (
            req.body.status
          ) {
            payment.status =
              req.body.status;
          }

          await payment.save({
            session,
          });

          await syncAdmissionPaidAmount(
            oldAdmissionId,
            instituteId,
            session
          );

          if (
            String(oldAdmissionId) !==
            String(newAdmissionId)
          ) {
            await syncAdmissionPaidAmount(
              newAdmissionId,
              instituteId,
              session
            );
          }

          updatedPayment =
            payment;
        }
      );

      const populatedPayment =
        await Payment.findOne({ _id: updatedPayment._id, instituteId })
          .populate(
            "student_id",
            "rollNo firstName surname mobile email"
          )
          .populate(
            "admission_id",
            "course_type course_fee final_amount paid_amount admission_date status"
          );

      return res.status(200).json({
        success: true,
        message:
          "Payment updated successfully.",
        data: populatedPayment,
      });
    } catch (error) {
      console.error(
        "Update payment error:",
        error
      );

      if (isTransactionUnsupportedError(error)) {
        return res.status(503).json({
          success: false,
          message:
            "Payment updates require a MongoDB replica set or sharded cluster with transaction support.",
        });
      }

      if (
        error.code === 11000
      ) {
        return res.status(409).json({
          success: false,
          message:
            "Receipt number already exists.",
        });
      }

      return res
        .status(
          error.statusCode || 500
        )
        .json({
          success: false,
          message:
            error.message ||
            "Unable to update payment.",
        });
    } finally {
      await session.endSession();
    }
  };

/*
|--------------------------------------------------------------------------
| DELETE /api/payments/:id
|--------------------------------------------------------------------------
*/

export const deletePayment =
  async (req, res) => {
    const instituteId = req.institute?.instituteId;
    if (!mongoose.isValidObjectId(instituteId)) {
      return res.status(403).json({
        success: false,
        message: "Institute context is missing or invalid.",
      });
    }

    const session =
      await mongoose.startSession();

    try {
      await session.withTransaction(
        async () => {
          const payment = await Payment.findOne({ _id: req.params.id, instituteId }).session(session);

          if (!payment) {
            throw createLedgerError(404, "Payment not found.");
          }

          const admissionId =
            payment.admission_id;

          await Payment.deleteOne(
            {
              _id: payment._id,
              instituteId,
            },
            {
              session,
            }
          );

          await syncAdmissionPaidAmount(
            admissionId,
            instituteId,
            session
          );
        }
      );

      return res.status(200).json({
        success: true,
        message:
          "Payment deleted successfully.",
      });
    } catch (error) {
      console.error(
        "Delete payment error:",
        error
      );

      if (isTransactionUnsupportedError(error)) {
        return res.status(503).json({
          success: false,
          message:
            "Payment deletion requires a MongoDB replica set or sharded cluster with transaction support.",
        });
      }

      return res
        .status(
          error.statusCode || 500
        )
        .json({
          success: false,
          message:
            error.message ||
            "Unable to delete payment.",
        });
    } finally {
      await session.endSession();
    }
  };
