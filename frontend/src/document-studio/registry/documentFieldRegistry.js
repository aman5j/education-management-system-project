const createField = (
  path,
  label,
  kind = "text",
  category = "General",
  description = ""
) => ({
  path,
  token: `{{${path}}}`,
  label,
  kind,
  category,
  description,
});

// These are logical document fields.
// They do not directly represent database paths or API responses.
const DOCUMENT_FIELDS = {
  paymentReceipt: [
    createField("student.name", "Student Name", "text", "Student"),
    createField("student.rollNo", "Roll Number", "text", "Student"),
    createField("institute.name", "Institute Name", "text", "Institute"),
    createField("institute.logo", "Institute Logo", "image", "Institute"),
    createField("payment.amount", "Payment Amount", "currency", "Payment"),
    createField("payment.receiptNo", "Receipt Number", "text", "Payment"),
    createField("payment.date", "Payment Date", "date", "Payment"),
    createField("payment.mode", "Payment Mode", "text", "Payment"),
    createField("payment.status", "Payment Status", "text", "Payment"),
  ],

  admissionForm: [
    createField("student.name", "Student Name", "text", "Student"),
    createField("student.rollNo", "Roll Number", "text", "Student"),
    createField("student.photo", "Student Photo", "image", "Student"),
    createField("student.dateOfBirth", "Date of Birth", "date", "Student"),
    createField("student.phone", "Phone Number", "text", "Student"),
    createField("student.email", "Email Address", "text", "Student"),
    createField("institute.name", "Institute Name", "text", "Institute"),
    createField("institute.logo", "Institute Logo", "image", "Institute"),
  ],

  studentIdCard: [
    createField("student.name", "Student Name", "text", "Student"),
    createField("student.rollNo", "Roll Number", "text", "Student"),
    createField("student.photo", "Student Photo", "image", "Student"),
    createField("student.phone", "Phone Number", "text", "Student"),
    createField("student.bloodGroup", "Blood Group", "text", "Student"),
    createField("course.name", "Course Name", "text", "Course"),
    createField("institute.name", "Institute Name", "text", "Institute"),
    createField("institute.logo", "Institute Logo", "image", "Institute"),
  ],

  hallTicket: [
    createField("student.name", "Student Name", "text", "Student"),
    createField("student.rollNo", "Roll Number", "text", "Student"),
    createField("student.photo", "Student Photo", "image", "Student"),
    createField("course.name", "Course Name", "text", "Course"),
    createField("batch.name", "Batch Name", "text", "Course"),
    createField("exam.name", "Exam Name", "text", "Examination"),
    createField("exam.date", "Exam Date", "date", "Examination"),
    createField("exam.time", "Exam Time", "text", "Examination"),
    createField("exam.center", "Exam Center", "text", "Examination"),
    createField("institute.name", "Institute Name", "text", "Institute"),
    createField("institute.logo", "Institute Logo", "image", "Institute"),
  ],
};

export const getDocumentFields = (documentType) =>
  (DOCUMENT_FIELDS[documentType] || []).map((field) => ({ ...field }));

export const getDocumentFieldByToken = (documentType, token) =>
  getDocumentFields(documentType).find(
    (field) => field.token === token
  ) || null;

export const isDocumentFieldSupported = (documentType, token) =>
  Boolean(getDocumentFieldByToken(documentType, token));

export const getDocumentFieldCategories = (documentType) => {
  const fields = getDocumentFields(documentType);

  return [...new Set(fields.map((field) => field.category))];
};

export default DOCUMENT_FIELDS;
