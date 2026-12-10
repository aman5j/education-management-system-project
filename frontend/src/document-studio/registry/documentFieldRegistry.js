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

const SHARED_VERIFICATION_FIELDS = [
  createField(
    "verification.qr",
    "Verification QR Code",
    "image",
    "Verification",
    "Scannable QR that opens the public document verification page"
  ),
  createField(
    "verification.code",
    "Verification Code",
    "text",
    "Verification",
    "Unique document verification reference"
  ),
  createField(
    "verification.url",
    "Verification URL",
    "text",
    "Verification",
    "Public document verification web address"
  ),
];

// These are logical document fields reconciled against verified backend models.
// Certificate tokens stay backward-compatible; generic document types remain
// planned/partially integrated until their per-module data providers are built.
const DOCUMENT_FIELDS = {
  certificate: [
    createField("student.name", "Student Name", "text", "Student Details", "Full student name"),
    createField("student.rollNo", "Roll Number", "text", "Student Details", "Student roll number"),
    createField("student.photo", "Student Photo", "image", "Student Details", "Student photograph"),
    createField("student.signature", "Student Signature", "image", "Student Details", "Student signature image"),

    createField("course.name", "Course Name", "text", "Course Details", "Course title"),
    createField("course.duration", "Course Duration", "text", "Course Details", "Course duration"),

    createField("certificate.number", "Certificate Number", "text", "Certificate Details", "Unique certificate number"),
    createField("certificate.issueDate", "Issue Date", "date", "Certificate Details", "Certificate issue date"),
    createField("certificate.qr", "Verification QR Code", "image", "Certificate Details", "Scannable QR that opens the public verification page"),
    createField("certificate.verificationCode", "Verification Code", "text", "Certificate Details", "Certificate verification code"),
    createField("certificate.verificationUrl", "Verification URL", "text", "Certificate Details", "Public verification web address"),

    createField("result.totalMarks", "Total Marks", "text", "Result Details", "Maximum marks"),
    createField("result.obtainedMarks", "Obtained Marks", "text", "Result Details", "Student obtained marks"),
    createField("result.percentage", "Percentage", "text", "Result Details", "Result percentage"),
    createField("result.grade", "Grade", "text", "Result Details", "Result grade"),
    createField("result.status", "Pass / Fail Status", "text", "Result Details", "Published result status"),

    createField("institute.name", "Institute Name", "text", "Institute Details", "Institute display name"),
    createField("institute.legalName", "Legal Name", "text", "Institute Details", "Registered legal name"),
    createField("institute.address", "Institute Address", "text", "Institute Details", "Complete institute address"),
    createField("institute.city", "City", "text", "Institute Details", "Institute city"),
    createField("institute.state", "State", "text", "Institute Details", "Institute state"),
    createField("institute.postalCode", "Postal Code", "text", "Institute Details", "Institute postal code"),
    createField("institute.country", "Country", "text", "Institute Details", "Institute country"),

    createField("institute.logo", "Institute Logo", "image", "Institute Branding Images", "Institute logo image"),
    createField("institute.controllerSignature", "Controller Signature", "image", "Institute Branding Images", "Examination controller signature"),
    createField("institute.ownerSignature", "Owner Signature", "image", "Institute Branding Images", "Institute owner signature"),

    createField("institute.controllerName", "Controller Name", "text", "Authorized Person", "Authorized examination controller"),
    createField("institute.controllerDesignation", "Controller Designation", "text", "Authorized Person", "Controller's designation"),
    createField("institute.ownerName", "Owner Name", "text", "Authorized Person", "Institute owner name"),
  ],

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
    ...SHARED_VERIFICATION_FIELDS.map((field) => ({ ...field })),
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
    ...SHARED_VERIFICATION_FIELDS.map((field) => ({ ...field })),
  ],

  studentIdCard: [
    createField("student.name", "Student Name", "text", "Student"),
    createField("student.rollNo", "Roll Number", "text", "Student"),
    createField("student.photo", "Student Photo", "image", "Student"),
    createField("student.phone", "Phone Number", "text", "Student"),
    createField("course.name", "Course Name", "text", "Course"),
    createField("institute.name", "Institute Name", "text", "Institute"),
    createField("institute.logo", "Institute Logo", "image", "Institute"),
    ...SHARED_VERIFICATION_FIELDS.map((field) => ({ ...field })),
  ],

  hallTicket: [
    createField("student.name", "Student Name", "text", "Student"),
    createField("student.rollNo", "Roll Number", "text", "Student"),
    createField("student.photo", "Student Photo", "image", "Student"),
    createField("course.name", "Course Name", "text", "Course"),
    createField("exam.date", "Exam Date", "date", "Examination"),
    createField("exam.time", "Exam Time", "text", "Examination"),
    createField("institute.name", "Institute Name", "text", "Institute"),
    createField("institute.logo", "Institute Logo", "image", "Institute"),
    ...SHARED_VERIFICATION_FIELDS.map((field) => ({ ...field })),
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
