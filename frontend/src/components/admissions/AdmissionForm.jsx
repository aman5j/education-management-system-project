import {
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import notification from "../../utils/notification";
import StudentSearchSelect from "./StudentSearchSelect";
import { getStudents } from "../../services/studentService";
import { getCourses } from "../../services/courseService";
import { getBatches } from "../../services/batchService";
import {
  ADMISSION_PAYMENT_MODES,
  buildAdmissionSubmitPayload,
  calculateAdmissionFormTotals,
  createAdmissionIdempotencyKey,
  getLocalTodayDate,
  validateAdmissionForm,
} from "./admissionFormUtils";

const PAYMENT_MODES = ADMISSION_PAYMENT_MODES;
const getToday = getLocalTodayDate;
const createIdempotencyKey = createAdmissionIdempotencyKey;

const createInitialForm = () => ({
  student_id: "",
  course_id: "",
  batch_id: "",

  course_type: "",
  course_fee: "",

  discount_type: "Amount",
  discount_value: "",

  is_gst_taken: false,
  gst_rate: "",

  admission_fee: "",
  paid_amount: "",
  payment_mode: "",
  payment_date: getToday(),

  admission_date: getToday(),

  referral_source: "",

  status: "Active",

  remark: "",
});

const AdmissionForm = ({
  initialData = null,
  onSubmit,
  submitting = false,
  submitLabel = "Create Admission",
}) => {
  const isEditMode = Boolean(initialData);
  const [form, setForm] =
    useState(createInitialForm);
  const idempotencyKeyRef = useRef(
    createIdempotencyKey()
  );
  const submitLockRef = useRef(false);

  // const [students, setStudents] =
  //   useState([]);

  const [courses, setCourses] =
    useState([]);

  const [batches, setBatches] =
    useState([]);

  // const [loadingStudents, setLoadingStudents] =
  //   useState(false);

  const [loadingCourses, setLoadingCourses] =
    useState(false);

  const [loadingBatches, setLoadingBatches] =
    useState(false);


  /*
  |--------------------------------------------------------------------------
  | Student Search & Selection State
  |--------------------------------------------------------------------------
  */
  const [studentSearch, setStudentSearch] =
    useState("");

  const [fetchedStudents, setFetchedStudents] =
    useState([]);

  const [studentLoading, setStudentLoading] =
    useState(false);

  const [selectedStudent, setSelectedStudent] =
    useState(null);

  
  /*
  |--------------------------------------------------------------------------
  | Debounced Student Search Effect
  |--------------------------------------------------------------------------
  */
  useEffect(() => {
    const searchValue =
      studentSearch.trim();

    if (searchValue.length < 2) {
      setFetchedStudents([]);
      setStudentLoading(false);
      return;
    }

    let active = true;

    const timer = setTimeout(async () => {
      try {
        setStudentLoading(true);

        const response =
          await getStudents({
            search: searchValue,
            page: 1,
            limit: 10,
          });

        if (!active) return;

        let studentList = [];

        if (Array.isArray(response)) {
          studentList = response;
        } else if (Array.isArray(response?.data)) {
          studentList = response.data;
        } else if (Array.isArray(response?.students)) {
          studentList = response.students;
        } else if (
          Array.isArray(response?.data?.data)
        ) {
          studentList = response.data.data;
        } else if (
          Array.isArray(response?.data?.students)
        ) {
          studentList = response.data.students;
        }

        setFetchedStudents(studentList);
      } catch (loadError) {
        console.error(
          "Student search error:",
          loadError
        );

        if (active) {
          setFetchedStudents([]);
        }
      } finally {
        if (active) {
          setStudentLoading(false);
        }
      }
    }, 350);

    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [studentSearch]);

  /*
  |--------------------------------------------------------------------------
  | Load Students
  |--------------------------------------------------------------------------
  */

  // useEffect(() => {
  //   const loadStudents = async () => {
  //     try {
  //       setLoadingStudents(true);

  //       const response =
  //         await getStudents({
  //           page: 1,
  //           limit: 100,
  //           status: "active",
  //         });

  //       const studentList =
  //         response?.data?.data?.students ??
  //         response?.data?.students ??
  //         [];

  //       setStudents(
  //         Array.isArray(studentList)
  //           ? studentList
  //           : []
  //       );
  //     } catch (loadError) {
  //       console.error(
  //         "Failed to load students:",
  //         loadError
  //       );

  //       setStudents([]);
  //     } finally {
  //       setLoadingStudents(false);
  //     }
  //   };

  //   loadStudents();
  // }, []);

  /*
  |--------------------------------------------------------------------------
  | Load Courses
  |--------------------------------------------------------------------------
  */

  useEffect(() => {
    const loadCourses = async () => {
      try {
        setLoadingCourses(true);

        const response =
          await getCourses({
            page: 1,
            limit: 100,
          });

        const courseList =
          response?.data?.data ?? [];

        setCourses(
          Array.isArray(courseList)
            ? courseList
            : []
        );
      } catch (loadError) {
        console.error(
          "Failed to load courses:",
          loadError
        );

        setCourses([]);
      } finally {
        setLoadingCourses(false);
      }
    };

    loadCourses();
  }, []);

  /*
  |--------------------------------------------------------------------------
  | Load Initial Data
  |--------------------------------------------------------------------------
  */

  useEffect(() => {
    if (!initialData) {
      setForm(createInitialForm());
      setSelectedStudent(null);
      idempotencyKeyRef.current =
        createIdempotencyKey();
      return;
    }

    const studentId =
      initialData.student_id?._id ||
      initialData.student_id ||
      "";

    const courseId =
      initialData.course_id?._id ||
      initialData.course_id ||
      "";

    const batchId =
      initialData.batch_id?._id ||
      initialData.batch_id ||
      "";

    const isGstTaken = Boolean(
      initialData.is_gst_taken ??
        initialData.isGstTaken ??
        false
    );

    let resolvedGstRate =
      initialData.gst_rate ??
      initialData.gstRate ??
      "";

    if (
      resolvedGstRate === "" &&
      isGstTaken &&
      Number(initialData.gst_amount || 0) > 0
    ) {
      const courseFeeVal = Math.max(
        Number(
          initialData.course_fee ??
            initialData.courseFee ??
            0
        ) || 0,
        0
      );
      const discountTypeVal =
        initialData.discount_type ||
        initialData.discountType ||
        "Amount";
      const discountRaw = Math.max(
        Number(
          initialData.discount_value ??
            initialData.discountValue ??
            0
        ) || 0,
        0
      );
      const discountAmt =
        discountTypeVal === "Percentage"
          ? Math.min(
              (courseFeeVal *
                Math.min(discountRaw, 100)) /
                100,
              courseFeeVal
            )
          : Math.min(discountRaw, courseFeeVal);
      const taxableAmt =
        courseFeeVal - discountAmt;
      if (taxableAmt > 0) {
        resolvedGstRate = Number(
          (
            (Number(initialData.gst_amount) /
              taxableAmt) *
            100
          ).toFixed(2)
        );
      }
    }

    setForm({
      student_id: studentId,

      course_id: courseId,

      batch_id: batchId,

      course_type:
        initialData.course_type ||
        initialData.courseType ||
        "",

      course_fee:
        initialData.course_fee ??
        initialData.courseFee ??
        "",

      discount_type:
        initialData.discount_type ||
        initialData.discountType ||
        "Amount",

      discount_value:
        initialData.discount_value ??
        initialData.discountValue ??
        "",

      is_gst_taken: isGstTaken,

      gst_rate: resolvedGstRate,

      admission_fee:
        initialData.admission_fee ??
        initialData.admissionFee ??
        "",

      paid_amount:
        initialData.paid_amount ??
        initialData.paidAmount ??
        0,

      payment_mode: "",

      payment_date: getToday(),

      admission_date:
        initialData.admission_date
          ? new Date(
              initialData.admission_date
            )
              .toISOString()
              .split("T")[0]
          : getToday(),

      referral_source:
        initialData.referral_source ||
        initialData.referralBy ||
        "",

      status:
        initialData.status || "Active",

      remark:
        initialData.remark || "",
    });

    if (
      initialData.student_id &&
      typeof initialData.student_id === "object"
    ) {
      setSelectedStudent(
        initialData.student_id
      );
    }
  }, [initialData]);

  /*
  |--------------------------------------------------------------------------
  | Load Batches when Course Changes
  |--------------------------------------------------------------------------
  */

  useEffect(() => {
    const loadBatches = async () => {
      if (!form.course_id) {
        setBatches([]);
        return;
      }

      try {
        setLoadingBatches(true);

        const response =
          await getBatches({
            page: 1,
            limit: 100,
            course_id: form.course_id,
          });

        const batchList =
          response?.data?.data?.batches ??
          response?.data?.batches ??
          [];

        setBatches(
          Array.isArray(batchList)
            ? batchList
            : []
        );
      } catch (loadError) {
        console.error(
          "Failed to load batches:",
          loadError
        );

        setBatches([]);
      } finally {
        setLoadingBatches(false);
      }
    };

    loadBatches();
  }, [form.course_id]);

  /*
  |--------------------------------------------------------------------------
  | Course Selection
  |--------------------------------------------------------------------------
  */

  const handleCourseChange = (
    event
  ) => {
    const courseId =
      event.target.value;

    const selectedCourse =
      courses.find(
        (course) =>
          String(course._id) ===
          String(courseId)
      );

    setForm((previous) => ({
      ...previous,

      course_id: courseId,

      batch_id: "",

      course_type:
        selectedCourse?.courseType ||
        "",

      course_fee:
        selectedCourse?.price ??
        selectedCourse?.mrp ??
        "",
    }));


  };

  /*
  |--------------------------------------------------------------------------
  | Batch Selection
  |--------------------------------------------------------------------------
  */

  const handleBatchChange = (
    event
  ) => {
    setForm((previous) => ({
      ...previous,
      batch_id: event.target.value,
    }));


  };

  /*
  |--------------------------------------------------------------------------
  | Generic Change
  |--------------------------------------------------------------------------
  */

  const handleChange = (
    event
  ) => {
    const {
      name,
      value,
      type,
      checked,
    } = event.target;

    setForm((previous) => ({
      ...previous,

      [name]:
        type === "checkbox"
          ? checked
          : value,
    }));


  };

  /*
  |--------------------------------------------------------------------------
  | Calculations
  |--------------------------------------------------------------------------
  */

  const calculations = useMemo(
    () => calculateAdmissionFormTotals(form),
    [
      form.course_fee,
      form.discount_type,
      form.discount_value,
      form.is_gst_taken,
      form.gst_rate,
      form.admission_fee,
      form.paid_amount,
    ]
  );

  /*
  |--------------------------------------------------------------------------
  | Submit
  |--------------------------------------------------------------------------
  */

const handleSubmit = async (event) => {
  event.preventDefault();

  if (submitting || submitLockRef.current) return;

  const validationError = validateAdmissionForm(form, calculations, {
    isEditMode,
  });

  if (validationError) {
    notification.warning(validationError);
    return;
  }

  const payload = buildAdmissionSubmitPayload(form, calculations, {
    isEditMode,
    idempotencyKey: idempotencyKeyRef.current,
  });

  submitLockRef.current = true;
  try {
    await onSubmit(payload);
  } catch {
    // The parent AddAdmission/EditAdmission page
    // already displays the API error Toast.
    // Do not display a duplicate notification here.
  } finally {
    submitLockRef.current = false;
  }
};


  return (
    <form
      className=""
      onSubmit={handleSubmit} >
      <div className="common-card">

      

      {/* STUDENT */}

     
        
        <div class="panel-header"><div><h3>Student Information </h3> </div></div>


        <div className="admission-form-grid cardbody">
          <div className="input-felid admission-form-full">
            <label>
             Student Student{" "}
              <span className="required">
                *
              </span>
            </label>
            <StudentSearchSelect
              students={fetchedStudents}
              value={form.student_id}
              selectedStudent={
                selectedStudent
              }
              loading={studentLoading}
              disabled={Boolean(
                initialData
              )}
              onSearch={(value) => {
                setStudentSearch(value);
              }}
              onChange={(
                studentId,
                student
              ) => {
                setForm(
                  (previous) => ({
                    ...previous,
                    student_id:
                      studentId,
                  })
                );

                setSelectedStudent(
                  student || null
                );
              }}
            />

            {initialData && (
              <small className="admission-form-help">
                Student cannot be
                changed after
                admission creation.
              </small>
            )}
          </div>
        </div>
     

<div className="cardbody admission-form-grid">
      {/* COURSE */} 
          <div className="input-felid">
            <label>
              Course Type
            </label>

            <input
              type="text"
              name="course_type"
              value={
                form.course_type
              }
              readOnly
              placeholder="Course type"
            />
          </div>

          <div className="input-felid">
            <label>
              Course{" "}
              <span className="required">
                *
              </span>
            </label>

            <select
              name="course_id"
              value={
                form.course_id
              }
              onChange={
                handleCourseChange
              }
              disabled={
                loadingCourses
              }
            >
              <option value="">
                {loadingCourses
                  ? "Loading courses..."
                  : "Select Course"}
              </option>

              {courses.map(
                (course) => (
                  <option
                    key={
                      course._id
                    }
                    value={
                      course._id
                    }
                  >
                    {
                      course.courseTitle
                    }
                  </option>
                )
              )}
            </select>
          </div>

          <div className="input-felid">
            <label>
              Batch{" "}
              <span className="required">
                *
              </span>
            </label>

            <select
              name="batch_id"
              value={
                form.batch_id
              }
              onChange={
                handleBatchChange
              }
              disabled={
                !form.course_id ||
                loadingBatches
              }
            >
              <option value="">
                {!form.course_id
                  ? "Select course first"
                  : loadingBatches
                  ? "Loading batches..."
                  : batches.length ===
                    0
                  ? "No batches available"
                  : "Select Batch"}
              </option>

              {batches.map(
                (batch) => (
                  <option
                    key={
                      batch._id
                    }
                    value={
                      batch._id
                    }
                  >
                    {
                      batch.batch_name
                    }{" "}
                    —{" "}
                    {
                      batch.available_seats
                    } seats available
                  </option>
                )
              )}
            </select>
          </div>

          <div className="input-felid">
            <label>
              Available Seats
            </label>

            <input
              type="text"
              value={
                form.batch_id
                  ? batches.find(
                      (batch) =>
                        String(
                          batch._id
                        ) ===
                        String(
                          form.batch_id
                        )
                    )
                      ?.available_seats ??
                    "—"
                  : "—"
              }
              readOnly
            />
          </div>

          <div className="input-felid">
            <label>
              Course Fee
            </label>

            <input
              type="number"
              name="course_fee"
              value={
                form.course_fee
              }
              onChange={
                handleChange
              }
              min="0"
              step="0.01"
            />
          </div>
      
     

      {/* FEES */}

     
       
          <div className="input-felid">
            <label>
              Discount Type
            </label>

            <select
              name="discount_type"
              value={
                form.discount_type
              }
              onChange={
                handleChange
              }
            >
              <option value="Amount">
                Amount
              </option>

              <option value="Percentage">
                Percentage
              </option>
            </select>
          </div>

          <div className="input-felid">
            <label>
              Discount Value
            </label>

            <input
              type="number"
              name="discount_value"
              value={
                form.discount_value
              }
              onChange={
                handleChange
              }
              min="0"
              step="0.01"
              placeholder={
                form.discount_type ===
                "Percentage"
                  ? "0"
                  : "0.00"
              }
            />
          </div>

          <div className="input-felid">
            <label className="admission-checkbox-label">
              <input
                type="checkbox"
                name="is_gst_taken"
                checked={
                  form.is_gst_taken
                }
                onChange={
                  handleChange
                }
              />

              <span>
                Apply GST  (%)
              </span>
            </label>

            <input
              type="number"
              name="gst_rate"
              value={
                form.gst_rate
              }
              onChange={
                handleChange
              }
              disabled={
                !form.is_gst_taken
              }
              min="0"
              step="0.01"
              placeholder="0"
            />
          </div>

          <div className="input-felid">
            <label>
              Admission Fee
            </label>

            <input
              type="number"
              name="admission_fee"
              value={
                form.admission_fee
              }
              onChange={
                handleChange
              }
              min="0"
              step="0.01"
              placeholder="0"
            />
          </div>

          {isEditMode ? (
            <>
              <div className="input-felid">
                <label>
                  Total Paid
                </label>

                <input
                  type="text"
                  value={`₹${calculations.paidAmount.toFixed(2)}`}
                  readOnly
                  aria-readonly="true"
                />
              </div>

              <div className="input-felid">
                <label>
                  Remaining Amount
                </label>

                <input
                  type="text"
                  value={`₹${calculations.remainingAmount.toFixed(2)}`}
                  readOnly
                  aria-readonly="true"
                />
              </div>

              <div className="input-felid admission-form-full">
                <small className="admission-form-help">
                  Paid amount is read-only when editing an admission. Additional payments must be recorded through Manage Payments.
                </small>
              </div>
            </>
          ) : (
            <>
              <div className="input-felid">
                <label>
                  Paid Amount
                </label>

                <input
                  type="number"
                  name="paid_amount"
                  value={
                    form.paid_amount
                  }
                  onChange={
                    handleChange
                  }
                  min="0"
                  step="0.01"
                  placeholder="0"
                />
              </div>

              <div className="input-felid">
                <label>
                  Payment Mode{" "}
                  {calculations.paidAmount > 0 && (
                    <span className="required">
                      *
                    </span>
                  )}
                </label>

                <select
                  name="payment_mode"
                  value={
                    form.payment_mode
                  }
                  onChange={
                    handleChange
                  }
                >
                  <option value="">
                    Select Payment Mode
                  </option>
                  {PAYMENT_MODES.map((mode) => (
                    <option key={mode} value={mode}>
                      {mode}
                    </option>
                  ))}
                </select>
              </div>

              <div className="input-felid">
                <label>
                  Payment Date{" "}
                  {calculations.paidAmount > 0 && (
                    <span className="required">
                      *
                    </span>
                  )}
                </label>

                <input
                  type="date"
                  name="payment_date"
                  value={
                    form.payment_date
                  }
                  onChange={
                    handleChange
                  }
                />
              </div>
            </>
          )}
        

        <div className="admission-calculation-card admission-form-full">
          <div className="card-success">
            <span>
              Course Fee
            </span>

            <strong>
              ₹
              {calculations.courseFee.toFixed(
                2
              )}
            </strong>
          </div>

          <div className="card-purple">
            <span>
              Discount
            </span>

            <strong className="discount-value">
              - ₹
              {calculations.discountAmount.toFixed(
                2
              )}
            </strong>
          </div>

          <div className="card-bluewarning">
            <span>
              GST
            </span>

            <strong>
              + ₹
              {calculations.gstAmount.toFixed(
                2
              )}
            </strong>
          </div>

          <div className="card-danger">
            <span>
              Admission Fee
            </span>

            <strong>
              + ₹
              {calculations.admissionFee.toFixed(
                2
              )}
            </strong>
          </div>

          <div className=" card-success">
            <span>
              Final Amount
            </span>

            <strong>
              ₹
              {calculations.finalAmount.toFixed(
                2
              )}
            </strong>
          </div>

          <div className="card-warning">
            <span>
              Remaining Amount
            </span>

            <strong>
              ₹
              {calculations.remainingAmount.toFixed(
                2
              )}
            </strong>
          </div>
        </div>
     

      {/* DETAILS */}

      
          <div className="input-felid">
            <label>
              Admission Date
            </label>

            <input
              type="date"
              name="admission_date"
              value={
                form.admission_date
              }
              onChange={
                handleChange
              }
            />
          </div>

          <div className="input-felid">
            <label>
              Referral By
            </label>

            <input
              type="text"
              name="referral_source"
              value={
                form.referral_source
              }
              onChange={
                handleChange
              }
              placeholder="Enter referral"
            />
          </div>

          <div className="input-felid">
            <label>
              Status
            </label>

            <select
              name="status"
              value={
                form.status
              }
              onChange={
                handleChange
              }
            >
              <option value="Active">
                Active
              </option>

              <option value="Completed">
                Completed
              </option>

              <option value="Dropped">
                Dropped
              </option>
            </select>
          </div>

          <div className="input-felid admission-form-full">
            <label>
              Remark
            </label>

            <textarea
              name="remark"
              value={
                form.remark
              }
              onChange={
                handleChange
              }
              rows="4"
              placeholder="Add admission remark"
            />
          </div>
          </div>
      
    

      
      </div>
      <div className="admission-form-actions">
        <button
          type="submit"
          className="themebtn"
          disabled={submitting}
        >
          {submitting
            ? "Saving..."
            : submitLabel}
        </button>
      </div>
    </form>
    
  );
};

export default AdmissionForm;