import { body, param } from "express-validator";

const objectIdMessage = "Invalid ID.";
const paymentModes = ["Cash", "UPI", "Card", "Bank Transfer"];

export const createAdmissionValidation = [
  body("student_id")
    .notEmpty()
    .withMessage("Student is required.")
    .isMongoId()
    .withMessage(objectIdMessage),

  body("course_id")
    .notEmpty()
    .withMessage("Course is required.")
    .isMongoId()
    .withMessage(objectIdMessage),

  body("batch_id")
    .notEmpty()
    .withMessage("Batch is required.")
    .isMongoId()
    .withMessage(objectIdMessage),

  body("course_type")
    .optional({ nullable: true })
    .trim()
    .isLength({ max: 100 })
    .withMessage("Course type cannot exceed 100 characters."),

  body("course_fee")
    .isFloat({ min: 0 })
    .withMessage("Course fee must be a non-negative number."),

  body("discount_type")
    .optional()
    .isIn(["Amount", "Percentage"])
    .withMessage(
      "Discount type must be Amount or Percentage."
    ),

  body("discount_value")
    .optional()
    .isFloat({ min: 0 })
    .withMessage(
      "Discount value must be a non-negative number."
    ),

  body("is_gst_taken")
    .optional()
    .isBoolean()
    .withMessage("is_gst_taken must be true or false."),

  body("gst_amount")
    .optional()
    .isFloat({ min: 0 })
    .withMessage(
      "GST amount must be a non-negative number."
    ),

  body("admission_fee")
    .optional()
    .isFloat({ min: 0 })
    .withMessage(
      "Admission fee must be a non-negative number."
    ),

  body("paid_amount")
    .optional()
    .isFloat({ min: 0 })
    .withMessage(
      "Paid amount must be a non-negative number."
    ),

  body("payment_mode")
    .custom((value, { req }) => {
      const paidAmount = Number(req.body?.paid_amount || 0);
      const normalized =
        typeof value === "string" ? value.trim() : value;

      if (Number.isFinite(paidAmount) && paidAmount > 0) {
        if (!normalized) {
          throw new Error(
            "Payment mode is required when paid amount is greater than zero."
          );
        }
        if (!paymentModes.includes(normalized)) {
          throw new Error("Invalid payment mode.");
        }
        return true;
      }

      if (
        normalized !== undefined &&
        normalized !== null &&
        normalized !== "" &&
        !paymentModes.includes(normalized)
      ) {
        throw new Error("Invalid payment mode.");
      }

      return true;
    }),

  body("payment_date")
    .custom((value, { req }) => {
      const paidAmount = Number(req.body?.paid_amount || 0);
      const hasValue =
        value !== undefined &&
        value !== null &&
        String(value).trim() !== "";

      if (Number.isFinite(paidAmount) && paidAmount > 0 && !hasValue) {
        throw new Error(
          "Payment date is required when paid amount is greater than zero."
        );
      }

      if (hasValue) {
        const parsed = new Date(value);
        if (Number.isNaN(parsed.getTime())) {
          throw new Error("Invalid payment date.");
        }
      }

      return true;
    }),

  body("idempotency_key")
    .optional({ values: "falsy" })
    .isString()
    .withMessage("Idempotency key must be a string.")
    .trim()
    .isLength({ max: 128 })
    .withMessage("Idempotency key cannot exceed 128 characters."),

  body("admission_date")
    .notEmpty()
    .withMessage("Admission date is required.")
    .isISO8601()
    .withMessage("Invalid admission date."),

  body("referral_source")
    .optional({ nullable: true })
    .trim()
    .isLength({ max: 200 })
    .withMessage(
      "Referral source cannot exceed 200 characters."
    ),

  body("status")
    .optional()
    .isIn(["Active", "Completed", "Dropped"])
    .withMessage(
      "Status must be Active, Completed or Dropped."
    ),

  body("remark")
    .optional({ nullable: true })
    .trim()
    .isLength({ max: 1000 })
    .withMessage(
      "Remark cannot exceed 1000 characters."
    ),
];

export const updateAdmissionValidation = [
  param("id")
    .isMongoId()
    .withMessage("Invalid admission ID."),

  body("student_id")
    .optional()
    .isMongoId()
    .withMessage(objectIdMessage),

  body("course_id")
    .optional()
    .isMongoId()
    .withMessage(objectIdMessage),

  body("batch_id")
    .optional()
    .isMongoId()
    .withMessage(objectIdMessage),

  body("course_fee")
    .optional()
    .isFloat({ min: 0 })
    .withMessage("Course fee must be non-negative."),

  body("discount_type")
    .optional()
    .isIn(["Amount", "Percentage"])
    .withMessage(
      "Discount type must be Amount or Percentage."
    ),

  body("discount_value")
    .optional()
    .isFloat({ min: 0 })
    .withMessage(
      "Discount value must be non-negative."
    ),

  body("is_gst_taken")
    .optional()
    .isBoolean()
    .withMessage(
      "is_gst_taken must be true or false."
    ),

  body("gst_amount")
    .optional()
    .isFloat({ min: 0 })
    .withMessage(
      "GST amount must be non-negative."
    ),

  body("admission_fee")
    .optional()
    .isFloat({ min: 0 })
    .withMessage(
      "Admission fee must be non-negative."
    ),

  body("paid_amount")
    .optional()
    .isFloat({ min: 0 })
    .withMessage(
      "Paid amount must be non-negative."
    ),

  body("admission_date")
    .optional()
    .isISO8601()
    .withMessage("Invalid admission date."),

  body("status")
    .optional()
    .isIn(["Active", "Completed", "Dropped"])
    .withMessage(
      "Status must be Active, Completed or Dropped."
    ),

  body("remark")
    .optional({ nullable: true })
    .trim()
    .isLength({ max: 1000 })
    .withMessage(
      "Remark cannot exceed 1000 characters."
    ),
];