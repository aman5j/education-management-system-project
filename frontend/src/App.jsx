
import {
  Navigate,
  Route,
  Routes,
  useLocation,
} from "react-router-dom";

import { useEffect, useRef } from "react";
import { useAuth } from "./context/AuthContext";
import {
  extractGoogleDriveCallback,
  getSafeGoogleDriveErrorMessage,
} from "./utils/googleDriveOAuthCallback";
import notification from "./utils/notification";

import Login from "./pages/auth/Login";
import ForgotPassword from "./pages/auth/ForgotPassword";
import ResetPassword from "./pages/auth/ResetPassword";

import Dashboard from "./pages/admin/Dashboard";
// Remove:
// import RoleHome from "./pages/dashboard/RoleHome";

//superadmin routes 
import PlatformDomains from "./pages/platform/PlatformDomains";


// Add:
//  student routes  
import StudentLayout from "./layout/StudentLayout";
import StudentDashboard from "./pages/student/StudentDashboard";
import StudentCourses from "./pages/student/StudentCourses";
import StudentCourseDetails from "./pages/student/StudentCourseDetails";
import StudentAttendance from "./pages/student/StudentAttendance";
import StudentFees from "./pages/student/StudentFees";
import StudentExams from "./pages/student/StudentExams";
import StudentCertificates from "./pages/student/StudentCertificates";

//public routes
import PublicDocumentVerificationPage from "./pages/public/PublicDocumentVerificationPage";
import VerifyCertificate from "./pages/public/VerifyCertificate";
import VerifyDocument from "./pages/public/VerifyDocument";


import StudentAdmissionDetails from "./pages/student/StudentAdmissionDetails";
import StudentDocuments from "./pages/student/StudentDocuments";
import StudentProfile from "./pages/student/StudentProfile";

import StudentApplyLeave from "./pages/student/StudentApplyLeave";
import LeaveRequests from "./pages/admin/leave/LeaveRequests";

import StudentHelpdesk from "./pages/student/StudentHelpdesk";
import AdminSupport from "./pages/admin/support/AdminSupport";

import NotesManagement from "./pages/admin/notes/NotesManagement";
import LiveClasses from "./pages/admin/liveClasses/LiveClasses";
import StudentLiveClasses from "./pages/student/StudentLiveClasses";
import StudentNotes from "./pages/student/StudentNotes";



import PracticeZone from "./pages/admin/practice/PracticeZone";
import PracticeAttempts from "./pages/admin/practice/PracticeAttempts";
import StudentPracticeZone from "./pages/student/StudentPracticeZone";
import StudentPracticeResults from "./pages/student/StudentPracticeResults";
import AssignmentManagement from "./pages/admin/assignments/AssignmentManagement";
import AssignmentSubmissions from "./pages/admin/assignments/AssignmentSubmissions";
import AssignmentEvaluation from "./pages/admin/assignments/AssignmentEvaluation";


import StudentAssignments from "./pages/student/StudentAssignments";
import StudentAssignmentDetails from "./pages/student/StudentAssignmentDetails";


import StaffDashboard from "./pages/staff/StaffDashboard";
import StaffLiveClasses from "./pages/staff/StaffLiveClasses";
import StaffProfile from "./pages/staff/StaffProfile";

import Students from "./pages/admin/students/Students";
import AddStudent from "./pages/admin/students/AddStudent";
import EditStudent from "./pages/admin/students/EditStudent";
import StudentDetails from "./pages/admin/students/StudentDetails";


import AlertNoticeManagement from "./pages/admin/alertNotices/AlertNoticeManagement";

// WEBSITE Editor Routes
import WebsiteEditor from "./pages/admin/website-editor/WebsiteEditor";
import WebsitePreviewPage from "./pages/admin/website-editor/components/WebsitePreviewPage";
import StudyResourcesPage from "./pages/public/StudyResourcesPage";
import CertificateSectionPage from "./pages/public/CertificateSectionPage";
// import ContactUsPage from "./pages/public/ContactUsPage";
import CourseEnquiries from "./pages/admin/enquiries/CourseEnquiries";
import WebsitePage from "./pages/public/WebsitePage";
import CourseDetailsPage from "./pages/public/CourseDetailsPage";
import PublicCoursesPage from "./pages/public/PublicCoursesPage";
import WebsitePolicyPage from "./pages/public/WebsitePolicyPage";



// ==========================================
// EMS PLATFORM - SUPER ADMIN
// ==========================================
import PlatformLogin from "./pages/platform/PlatformLogin";
import PlatformDashboard from "./pages/platform/PlatformDashboard";
import PlatformInstitutes from "./pages/platform/PlatformInstitutes";

import PlatformLayout from "./layout/PlatformLayout";
import PlatformProtectedRoute from "./components/platform/PlatformProtectedRoute";


import Admissions from "./pages/admin/admissions/Admissions";
import AddAdmission from "./pages/admin/admissions/AddAdmission";
import EditAdmission from "./pages/admin/admissions/EditAdmission";
import ViewAdmission from "./pages/admin/admissions/ViewAdmission";

import Courses from "./pages/admin/courses/Courses";
import AddCourse from "./pages/admin/courses/AddCourse";
import EditCourse from "./pages/admin/courses/EditCourse";
import ViewCourse from "./pages/admin/courses/ViewCourse";

import Categories from "./pages/admin/categories/Categories";
import AddCategory from "./pages/admin/categories/AddCategory";
import EditCategory from "./pages/admin/categories/EditCategory";
import ViewCategory from "./pages/admin/categories/ViewCategory";

import Batches from "./pages/admin/batches/Batches";
import AddBatch from "./pages/admin/batches/AddBatch";
import EditBatch from "./pages/admin/batches/EditBatch";
import ViewBatch from "./pages/admin/batches/ViewBatch";

import Payments from "./pages/admin/payments/Payments";
import AddPayment from "./pages/admin/payments/AddPayment";
import EditPayment from "./pages/admin/payments/EditPayment";
import ViewPayment from "./pages/admin/payments/ViewPayment";
import StudentPaymentHistory from "./pages/admin/payments/StudentPaymentHistory";

import Reports from "./pages/admin/reports/Reports";
import PaymentReports from "./pages/admin/reports/PaymentReports";
import StudentReports from "./pages/admin/reports/StudentReports";
import AdmissionReports from "./pages/admin/reports/AdmissionReports";
import CourseReports from "./pages/admin/reports/CourseReports";
import BatchReports from "./pages/admin/reports/BatchReports";
import FeeReports from "./pages/admin/reports/FeeReports";
import PendingFeeReports from "./pages/admin/reports/PendingFeeReports";
import ExpenseReports from "./pages/admin/reports/ExpenseReports";
import AttendanceReports from "./pages/admin/reports/AttendanceReports";


import Notifications from "./pages/admin/notifications/Notifications";

import SubjectManagement from "./pages/admin/subjects/SubjectManagement";
import AddSubject from "./pages/admin/subjects/AddSubject";
import EditSubject from "./pages/admin/subjects/EditSubject";
import ViewSubject from "./pages/admin/subjects/ViewSubject";
import SubjectQuestionBank from "./pages/admin/subjects/SubjectQuestionBank";


import Attendance from "./pages/admin/attendance/Attendance";

import ExamSchedule from "./pages/admin/exams/ExamSchedule";
import HallTicketManagement from "./pages/admin/students/HallTicketManagement";
import VerifyHallTicket from "./pages/public/VerifyHallTicket";

import ExamAnswerSheet from "./pages/admin/exams/ExamAnswerSheet";

import Certificates from "./pages/admin/certificates/Certificates";
import CertificateDesigns from "./pages/admin/certificate-designs/CertificateDesigns";
import CertificateDesignEditor from "./pages/admin/certificate-designs/CertificateDesignEditor";
import DocumentStudio from "./pages/admin/document-studio/DocumentStudio";
import DocumentDesignEditor from "./pages/admin/document-studio/DocumentDesignEditor";


// !!!!!!!!_REMOVE_START_!!!!!!!!
// import ExamResults from "./pages/admin/exams/ExamResults";
// import ExamResultReview from "./pages/admin/exams/ExamResultReview";
// !!!!!!!!_REMOVE_END_!!!!!!!!

import ExamAccessRequests from "./pages/admin/exams/ExamAccessRequests";
import UpdateMarks from "./pages/admin/exams/UpdateMarks";


import Expenses from "./pages/admin/expenses/Expenses";
import AddExpense from "./pages/admin/expenses/AddExpense";
import EditExpense from "./pages/admin/expenses/EditExpense";


import Profile from "./pages/admin/Profile";
import GoogleDriveIntegration from "./pages/admin/integrations/GoogleDriveIntegration";
import RoleManagement from "./pages/admin/RoleManagement";
import StaffManagement from "./pages/admin/StaffManagement";

import PermissionRoute from "./components/auth/PermissionRoute";


import VerifyReceipt from "./pages/public/VerifyReceipt";

import RoleRoute from "./components/auth/RoleRoute";
import TenantHostGuard from "./components/routing/TenantHostGuard";
import AdminLayout from "./layout/AdminLayout";
import { ROLES } from "./constants/roles";
import { LECTURES_ROUTE_PERMISSIONS } from "./utils/permissions";
import Lectures from "./pages/admin/lectures/Lectures";
import AddLecture from "./pages/admin/lectures/AddLecture";
import EditLecture from "./pages/admin/lectures/EditLecture";
import ViewLecture from "./pages/admin/lectures/ViewLecture";
import LectureReports from "./pages/admin/lectures/LectureReports";
import StudentLectures from "./pages/student/StudentLectures";
import StudentLecturePlayer from "./pages/student/StudentLecturePlayer";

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
    </TenantHostGuard>
    
  );

};

export default App;
