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
    // Payment Details (from Payment model)
    createField("payment.receiptNo", "Receipt Number", "text", "Payment Details", "Unique receipt reference number"),
    createField("payment.amount", "Payment Amount", "currency", "Payment Details", "Amount paid in this specific receipt"),
    createField("payment.date", "Payment Date", "date", "Payment Details", "Date when payment was recorded"),
    createField("payment.mode", "Payment Mode", "text", "Payment Details", "Mode of payment (Cash, UPI, Card, Bank Transfer)"),
    createField("payment.status", "Payment Status", "text", "Payment Details", "Verification status of payment"),
    createField("payment.notes", "Payment Notes", "text", "Payment Details", "Optional payment remark or transaction notes"),
    createField("payment.createdAt", "Payment Created Date", "date", "Payment Details", "Timestamp when receipt entry was created"),

    // Student Details (from populated Student model)
    createField("student.name", "Student Full Name", "text", "Student Details", "Full student name (first name and surname)"),
    createField("student.firstName", "First Name", "text", "Student Details", "Student's first name"),
    createField("student.surname", "Surname", "text", "Student Details", "Student's surname / last name"),
    createField("student.rollNo", "Roll Number", "text", "Student Details", "Student institute roll number"),
    createField("student.fatherName", "Father Name", "text", "Student Details", "Father's full name"),
    createField("student.motherName", "Mother Name", "text", "Student Details", "Mother's full name"),
    createField("student.phone", "Mobile Number", "text", "Student Details", "Primary student mobile number"),
    createField("student.email", "Email Address", "text", "Student Details", "Student email address"),
    createField("student.photo", "Student Photo", "image", "Student Details", "Student passport/profile photograph"),

    // Admission Details (from populated StudentAdmission model)
    createField("admission.date", "Admission Date", "date", "Admission Details", "Date on which admission was recorded"),
    createField("admission.status", "Admission Status", "text", "Admission Details", "Current admission status"),
    createField("admission.courseType", "Course Type", "text", "Admission Details", "Course delivery mode on admission"),
    createField("admission.courseFee", "Course Fee", "currency", "Admission Details", "Base admission course fee"),
    createField("admission.discountType", "Discount Type", "text", "Admission Details", "Discount calculation mode (Amount / Percentage)"),
    createField("admission.discountValue", "Discount Value", "number", "Admission Details", "Configured discount value on admission"),
    createField("admission.gstAmount", "GST Amount", "currency", "Admission Details", "GST tax amount on admission"),
    createField("admission.admissionFee", "Admission Fee", "currency", "Admission Details", "Admission registration fee component"),
    createField("admission.finalAmount", "Final Fee Amount", "currency", "Admission Details", "Total final payable admission fee"),
    createField("admission.paidAmount", "Total Paid Amount", "currency", "Admission Details", "Cumulative verified amount paid across all receipts"),
    createField("admission.remainingAmount", "Remaining Fee", "currency", "Admission Details", "Outstanding admission fee balance"),

    // Course Details (from populated Course model)
    createField("course.name", "Course Name", "text", "Course Details", "Enrolled course title"),
    createField("course.type", "Course Type", "text", "Course Details", "Published course delivery mode"),
    createField("course.duration", "Course Duration", "text", "Course Details", "Configured course duration and unit"),

    // Batch Details (from populated Batch model)
    createField("batch.name", "Batch Name", "text", "Batch Details", "Assigned batch title"),
    createField("batch.status", "Batch Status", "text", "Batch Details", "Current batch status"),

    // Institute Details (from InstituteSettings model)
    createField("institute.name", "Institute Name", "text", "Institute Details", "Primary institute display name"),
    createField("institute.legalName", "Legal Name", "text", "Institute Details", "Registered legal entity name"),
    createField("institute.registrationNumber", "Registration Number", "text", "Institute Details", "Institute registration number"),
    createField("institute.address", "Institute Address", "text", "Institute Details", "Institute street address"),
    createField("institute.city", "City", "text", "Institute Details", "Institute city"),
    createField("institute.state", "State", "text", "Institute Details", "Institute state"),
    createField("institute.postalCode", "Postal Code", "text", "Institute Details", "Institute postal code"),
    createField("institute.country", "Country", "text", "Institute Details", "Institute country"),
    createField("institute.phone", "Institute Phone", "text", "Institute Details", "Primary institute contact phone"),
    createField("institute.alternatePhone", "Alternate Phone", "text", "Institute Details", "Secondary institute contact phone"),
    createField("institute.email", "Email", "text", "Institute Details", "Official institute contact email"),
    createField("institute.website", "Website", "text", "Institute Details", "Official institute website URL"),
    createField("institute.ownerName", "Owner Name", "text", "Institute Details", "Owner / authorized signatory name"),
    createField("institute.logo", "Institute Logo", "image", "Institute Details", "Official institute logo image"),
    createField("institute.stamp", "Institute Stamp", "image", "Institute Details", "Official institute stamp / seal image"),
    createField("institute.ownerSignature", "Owner Signature", "image", "Institute Details", "Owner / authorized signature image"),

    ...SHARED_VERIFICATION_FIELDS.map((field) => ({ ...field })),
  ],

  admissionForm: [
    // Student (from Student model)
    createField("student.name", "Student Full Name", "text", "Student", "Full student name (first name and surname)"),
    createField("student.firstName", "First Name", "text", "Student", "Student's first name"),
    createField("student.surname", "Surname", "text", "Student", "Student's surname / last name"),
    createField("student.rollNo", "Roll Number", "text", "Student", "Student institute roll number"),
    createField("student.fatherName", "Father Name", "text", "Student", "Father's full name"),
    createField("student.motherName", "Mother Name", "text", "Student", "Mother's full name"),
    createField("student.relationship", "Guardian Relationship", "text", "Student", "Primary guardian relationship"),
    createField("student.dateOfBirth", "Date of Birth", "date", "Student", "Student date of birth"),
    createField("student.gender", "Gender", "text", "Student", "Student gender"),
    createField("student.phone", "Mobile Number", "text", "Student", "Primary student mobile number"),
    createField("student.alternatePhone", "Alternate Mobile", "text", "Student", "Alternate contact mobile number"),
    createField("student.email", "Email Address", "text", "Student", "Student email address"),
    createField("student.address", "Address", "text", "Student", "Student residential address"),
    createField("student.pincode", "Pincode", "text", "Student", "Postal PIN code"),
    createField("student.photo", "Student Photo", "image", "Student", "Student passport/profile photograph"),
    createField("student.signature", "Student Signature", "image", "Student", "Student uploaded signature image"),

    // Admission (from StudentAdmission model)
    createField("admission.date", "Admission Date", "date", "Admission", "Date on which admission was recorded"),
    createField("admission.status", "Admission Status", "text", "Admission", "Current status (Active, Completed, Dropped)"),
    createField("admission.courseType", "Enrollment Course Type", "text", "Admission", "Course mode recorded on admission"),
    createField("admission.referralSource", "Referral Source", "text", "Admission", "Referral source entered during admission"),
    createField("admission.remark", "Admission Remark", "text", "Admission", "Administrative remark on admission"),

    // Course (from populated Course model)
    createField("course.name", "Course Name", "text", "Course", "Enrolled course title"),
    createField("course.type", "Course Type", "text", "Course", "Course delivery mode (Online / Offline)"),
    createField("course.category", "Course Category", "text", "Course", "Course category label"),
    createField("course.duration", "Course Duration", "text", "Course", "Configured course duration and unit"),
    createField("course.mrp", "Course MRP", "currency", "Course", "Published course MRP"),
    createField("course.price", "Course Price", "currency", "Course", "Offered course price"),

    // Batch (from populated Batch model)
    createField("batch.name", "Batch Name", "text", "Batch", "Assigned batch title"),
    createField("batch.status", "Batch Status", "text", "Batch", "Batch lifecycle status"),
    createField("batch.maxSeats", "Batch Max Seats", "number", "Batch", "Maximum seat capacity in batch"),
    createField("batch.availableSeats", "Batch Available Seats", "number", "Batch", "Remaining seats in batch"),

    // Fee (from StudentAdmission model + authoritative remaining_amount virtual)
    createField("fee.courseFee", "Course Fee", "currency", "Fee", "Base course fee recorded on admission"),
    createField("fee.discountType", "Discount Type", "text", "Fee", "Discount calculation type (Amount / Percentage)"),
    createField("fee.discountValue", "Discount Value", "number", "Fee", "Raw discount value applied on admission"),
    createField("fee.gstApplicable", "GST Applied", "boolean", "Fee", "Whether GST was applied (Yes / No)"),
    createField("fee.gstAmount", "GST Amount", "currency", "Fee", "Calculated GST tax amount"),
    createField("fee.admissionFee", "Admission Fee", "currency", "Fee", "Admission fee component"),
    createField("fee.finalAmount", "Final Fee Amount", "currency", "Fee", "Total net payable amount"),
    createField("fee.paidAmount", "Paid Amount", "currency", "Fee", "Total verified amount paid so far"),
    createField("fee.remainingAmount", "Balance / Remaining Fee", "currency", "Fee", "Remaining fee balance"),

    // Institute (from InstituteSettings model)
    createField("institute.name", "Institute Name", "text", "Institute", "Primary institute display name"),
    createField("institute.legalName", "Institute Legal Name", "text", "Institute", "Registered legal entity name"),
    createField("institute.registrationNumber", "Registration Number", "text", "Institute", "Institute registration number"),
    createField("institute.designation", "Institute Designation", "text", "Institute", "Institute subtitle or designation"),
    createField("institute.email", "Institute Email", "text", "Institute", "Official institute contact email"),
    createField("institute.phone", "Institute Phone", "text", "Institute", "Primary institute contact phone"),
    createField("institute.alternatePhone", "Institute Alternate Phone", "text", "Institute", "Secondary institute phone number"),
    createField("institute.website", "Institute Website", "text", "Institute", "Official institute website URL"),
    createField("institute.address", "Institute Address", "text", "Institute", "Institute street address"),
    createField("institute.city", "Institute City", "text", "Institute", "Institute city"),
    createField("institute.state", "Institute State", "text", "Institute", "Institute state"),
    createField("institute.postalCode", "Institute Postal Code", "text", "Institute", "Institute postal code"),
    createField("institute.country", "Institute Country", "text", "Institute", "Institute country"),
    createField("institute.ownerName", "Owner / Principal Name", "text", "Institute", "Authorized head / owner name"),
    createField("institute.logo", "Institute Logo", "image", "Institute", "Official institute logo image"),
    createField("institute.stamp", "Institute Stamp", "image", "Institute", "Official institute rubber stamp / seal"),
    createField("institute.ownerSignature", "Owner Signature", "image", "Institute", "Owner / authorized signature image"),

    ...SHARED_VERIFICATION_FIELDS.map((field) => ({ ...field })),
  ],

  studentIdCard: [
    // Student (from populated Student model — identity/contact appropriate for ID card)
    createField("student.name", "Student Full Name", "text", "Student", "Full student name (first name and surname)"),
    createField("student.rollNo", "Roll Number", "text", "Student", "Student institute roll number"),
    createField("student.fatherName", "Father Name", "text", "Student", "Father's full name"),
    createField("student.phone", "Contact Number", "text", "Student", "Student contact mobile number"),
    createField("student.status", "Student Status", "text", "Student", "Current student status (active / inactive)"),
    createField("student.photo", "Student Photo", "image", "Student", "Student passport/ID photograph"),

    // Admission (from StudentAdmission model)
    createField("admission.date", "Admission Date", "date", "Admission", "Date on which admission was recorded"),
    createField("admission.status", "Admission Status", "text", "Admission", "Current admission status (Active, Completed, Dropped)"),

    // Course & Batch
    createField("course.name", "Course Name", "text", "Course", "Enrolled course title"),
    createField("batch.name", "Batch Name", "text", "Batch", "Assigned batch title"),

    // Institute (from InstituteSettings model)
    createField("institute.name", "Institute Name", "text", "Institute", "Primary institute display name"),
    createField("institute.address", "Institute Address", "text", "Institute", "Institute street address"),
    createField("institute.city", "City", "text", "Institute", "Institute city"),
    createField("institute.state", "State", "text", "Institute", "Institute state"),
    createField("institute.postalCode", "Postal Code", "text", "Institute", "Institute postal code"),
    createField("institute.phone", "Institute Phone", "text", "Institute", "Official institute contact phone"),
    createField("institute.website", "Institute Website", "text", "Institute", "Official institute website URL"),
    createField("institute.ownerName", "Authorized Signatory Name", "text", "Institute", "Owner / authorized signatory name"),
    createField("institute.logo", "Institute Logo", "image", "Institute", "Official institute logo image"),
    createField("institute.stamp", "Institute Stamp", "image", "Institute", "Official institute rubber stamp / seal"),
    createField("institute.ownerSignature", "Authorized Signature", "image", "Institute", "Owner / authorized signature image"),

    ...SHARED_VERIFICATION_FIELDS.map((field) => ({ ...field })),
  ],

  hallTicket: [
    // Hall Ticket (from HallTicket model)
    createField(
      "hallTicket.number",
      "Hall Ticket Number",
      "text",
      "Hall Ticket",
      "Unique generated hall ticket number"
    ),
    createField(
      "hallTicket.status",
      "Hall Ticket Status",
      "text",
      "Hall Ticket",
      "Current hall ticket status (Active, Completed, Cancelled)"
    ),
    createField(
      "hallTicket.issuedDate",
      "Issued Date",
      "date",
      "Hall Ticket",
      "Date on which hall ticket record was created"
    ),

    // Student (from populated Student model)
    createField(
      "student.name",
      "Student Name",
      "text",
      "Student",
      "Full student name (first name and surname)"
    ),
    createField(
      "student.rollNo",
      "Roll Number",
      "text",
      "Student",
      "Student institute roll number"
    ),
    createField(
      "student.fatherName",
      "Father Name",
      "text",
      "Student",
      "Father's full name"
    ),
    createField(
      "student.photo",
      "Student Photo",
      "image",
      "Student",
      "Student passport/profile photograph"
    ),
    createField(
      "student.signature",
      "Student Signature",
      "image",
      "Student",
      "Student uploaded signature image"
    ),

    // Course (from populated Course model)
    createField(
      "course.name",
      "Course Name",
      "text",
      "Course",
      "Enrolled course title"
    ),

    // Examination (from HallTicket & populated Exam models)
    createField(
      "exam.date",
      "Exam Date",
      "date",
      "Examination",
      "Scheduled examination date"
    ),
    createField(
      "exam.reportingTime",
      "Reporting Time",
      "text",
      "Examination",
      "Scheduled reporting time before exam start"
    ),
    createField(
      "exam.startTime",
      "Start Time",
      "text",
      "Examination",
      "Examination start time"
    ),
    createField(
      "exam.endTime",
      "End Time",
      "text",
      "Examination",
      "Examination end time"
    ),
    createField(
      "exam.totalQuestions",
      "Total Questions",
      "number",
      "Examination",
      "Configured question count in the examination"
    ),
    createField(
      "exam.totalMarks",
      "Total Marks",
      "number",
      "Examination",
      "Maximum examination marks"
    ),
    createField(
      "exam.marksPerQuestion",
      "Marks Per Question",
      "number",
      "Examination",
      "Marks allotted per question"
    ),

    // Institute (from InstituteSettings model)
    createField(
      "institute.name",
      "Institute Name",
      "text",
      "Institute",
      "Primary institute display name"
    ),
    createField(
      "institute.logo",
      "Institute Logo",
      "image",
      "Institute",
      "Official institute logo image"
    ),
    createField(
      "institute.address",
      "Institute Address",
      "text",
      "Institute",
      "Institute street address"
    ),
    createField(
      "institute.phone",
      "Institute Phone",
      "text",
      "Institute",
      "Primary institute contact phone"
    ),
    createField(
      "institute.email",
      "Institute Email",
      "text",
      "Institute",
      "Official institute contact email"
    ),
    createField(
      "institute.website",
      "Institute Website",
      "text",
      "Institute",
      "Official institute website URL"
    ),
    createField(
      "institute.stamp",
      "Institute Stamp",
      "image",
      "Institute",
      "Official institute rubber stamp / seal"
    ),
    createField(
      "institute.ownerName",
      "Owner Name",
      "text",
      "Institute",
      "Authorized owner / signatory name"
    ),
    createField(
      "institute.ownerSignature",
      "Owner Signature",
      "image",
      "Institute",
      "Owner / authorized signature image"
    ),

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
