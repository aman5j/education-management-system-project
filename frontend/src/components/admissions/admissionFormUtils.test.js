import assert from "node:assert/strict";
import { test } from "node:test";

import {
  ADMISSION_PAYMENT_MODES,
  buildAdmissionSubmitPayload,
  calculateAdmissionFormTotals,
  validateAdmissionForm,
} from "./admissionFormUtils.js";

test("Add Admission validation requires payment_mode and payment_date when paid_amount > 0", () => {
  const baseForm = {
    student_id: "stu-1",
    course_id: "crs-1",
    batch_id: "bat-1",
    course_fee: 10000,
    discount_type: "Amount",
    discount_value: 0,
    is_gst_taken: false,
    gst_rate: 0,
    admission_fee: 500,
    paid_amount: 2000,
    payment_mode: "",
    payment_date: "2026-12-14",
    admission_date: "2026-12-14",
  };
  const totals = calculateAdmissionFormTotals(baseForm);
  assert.equal(totals.finalAmount, 10500);
  assert.equal(totals.paidAmount, 2000);
  assert.equal(totals.remainingAmount, 8500);

  assert.equal(
    validateAdmissionForm(baseForm, totals, { isEditMode: false }),
    "Please select a payment mode."
  );

  assert.equal(
    validateAdmissionForm(
      { ...baseForm, payment_mode: "Crypto" },
      totals,
      { isEditMode: false }
    ),
    "Please select a payment mode."
  );

  assert.equal(
    validateAdmissionForm(
      { ...baseForm, payment_mode: "UPI", payment_date: "" },
      totals,
      { isEditMode: false }
    ),
    "Please select a payment date."
  );

  assert.equal(
    validateAdmissionForm(
      { ...baseForm, payment_mode: "UPI", payment_date: "2026-12-14" },
      totals,
      { isEditMode: false }
    ),
    null
  );
});

test("Add Admission payload omits payment_mode/payment_date when paid_amount is 0 and includes idempotency_key", () => {
  const form = {
    student_id: "stu-1",
    course_id: "crs-1",
    batch_id: "bat-1",
    course_type: "Offline",
    course_fee: 5000,
    discount_type: "Amount",
    discount_value: 500,
    is_gst_taken: false,
    gst_rate: 0,
    admission_fee: 0,
    paid_amount: 0,
    payment_mode: "",
    payment_date: "2026-12-14",
    admission_date: "2026-12-14",
    referral_source: "",
    status: "Active",
    remark: "",
  };
  const totals = calculateAdmissionFormTotals(form);
  assert.equal(validateAdmissionForm(form, totals, { isEditMode: false }), null);

  const payload = buildAdmissionSubmitPayload(form, totals, {
    isEditMode: false,
    idempotencyKey: "adm-test-key-1",
  });
  assert.equal(payload.paid_amount, 0);
  assert.equal(payload.idempotency_key, "adm-test-key-1");
  assert.equal("payment_mode" in payload, false);
  assert.equal("payment_date" in payload, false);
});

test("Edit Admission omits paid_amount, payment_mode, payment_date and rejects final_amount below paid_amount", () => {
  const form = {
    student_id: "stu-1",
    course_id: "crs-1",
    batch_id: "bat-1",
    course_type: "Offline",
    course_fee: 5000,
    discount_type: "Amount",
    discount_value: 0,
    is_gst_taken: false,
    gst_rate: 0,
    admission_fee: 0,
    paid_amount: 3000,
    payment_mode: "Cash",
    payment_date: "2026-12-14",
    admission_date: "2026-12-14",
    referral_source: "",
    status: "Active",
    remark: "Updated",
  };
  const totals = calculateAdmissionFormTotals(form);
  assert.equal(validateAdmissionForm(form, totals, { isEditMode: true }), null);

  const payload = buildAdmissionSubmitPayload(form, totals, {
    isEditMode: true,
    idempotencyKey: "should-not-be-sent",
  });
  assert.equal("paid_amount" in payload, false);
  assert.equal("payment_mode" in payload, false);
  assert.equal("payment_date" in payload, false);
  assert.equal("idempotency_key" in payload, false);

  const reducedForm = { ...form, course_fee: 2000 };
  const reducedTotals = calculateAdmissionFormTotals(reducedForm);
  assert.match(
    validateAdmissionForm(reducedForm, reducedTotals, { isEditMode: true }),
    /cannot be less than already paid amount/
  );
  assert.deepEqual(ADMISSION_PAYMENT_MODES, [
    "Cash",
    "UPI",
    "Card",
    "Bank Transfer",
  ]);
});
