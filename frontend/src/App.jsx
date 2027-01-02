
import {
  Navigate,
  Route,
  Routes,
  useLocation,
} from "react-router-dom";

import { Suspense, lazy, useEffect, useRef } from "react";
import { useAuth } from "./context/AuthContext";
import {
  extractGoogleDriveCallback,
  getSafeGoogleDriveErrorMessage,
} from "./utils/googleDriveOAuthCallback";
import notification from "./utils/notification";

import Login from "./pages/auth/Login";
import ForgotPassword from "./pages/auth/ForgotPassword";
import ResetPassword from "./pages/auth/ResetPassword";
import PlatformLogin from "./pages/platform/PlatformLogin";

// Eager shared layouts, guards, and infrastructure
import AdminLayout from "./layout/AdminLayout";
import StudentLayout from "./layout/StudentLayout";
import PlatformLayout from "./layout/PlatformLayout";
import PlatformProtectedRoute from "./components/platform/PlatformProtectedRoute";
import PermissionRoute from "./components/auth/PermissionRoute";
import RoleRoute from "./components/auth/RoleRoute";
import TenantHostGuard from "./components/routing/TenantHostGuard";
import { ROLES } from "./constants/roles";
import { LECTURES_ROUTE_PERMISSIONS } from "./utils/permissions";

// Lazy-loaded Admin Dashboard & Platform routes
const Dashboard = lazy(() => import("./pages/admin/Dashboard"));
const PlatformDomains = lazy(() => import("./pages/platform/PlatformDomains"));
const PlatformDashboard = lazy(() => import("./pages/platform/PlatformDashboard"));
const PlatformInstitutes = lazy(() => import("./pages/platform/PlatformInstitutes"));

// Lazy-loaded Student routes
const StudentDashboard = lazy(() => import("./pages/student/StudentDashboard"));
const StudentCourses = lazy(() => import("./pages/student/StudentCourses"));
const StudentCourseDetails = lazy(() => import("./pages/student/StudentCourseDetails"));
const StudentAttendance = lazy(() => import("./pages/student/StudentAttendance"));
const StudentFees = lazy(() => import("./pages/student/StudentFees"));
const StudentExams = lazy(() => import("./pages/student/StudentExams"));
const StudentCertificates = lazy(() => import("./pages/student/StudentCertificates"));
const StudentAdmissionDetails = lazy(() => import("./pages/student/StudentAdmissionDetails"));
const StudentDocuments = lazy(() => import("./pages/student/StudentDocuments"));
const StudentProfile = lazy(() => import("./pages/student/StudentProfile"));
const StudentApplyLeave = lazy(() => import("./pages/student/StudentApplyLeave"));
const StudentHelpdesk = lazy(() => import("./pages/student/StudentHelpdesk"));
const StudentLiveClasses = lazy(() => import("./pages/student/StudentLiveClasses"));
const StudentNotes = lazy(() => import("./pages/student/StudentNotes"));
const StudentPracticeZone = lazy(() => import("./pages/student/StudentPracticeZone"));
const StudentPracticeResults = lazy(() => import("./pages/student/StudentPracticeResults"));
const StudentAssignments = lazy(() => import("./pages/student/StudentAssignments"));
const StudentAssignmentDetails = lazy(() => import("./pages/student/StudentAssignmentDetails"));
const StudentLectures = lazy(() => import("./pages/student/StudentLectures"));
const StudentLecturePlayer = lazy(() => import("./pages/student/StudentLecturePlayer"));

// Lazy-loaded Public routes
const PublicDocumentVerificationPage = lazy(() => import("./pages/public/PublicDocumentVerificationPage"));
const VerifyCertificate = lazy(() => import("./pages/public/VerifyCertificate"));
const VerifyDocument = lazy(() => import("./pages/public/VerifyDocument"));
const VerifyHallTicket = lazy(() => import("./pages/public/VerifyHallTicket"));
const VerifyReceipt = lazy(() => import("./pages/public/VerifyReceipt"));
const StudyResourcesPage = lazy(() => import("./pages/public/StudyResourcesPage"));
const CertificateSectionPage = lazy(() => import("./pages/public/CertificateSectionPage"));
const WebsitePage = lazy(() => import("./pages/public/WebsitePage"));
const CourseDetailsPage = lazy(() => import("./pages/public/CourseDetailsPage"));
const PublicCoursesPage = lazy(() => import("./pages/public/PublicCoursesPage"));
const WebsitePolicyPage = lazy(() => import("./pages/public/WebsitePolicyPage"));
const WebsitePaymentDetailsPage = lazy(
  () =>
    import("./pages/public/WebsitePaymentDetailsPage")
);


// Lazy-loaded Staff routes
const StaffDashboard = lazy(() => import("./pages/staff/StaffDashboard"));
const StaffLiveClasses = lazy(() => import("./pages/staff/StaffLiveClasses"));
const StaffProfile = lazy(() => import("./pages/staff/StaffProfile"));

// Lazy-loaded Admin routes
const LeaveRequests = lazy(() => import("./pages/admin/leave/LeaveRequests"));
const AdminSupport = lazy(() => import("./pages/admin/support/AdminSupport"));
const NotesManagement = lazy(() => import("./pages/admin/notes/NotesManagement"));
const LiveClasses = lazy(() => import("./pages/admin/liveClasses/LiveClasses"));
const PracticeZone = lazy(() => import("./pages/admin/practice/PracticeZone"));
const PracticeAttempts = lazy(() => import("./pages/admin/practice/PracticeAttempts"));
const AssignmentManagement = lazy(() => import("./pages/admin/assignments/AssignmentManagement"));
const AssignmentSubmissions = lazy(() => import("./pages/admin/assignments/AssignmentSubmissions"));
const AssignmentEvaluation = lazy(() => import("./pages/admin/assignments/AssignmentEvaluation"));

const Students = lazy(() => import("./pages/admin/students/Students"));
const AddStudent = lazy(() => import("./pages/admin/students/AddStudent"));
const EditStudent = lazy(() => import("./pages/admin/students/EditStudent"));
const StudentDetails = lazy(() => import("./pages/admin/students/StudentDetails"));
const HallTicketManagement = lazy(() => import("./pages/admin/students/HallTicketManagement"));

const AlertNoticeManagement = lazy(() => import("./pages/admin/alertNotices/AlertNoticeManagement"));
const WebsiteEditor = lazy(() => import("./pages/admin/website-editor/WebsiteEditor"));
const WebsitePreviewPage = lazy(() => import("./pages/admin/website-editor/components/WebsitePreviewPage"));
const CourseEnquiries = lazy(() => import("./pages/admin/enquiries/CourseEnquiries"));
const PaymentDetailsManagement = lazy(
  () =>
    import(
      "./pages/admin/website-editor/payment-details/PaymentDetailsManagement"
    )
);


const Admissions = lazy(() => import("./pages/admin/admissions/Admissions"));
const AddAdmission = lazy(() => import("./pages/admin/admissions/AddAdmission"));
const EditAdmission = lazy(() => import("./pages/admin/admissions/EditAdmission"));
const ViewAdmission = lazy(() => import("./pages/admin/admissions/ViewAdmission"));

const Courses = lazy(() => import("./pages/admin/courses/Courses"));
const AddCourse = lazy(() => import("./pages/admin/courses/AddCourse"));
const EditCourse = lazy(() => import("./pages/admin/courses/EditCourse"));
const ViewCourse = lazy(() => import("./pages/admin/courses/ViewCourse"));

const Categories = lazy(() => import("./pages/admin/categories/Categories"));
const AddCategory = lazy(() => import("./pages/admin/categories/AddCategory"));
const EditCategory = lazy(() => import("./pages/admin/categories/EditCategory"));
const ViewCategory = lazy(() => import("./pages/admin/categories/ViewCategory"));

const Batches = lazy(() => import("./pages/admin/batches/Batches"));
const AddBatch = lazy(() => import("./pages/admin/batches/AddBatch"));
const EditBatch = lazy(() => import("./pages/admin/batches/EditBatch"));
const ViewBatch = lazy(() => import("./pages/admin/batches/ViewBatch"));

const Payments = lazy(() => import("./pages/admin/payments/Payments"));
const AddPayment = lazy(() => import("./pages/admin/payments/AddPayment"));
const EditPayment = lazy(() => import("./pages/admin/payments/EditPayment"));
const ViewPayment = lazy(() => import("./pages/admin/payments/ViewPayment"));
const StudentPaymentHistory = lazy(() => import("./pages/admin/payments/StudentPaymentHistory"));

const Reports = lazy(() => import("./pages/admin/reports/Reports"));
const PaymentReports = lazy(() => import("./pages/admin/reports/PaymentReports"));
const StudentReports = lazy(() => import("./pages/admin/reports/StudentReports"));
const AdmissionReports = lazy(() => import("./pages/admin/reports/AdmissionReports"));
const CourseReports = lazy(() => import("./pages/admin/reports/CourseReports"));
const BatchReports = lazy(() => import("./pages/admin/reports/BatchReports"));
const FeeReports = lazy(() => import("./pages/admin/reports/FeeReports"));
const PendingFeeReports = lazy(() => import("./pages/admin/reports/PendingFeeReports"));
const ExpenseReports = lazy(() => import("./pages/admin/reports/ExpenseReports"));
const AttendanceReports = lazy(() => import("./pages/admin/reports/AttendanceReports"));

const Notifications = lazy(() => import("./pages/admin/notifications/Notifications"));

const SubjectManagement = lazy(() => import("./pages/admin/subjects/SubjectManagement"));
const AddSubject = lazy(() => import("./pages/admin/subjects/AddSubject"));
const EditSubject = lazy(() => import("./pages/admin/subjects/EditSubject"));
const ViewSubject = lazy(() => import("./pages/admin/subjects/ViewSubject"));
const SubjectQuestionBank = lazy(() => import("./pages/admin/subjects/SubjectQuestionBank"));

const Attendance = lazy(() => import("./pages/admin/attendance/Attendance"));

const ExamSchedule = lazy(() => import("./pages/admin/exams/ExamSchedule"));
const ExamAnswerSheet = lazy(() => import("./pages/admin/exams/ExamAnswerSheet"));
const ExamAccessRequests = lazy(() => import("./pages/admin/exams/ExamAccessRequests"));
const UpdateMarks = lazy(() => import("./pages/admin/exams/UpdateMarks"));

const Certificates = lazy(() => import("./pages/admin/certificates/Certificates"));
const CertificateDesigns = lazy(() => import("./pages/admin/certificate-designs/CertificateDesigns"));
const CertificateDesignEditor = lazy(() => import("./pages/admin/certificate-designs/CertificateDesignEditor"));
const DocumentStudio = lazy(() => import("./pages/admin/document-studio/DocumentStudio"));
const DocumentDesignEditor = lazy(() => import("./pages/admin/document-studio/DocumentDesignEditor"));

const Expenses = lazy(() => import("./pages/admin/expenses/Expenses"));
const AddExpense = lazy(() => import("./pages/admin/expenses/AddExpense"));
const EditExpense = lazy(() => import("./pages/admin/expenses/EditExpense"));

const Profile = lazy(() => import("./pages/admin/Profile"));
const GoogleDriveIntegration = lazy(() => import("./pages/admin/integrations/GoogleDriveIntegration"));
const RoleManagement = lazy(() => import("./pages/admin/RoleManagement"));
const StaffManagement = lazy(() => import("./pages/admin/StaffManagement"));

const Lectures = lazy(() => import("./pages/admin/lectures/Lectures"));
const AddLecture = lazy(() => import("./pages/admin/lectures/AddLecture"));
const EditLecture = lazy(() => import("./pages/admin/lectures/EditLecture"));
const ViewLecture = lazy(() => import("./pages/admin/lectures/ViewLecture"));
const LectureReports = lazy(() => import("./pages/admin/lectures/LectureReports"));



const RouteLoadingFallback = () => (
  <div
    role="status"
    aria-live="polite"
    style={{
      minHeight: "60vh",
      display: "grid",
      placeItems: "center",
      padding: "24px",
      color: "#64748b",
      fontSize: "14px",
      fontWeight: 500,
    }}
  >
    Loading...
  </div>
);

const Unauthorized = () => (
  <main
    style={{
      minHeight: "100vh",
      display: "grid",
      placeItems: "center",
      padding: "24px",
      background: "#f4f7fb",
      fontFamily: "Inter, Arial, sans-serif",
    }}
  >
    <div
      style={{
        maxWidth: "480px",
        width: "100%",
        textAlign: "center",
        background: "#ffffff",
        padding: "40px 24px",
        borderRadius: "16px",
        boxShadow: "0 10px 35px rgba(15, 23, 42, 0.08)",
      }}
    >
      <h1>403</h1>
      <h2>Access Denied</h2>
      <p>You do not have permission to access this page.</p>
    </div>
  </main>
);

const GoogleDriveUnauthenticatedRedirect = ({ callback }) => {
  const notifiedRef = useRef(false);

  useEffect(() => {
    if (notifiedRef.current) return;
    notifiedRef.current = true;

    if (callback.status === "connected") {
      notification.info(
        "Google Drive authorization finished. Please sign in as an institute administrator to view the updated status."
      );
    } else {
      notification.error(
        getSafeGoogleDriveErrorMessage(callback.errorCode)
      );
    }
  }, [callback]);

  return (
    <Navigate
      to="/login"
      replace
      state={{ from: "/admin/integrations/google-drive" }}
    />
  );
};

const AppRedirect = () => {
  const { user, isAuthenticated, loading } = useAuth();
  const location = useLocation();
  const googleDriveCallback = extractGoogleDriveCallback(location.search);

  if (loading) {
    return null;
  }

  if (!isAuthenticated) {
    if (googleDriveCallback.hasCallback) {
      return (
        <GoogleDriveUnauthenticatedRedirect
          callback={googleDriveCallback}
        />
      );
    }

    return <Navigate to="/login" replace />;
  }

    switch (user?.role) {
    case ROLES.ADMIN:
      if (googleDriveCallback.hasCallback) {
        return (
          <Navigate
            to={`/admin/integrations/google-drive${location.search}`}
            replace
          />
        );
      }

      return <Navigate to="/admin/dashboard" replace />;

    case ROLES.STAFF:
      return <Navigate to="/staff/dashboard" replace />;

    case ROLES.STUDENT:
      return <Navigate to="/student/dashboard" replace />;

    default:
      return <Navigate to="/unauthorized" replace />;
  }

};

const App = () => {
  return (
    <TenantHostGuard>
      <Suspense fallback={<RouteLoadingFallback />}>
      <Routes>
      {/* Application entry */}
      <Route path="/" element={<AppRedirect />} />

      {/* Authentication */}
      <Route path="/login" element={<Login />} />
      <Route path="/forgot-password" element={<ForgotPassword />} />
      <Route path="/reset-password" element={<ResetPassword />} />

      {/* Public receipt verification */}
      <Route
        path="/verify-receipt/:receiptNo"
        element={<VerifyReceipt />}
      />
      <Route
        path="/verify-receipt"
        element={<VerifyReceipt />}
      />
      
      <Route
        path="/verify-hall-ticket/:id"
        element={<VerifyHallTicket />}
      />

      <Route
        path="/verify-certificate/:verificationCode"
        element={<VerifyCertificate />}
      />

      {/* Public manual document verification */}
      <Route
        path="/verify-document"
        element={<PublicDocumentVerificationPage />}
      />

      {/* Existing QR-token verification — preserve */}
      <Route
        path="/verify-document/:token"
        element={<VerifyDocument />}
      />

      <Route
          path="/website-preview"
          element={
            <RoleRoute allowedRoles={[ROLES.ADMIN]}>
              <WebsitePreviewPage />
            </RoleRoute>
          }
      />

      <Route
        path="/resources"
        element={<StudyResourcesPage />}
      />

      <Route
        path="/certificate-section"
        element={<CertificateSectionPage />}
      />

      {/* Public institute website */}
      <Route
        path="/website"
        element={<WebsitePage />}
      />

      <Route
        path="/website/payment-details"
        element={<WebsitePaymentDetailsPage />}
      />

      {/* Public Institute Policies */}
      <Route
        path="/website/privacy-policy"
        element={
          <WebsitePolicyPage policyType="privacy-policy" />
        }
      />

      <Route
        path="/website/terms-and-conditions"
        element={
          <WebsitePolicyPage policyType="terms-and-conditions" />
        }
      />

      <Route
        path="/website/refund-policy"
        element={
          <WebsitePolicyPage policyType="refund-policy" />
        }
      />


      {/* Public All Courses */}
      <Route
        path="/website/courses"
        element={<PublicCoursesPage />}
      />

      {/* Public Course Details */}
      <Route
        path="/website/course/:courseId"
        element={<CourseDetailsPage />}
      />



      {/* Keep old Contact Us links working */}
      <Route
        path="/contact"
        element={
          <Navigate
            to="/website#contact"
            replace
          />
        }
      />

      {/* ==========================================
            EMS PLATFORM - SUPER ADMIN ROUTES
        ========================================== */}

        <Route
          path="/platform/login"
          element={<PlatformLogin />}
        />

        <Route
          path="/platform"
          element={
            <PlatformProtectedRoute>
              <PlatformLayout />
            </PlatformProtectedRoute>
          }
        >
          <Route
            index
            element={<Navigate to="dashboard" replace />}
          />

          <Route
            path="dashboard"
            element={<PlatformDashboard />}
          />

          <Route
            path="institutes"
            element={<PlatformInstitutes />}
          />

          <Route
            path="domains"
            element={<PlatformDomains />}
          />

          <Route
            path="*"
            element={<Navigate to="dashboard" replace />}
          />
        </Route>


      {/* Admin portal */}
      <Route
        path="/admin"
        element={
          <RoleRoute allowedRoles={[ROLES.ADMIN]}>
            <AdminLayout />
          </RoleRoute>
        }
      >
        <Route
          index
          element={<Navigate to="dashboard" replace />}
        />

        {/* Dashboard */}
        <Route path="dashboard" element={<Dashboard />} />

        {/* Website Editor */}
        <Route
          path="website-editor"
          element={
            <PermissionRoute permission="website.view">
              <WebsiteEditor />
            </PermissionRoute>
          }
        />

        <Route
          path="website-editor/payment-details"
          element={
            <PermissionRoute permission="website.view">
              <PaymentDetailsManagement />
            </PermissionRoute>
          }
        />

        {/* Document Studio */}
        <Route
          path="document-studio"
          element={<DocumentStudio />}
        />

        <Route
          path="document-studio/:id/edit"
          element={<DocumentDesignEditor />}
        />

        <Route
          path="enquiries"
          element={<CourseEnquiries />}
        />
        

        {/* Keep all your existing routes here. */}
        <Route path="roles" element={<RoleManagement />} />
        <Route path="roles/new" element={<RoleManagement />} />
        <Route path="roles/:roleId/edit" element={<RoleManagement />} />

        {/* Staff Mangement */}
        <Route path="staff" element={<StaffManagement />} />

        

        {/* Student management */}
        <Route path="students" element={<Students />} />
        <Route path="students/add" element={<AddStudent />} />
        <Route path="students/:id/edit" element={<EditStudent />} />

        {/* Find student */}
        <Route
          path="students/:id/details"
          element={<StudentDetails />}
        />

        {/* Admissions */}
        <Route path="admissions" element={<Admissions />} />
        <Route path="admissions/add" element={<AddAdmission />} />
        <Route path="admissions/:id" element={<ViewAdmission />} />
        <Route path="admissions/:id/edit" element={<EditAdmission />} />

        {/* Course management */}
        <Route path="courses" element={<Courses />} />
        <Route path="courses/add" element={<AddCourse />} />
        <Route path="courses/:id" element={<ViewCourse />} />
        <Route path="courses/:id/edit" element={<EditCourse />} />

        {/* Subject management */}
        <Route path="subjects" element={<SubjectManagement />} />
        <Route path="subjects/add" element={<AddSubject />} />
        <Route path="subjects/edit/:id" element={<EditSubject />} />
        <Route path="subjects/view/:id" element={<ViewSubject />} />

        {/* Subject Question Bank */}
        <Route
          path="subjects/:id/question-bank"
          element={<SubjectQuestionBank />}
        />

        {/* Course categories */}
        <Route path="categories" element={<Categories />} />
        <Route path="categories/add" element={<AddCategory />} />
        <Route path="categories/:id" element={<ViewCategory />} />
        <Route path="categories/:id/edit" element={<EditCategory />} />

        {/* Batch management */}
        <Route path="batches" element={<Batches />} />
        <Route path="batches/add" element={<AddBatch />} />
        <Route path="batches/:id" element={<ViewBatch />} />
        <Route path="batches/:id/edit" element={<EditBatch />} />

        {/* Payments */}
        <Route path="payments" element={<Payments />} />
        <Route path="payments/add" element={<AddPayment />} />
        <Route path="payments/:id" element={<ViewPayment />} />
        <Route path="payments/:id/edit" element={<EditPayment />} />
        <Route
          path="students/:studentId/payments"
          element={<StudentPaymentHistory />}
        />

        {/* Reports */}
        <Route path="reports" element={<Reports />} />
        <Route path="reports/payments" element={<PaymentReports />} />
        <Route path="reports/students" element={<StudentReports />} />
        <Route path="reports/admissions" element={<AdmissionReports />} />
        <Route path="reports/courses" element={<CourseReports />} />
        <Route path="reports/batches" element={<BatchReports />} />
        <Route path="reports/fees" element={<FeeReports />} />
        <Route path="reports/expenses" element={<ExpenseReports />} />
        <Route path="reports/attendance" element={<AttendanceReports />} />

        <Route
          path="reports/pending-fees"
          element={<PendingFeeReports />}
        />

        {/* Notifications */}
        <Route path="notifications" element={<Notifications />} />


        {/* Alert Notice Management */}
        <Route
          path="alert-notices"
          element={<AlertNoticeManagement />}
        />


        {/* Attendance */}
        {/* <Route path="attendance" element={<Attendance />} /> */}
        <Route
          path="attendance"
          element={
            <PermissionRoute permission="attendance.view">
              <Attendance />
            </PermissionRoute>
          }
        />
        
        {/* Attendance Routes */}
        <Route
          path="notes"
          element={
            <PermissionRoute permission="notes.view">
              <NotesManagement />
            </PermissionRoute>
          }
        />

        <Route
          path="live-classes"
          element={
            <PermissionRoute
              anyPermissions={[
                "live_classes.view",
                "live_classes.create",
                "live_classes.conduct",
                "live_classes.join",
                "live_classes.manage",
                "live_classes.manage_own",
              ]}
            >
              <LiveClasses />
            </PermissionRoute>
          }
        />

        {/* Lecture Library Routes */}
        <Route
          path="lectures"
          element={
            <PermissionRoute anyPermissions={LECTURES_ROUTE_PERMISSIONS}>
              <Lectures />
            </PermissionRoute>
          }
        />

        <Route
          path="lectures/add"
          element={
            <PermissionRoute
              anyPermissions={["lectures.create", "lectures.manage"]}
            >
              <AddLecture />
            </PermissionRoute>
          }
        />

        <Route
          path="lectures/reports"
          element={
            <PermissionRoute
              anyPermissions={[
                "lectures.view",
                "lectures.manage",
                "lectures.manage_own",
                "reports.view",
              ]}
            >
              <LectureReports />
            </PermissionRoute>
          }
        />

        <Route
          path="lectures/:id/edit"
          element={
            <PermissionRoute
              anyPermissions={[
                "lectures.update",
                "lectures.manage",
                "lectures.manage_own",
              ]}
            >
              <EditLecture />
            </PermissionRoute>
          }
        />

        <Route
          path="lectures/:id"
          element={
            <PermissionRoute anyPermissions={LECTURES_ROUTE_PERMISSIONS}>
              <ViewLecture />
            </PermissionRoute>
          }
        />

      {/* Assignment Routes */}
      <Route
        path="assignments"
        element={
          <PermissionRoute permission="assignments.view">
            <AssignmentManagement />
          </PermissionRoute>
        }
      />

      <Route
        path="assignments/:id/submissions"
        element={
          <PermissionRoute permission="assignments.submissions.view">
            <AssignmentSubmissions />
          </PermissionRoute>
        }
      />

      <Route
        path="assignments/:id/submissions/:submissionId/evaluate"
        element={
          <PermissionRoute permission="assignments.evaluate">
            <AssignmentEvaluation />
          </PermissionRoute>
        }
      />



        <Route
          path="leave-requests"
          element={
            <PermissionRoute permission="attendance.view">
              <LeaveRequests />
            </PermissionRoute>
          }
        />

        <Route path="support" element={<AdminSupport />} />

        {/* Exams */}
        {/* Exam Schedule */}
        <Route
          path="exams/schedule"
          element={<ExamSchedule />}
        />

        <Route
          path="hall-tickets"
          element={<HallTicketManagement />}
        />

        {/* <Route path="exams/results" element={<ExamResults />} /> */}

        {/* !!!!!!!!_REMOVE_START_!!!!!!!! */}

        {/* <Route path="exams/results" element={<ExamResults />} />

        <Route
          path="exams/results/:resultId/review"
          element={<ExamResultReview />}
        /> */}

        {/* !!!!!!!!_REMOVE_END_!!!!!!!! */}

        <Route
          path="exams/access-requests"
          element={<ExamAccessRequests />}
        />

        <Route
          path="exams/answer-sheet/:resultId"
          element={<ExamAnswerSheet />}
        />

        <Route
          path="exams/update-marks"
          element={<UpdateMarks />}
        />

      
      <Route
        path="practice"
        element={<PracticeZone />}
      />

      <Route
        path="practice/attempts"
        element={<PracticeAttempts />}
      />


        {/* Certificates Management */}
        <Route
          path="certificates"
          element={
            <PermissionRoute permission="certificates.view">
              <Certificates />
            </PermissionRoute>
          }
        />

        <Route
          path="certificate-designs"
          element={
            <PermissionRoute permission="certificates.view">
              <CertificateDesigns />
            </PermissionRoute>
          }
        />

        <Route
          path="certificate-designs/:id/editor"
          element={
            <PermissionRoute permission="certificates.view">
              <CertificateDesignEditor />
            </PermissionRoute>
          }
        />

        {/* <Route path="exams/update-marks" element={<UpdateMarks />} /> */}


        {/* Expenses Management */}
        <Route path="expenses" element={<Expenses />} />
        <Route path="expenses/add" element={<AddExpense />} />
        <Route path="expenses/:id/edit" element={<EditExpense />} />


        {/* Integrations */}
        <Route
          path="integrations"
          element={<Navigate to="/admin/integrations/google-drive" replace />}
        />
        <Route
          path="integrations/google-drive"
          element={<GoogleDriveIntegration />}
        />

        {/* Admin Profile */}
        <Route path="profile" element={<Profile />} />





        {/* Unknown admin route */}
        <Route
          path="*"
          element={<Navigate to="/admin/dashboard" replace />}
        />
      </Route>

      {/* Staff portal — dashboard implementation comes later */}
      {/* <Route
        path="/staff/dashboard"
        element={
          <RoleRoute allowedRoles={[ROLES.STAFF]}>
            <StaffDashboard />
          </RoleRoute>
        }
      /> */}

    {/* Staff portal: same layout, permission-filtered sidebar */}
      <Route
        path="/staff"
        element={
          <RoleRoute allowedRoles={[ROLES.STAFF]}>
            <AdminLayout />
          </RoleRoute>
        }
      >
        <Route
          index
          element={<Navigate to="dashboard" replace />}
        />
        <Route
          path="dashboard"
          element={<StaffDashboard />}
        />

        <Route path="profile" element={<StaffProfile />} />

        {/* Student management */}
        <Route
          path="students"
          element={<Students />}
        />
        <Route
          path="students/add"
          element={<AddStudent />}
        />
        <Route
          path="students/:id/edit"
          element={<EditStudent />}
        />

        {/* Attendance */}
        {/* <Route
          path="attendance"
          element={<Attendance />}
        /> */}

         {/* Course management */}
        <Route path="courses" element={<Courses />} />
        <Route path="courses/add" element={<AddCourse />} />
        <Route path="courses/:id" element={<ViewCourse />} />
        <Route path="courses/:id/edit" element={<EditCourse />} />

        {/* Categories */}
        <Route path="categories" element={<Categories />} />
        <Route path="categories/add" element={<AddCategory />} />
        <Route path="categories/:id" element={<ViewCategory />} />
        <Route path="categories/:id/edit" element={<EditCategory />} />


        {/* Subjects */}
        <Route path="subjects" element={<SubjectManagement />} />
        <Route path="subjects/add" element={<AddSubject />} />
        <Route path="subjects/edit/:id" element={<EditSubject />} />
        <Route path="subjects/view/:id" element={<ViewSubject />} />

        {/* Subject Question Bank */}
        <Route
          path="subjects/:id/question-bank"
          element={<SubjectQuestionBank />}
        />


        {/* Batches */}
        <Route path="batches" element={<Batches />} />
        <Route path="batches/add" element={<AddBatch />} />
        <Route path="batches/:id" element={<ViewBatch />} />
        <Route path="batches/:id/edit" element={<EditBatch />} />

        {/* Admissions */}
        <Route path="admissions" element={<Admissions />} />
        <Route path="admissions/add" element={<AddAdmission />} />
        <Route path="admissions/:id" element={<ViewAdmission />} />
        <Route path="admissions/:id/edit" element={<EditAdmission />} />



        <Route
          path="attendance"
          element={
            <PermissionRoute permission="attendance.view">
              <Attendance />
            </PermissionRoute>
          }
        />

        {/* Attendance Notes */}
        <Route
          path="notes"
          element={
            <PermissionRoute permission="notes.view">
              <NotesManagement />
            </PermissionRoute>
          }
        />

        <Route
          path="live-classes"
          element={
            <PermissionRoute
              anyPermissions={[
                "live_classes.view",
                "live_classes.create",
                "live_classes.conduct",
                "live_classes.join",
                "live_classes.manage",
                "live_classes.manage_own",
              ]}
            >
              <StaffLiveClasses />
            </PermissionRoute>
          }
        />

        {/* Lecture Library Routes (staff restricted by explicit permissions) */}
        <Route
          path="lectures"
          element={
            <PermissionRoute anyPermissions={LECTURES_ROUTE_PERMISSIONS}>
              <Lectures />
            </PermissionRoute>
          }
        />

        <Route
          path="lectures/add"
          element={
            <PermissionRoute
              anyPermissions={["lectures.create", "lectures.manage"]}
            >
              <AddLecture />
            </PermissionRoute>
          }
        />

        <Route
          path="lectures/reports"
          element={
            <PermissionRoute
              anyPermissions={[
                "lectures.view",
                "lectures.manage",
                "lectures.manage_own",
                "reports.view",
              ]}
            >
              <LectureReports />
            </PermissionRoute>
          }
        />

        <Route
          path="lectures/:id/edit"
          element={
            <PermissionRoute
              anyPermissions={[
                "lectures.update",
                "lectures.manage",
                "lectures.manage_own",
              ]}
            >
              <EditLecture />
            </PermissionRoute>
          }
        />

        <Route
          path="lectures/:id"
          element={
            <PermissionRoute anyPermissions={LECTURES_ROUTE_PERMISSIONS}>
              <ViewLecture />
            </PermissionRoute>
          }
        />

        {/* Assignment Route */}
        <Route
          path="assignments"
          element={
            <PermissionRoute permission="assignments.view">
              <AssignmentManagement />
            </PermissionRoute>
          }
        />


        <Route
          path="leave-requests"
          element={
            <PermissionRoute permission="attendance.view">
              <LeaveRequests />
            </PermissionRoute>
          }
        />

        {/* Payments — access is checked by StaffRouteGuard */}
        <Route path="payments" element={<Payments />} />
        <Route path="payments/add" element={<AddPayment />} />
        <Route path="payments/:id" element={<ViewPayment />} />
        <Route path="payments/:id/edit" element={<EditPayment />} />

        <Route
          path="students/:studentId/payments"
          element={<StudentPaymentHistory />}
        />



        {/* Expenses — StaffRouteGuard checks the required permission */}
        <Route path="expenses" element={<Expenses />} />
        <Route path="expenses/add" element={<AddExpense />} />
        <Route path="expenses/:id/edit" element={<EditExpense />} />


         {/* Reports */}
        {/* <Route path="reports" element={<Reports />} />
        <Route path="reports/payments" element={<PaymentReports />} />
        <Route path="reports/students" element={<StudentReports />} />
        <Route path="reports/admissions" element={<AdmissionReports />} />
        <Route path="reports/courses" element={<CourseReports />} />
        <Route path="reports/batches" element={<BatchReports />} />
        <Route path="reports/fees" element={<FeeReports />} />
        <Route path="reports/expenses" element={<ExpenseReports />} />
        <Route path="reports/attendance" element={<AttendanceReports />} /> */}


      
        {/* Reports — enforce report permissions on Staff routes */}
        <Route
          path="reports"
          element={
            <PermissionRoute permission="reports.view">
              <Reports />
            </PermissionRoute>
          }
        />
        <Route
          path="reports/payments"
          element={
            <PermissionRoute permission="reports.view">
              <PaymentReports />
            </PermissionRoute>
          }
        />
        <Route
          path="reports/students"
          element={
            <PermissionRoute permission="reports.view">
              <StudentReports />
            </PermissionRoute>
          }
        />
        <Route
          path="reports/admissions"
          element={
            <PermissionRoute permission="reports.view">
              <AdmissionReports />
            </PermissionRoute>
          }
        />
        <Route
          path="reports/courses"
          element={
            <PermissionRoute permission="reports.view">
              <CourseReports />
            </PermissionRoute>
          }
        />
        <Route
          path="reports/batches"
          element={
            <PermissionRoute permission="reports.view">
              <BatchReports />
            </PermissionRoute>
          }
        />
        <Route
          path="reports/fees"
          element={
            <PermissionRoute permission="reports.view">
              <FeeReports />
            </PermissionRoute>
          }
        />
        <Route
          path="reports/pending-fees"
          element={
            <PermissionRoute permission="reports.view">
              <PendingFeeReports />
            </PermissionRoute>
          }
        />
        <Route
          path="reports/expenses"
          element={
            <PermissionRoute permission="reports.view">
              <ExpenseReports />
            </PermissionRoute>
          }
        />
        <Route
          path="reports/attendance"
          element={
            <PermissionRoute permission="attendance.view">
              <AttendanceReports />
            </PermissionRoute>
          }
        />


        


        <Route
          path="*"
          element={<Navigate to="/staff/dashboard" replace />}
        />
      </Route>

      {/* Student Portal */}
      <Route
        path="/student"
        element={
          <RoleRoute allowedRoles={[ROLES.STUDENT]}>
            <StudentLayout />
          </RoleRoute>
        }
      >
        <Route
          index
          element={<Navigate to="dashboard" replace />}
        />
        <Route
          path="dashboard"
          element={<StudentDashboard />}
        />

        {/* <Route path="courses" element={<StudentCourses />} /> */}

        <Route path="courses" element={<StudentCourses />} />
        <Route path="live-classes" element={<StudentLiveClasses />} />
        <Route path="lectures" element={<StudentLectures />} />
        <Route path="lectures/:id" element={<StudentLecturePlayer />} />
        <Route
          path="courses/:admissionId"
          element={<StudentCourseDetails />}
        />

        <Route path="notes" element={<StudentNotes />} />

        <Route
          path="assignments"
          element={<StudentAssignments />}
        />

        <Route
          path="assignments/:id"
          element={<StudentAssignmentDetails />}
        />


        <Route
          path="practice"
          element={<StudentPracticeZone />}
        />

        <Route
          path="practice/results"
          element={<StudentPracticeResults />}
        />

        <Route path="leave" element={<StudentApplyLeave />} />
        <Route path="attendance" element={<StudentAttendance />} />
        <Route path="fees" element={<StudentFees />} />

        <Route
          path="admission-details"
          element={<StudentAdmissionDetails />}
        />

        <Route
          path="certificates"
          element={<StudentCertificates />}
        />

        <Route
          path="documents"
          element={<StudentDocuments />}
        />

        <Route path="profile" element={<StudentProfile />} />

        <Route path="support" element={<StudentHelpdesk />} />

        <Route path="exams" element={<StudentExams />} />

        

        <Route
          path="exams/:ticketId/instructions"
          element={<StudentExams />}
        />

        <Route
          path="exams/:ticketId/take"
          element={<StudentExams />}
        />

        <Route
          path="exams/results/:resultId"
          element={<StudentExams />}
        />

        <Route
          path="*"
          element={<Navigate to="dashboard" replace />}
        />

      </Route>

      {/* Unauthorized access */}
      <Route path="/unauthorized" element={<Unauthorized />} />

      {/* Unknown application route */}
      
      </Routes>
      </Suspense>
    </TenantHostGuard>
    
  );

};

export default App;
