import { dbConnect } from "@/service/mongo";
import mongoose from "mongoose";
import { OPEN_SESSION_DAYS, weeklySlotsOf } from "@/lib/teacher-slot-shared";
import { buildDashboardStats } from "@/lib/student-dashboard-shared";

// Helper to get Models safely
const getModels = async () => {
  await dbConnect();
  
  if (!mongoose.models.Student) await import("@/model/student-model");
  if (!mongoose.models.Course) await import("@/model/course-model");
  if (!mongoose.models.Enrollment) await import("@/model/enrollment-model");
  if (!mongoose.models.Assessment) await import("@/model/assessment-model");
  if (!mongoose.models.Submission) await import("@/model/submission-model");
  if (!mongoose.models.SupportTicket) await import("@/model/support-ticket-model");
  if (!mongoose.models.Schedule) await import("@/model/schedule-model");
  if (!mongoose.models.Payment) await import("@/model/payment-model");
  if (!mongoose.models.ClassSession) await import("@/model/class-model");
  // Class sessions and schedules populate their teacher, so the model must be registered even when this student has none assigned
  if (!mongoose.models.Teacher) await import("@/model/teacher-model");

  return {
    Student: mongoose.models.Student,
    Course: mongoose.models.Course,
    Enrollment: mongoose.models.Enrollment,
    Assessment: mongoose.models.Assessment,
    Submission: mongoose.models.Submission,
    SupportTicket: mongoose.models.SupportTicket,
    Schedule: mongoose.models.Schedule,
    Payment: mongoose.models.Payment,
    ClassSession: mongoose.models.ClassSession,
  };
};

export async function getStudentDashboardStats(studentId) {
  try {
    const { Student, Payment } = await getModels();

    // The class data the Classes page uses (courses, completed classes, live and scheduled sessions, the weekly routine),
    // so the dashboard and the Classes page can never disagree. Only the fee fields and the latest payments are extra.
    const [classesData, studentDoc, payments] = await Promise.all([
      getStudentClasses(studentId),
      Student.findById(studentId).select("monthlyFee monthlyDue").lean(),
      Payment.find({ student: studentId, status: { $in: ["pending", "completed"] } })
        .select("amount status type month paidAt createdAt")
        .sort({ createdAt: -1 })
        .limit(20)
        .lean(),
    ]);

    // getStudentClasses reports its own failure with empty lists; showing those as "no classes" would be a lie
    if (!classesData.success) {
      return { success: false, message: classesData.message || "Could not load your classes" };
    }

    return {
      success: true,
      stats: buildDashboardStats({
        classes: classesData.classes,
        history: classesData.history,
        activeSessions: classesData.activeSessions,
        weeklySchedule: classesData.weeklySchedule,
        student: studentDoc,
        payments,
      }),
    };
  } catch (error) {
    console.error("Student Stats Error:", error);
    return { success: false, message: error.message };
  }
}

export async function getStudentClasses(studentId) {
  try {
    const { Student, Course, Enrollment, ClassSession, Schedule } = await getModels();
    
    // 1. Fetch direct Enrollments
    const enrollments = await Enrollment.find({ student: studentId })
      .populate('course')
      .sort({ createdAt: -1 })
      .lean();
      
    // Format classes from enrollments
    const classes = (enrollments || [])
      .filter(e => e.course)
      .map(e => ({
        ...e.course,
        enrollmentId: e._id,
        progress: e.progress || 0,
        enrollmentStatus: e.status || "active"
      }));

    // Helper to check if a course is already registered in the classes list
    const isCourseAlreadyListed = (courseIdOrDoc, courseTitle) => {
      const targetId = courseIdOrDoc?._id ? courseIdOrDoc._id.toString() : (courseIdOrDoc ? courseIdOrDoc.toString() : "");
      const targetTitle = (courseTitle || courseIdOrDoc?.title || "").trim().toLowerCase();

      return classes.some(c => {
        const cId = c._id ? c._id.toString() : "";
        const cTitle = (c.title || "").trim().toLowerCase();
        return (targetId && cId && targetId === cId) || (targetTitle && cTitle && targetTitle === cTitle);
      });
    };

    // 2. Also check Student profile course & Schedule courses
    const studentDoc = await Student.findById(studentId).lean();
    let assignedTeacher = null;
    if (studentDoc?.teacherId) {
      try {
        const { TeacherModel } = await import("@/model/teacher-model");
        assignedTeacher = await TeacherModel.findById(studentDoc.teacherId).select("fullName email avatar").lean();
      } catch {}
    }

    if (studentDoc?.course && !isCourseAlreadyListed(studentDoc.course)) {
      const courseVal = studentDoc.course;
      let courseDoc = null;
      try {
        if (mongoose.isValidObjectId(courseVal)) {
          courseDoc = await Course.findById(courseVal).lean();
        } else {
          courseDoc = await Course.findOne({ title: courseVal }).lean();
        }
      } catch {}

      if (courseDoc && !isCourseAlreadyListed(courseDoc._id, courseDoc.title)) {
        classes.push({
          ...courseDoc,
          instructor: assignedTeacher,
          progress: 0,
          enrollmentStatus: "active"
        });
      } else if (typeof courseVal === "string" && courseVal.trim() && !isCourseAlreadyListed(null, courseVal)) {
        classes.push({
          _id: `course_profile_${studentDoc._id}`,
          title: courseVal,
          category: "Islamic Studies",
          level: "Standard",
          instructor: assignedTeacher || { fullName: "FAJR Teacher" },
          progress: 0,
          enrollmentStatus: "active",
          createdAt: studentDoc.createdAt || new Date(),
          updatedAt: studentDoc.updatedAt || new Date()
        });
      }
    }

    // 3. Check Schedule for any additional courses & teacher info
    const schedules = await Schedule.find({ student: studentId, isActive: true })
      .populate('course')
      .populate('teacher', 'fullName email avatar meetLink')
      .lean();

    (schedules || []).forEach(s => {
      if (s.course) {
        const cTitle = typeof s.course === "object" ? s.course.title : s.course;
        const cId = typeof s.course === "object" && s.course._id ? s.course._id.toString() : "";
        if (!isCourseAlreadyListed(cId, cTitle)) {
          classes.push({
            ...(typeof s.course === "object" ? s.course : { _id: `sch_${s._id}`, title: s.course }),
            instructor: s.teacher || assignedTeacher,
            progress: 0,
            enrollmentStatus: "active"
          });
        }
      }
    });

    // 4. Fetch class history (completed sessions)
    const history = await ClassSession.find({ student: studentId, status: "completed" })
      .populate('course', 'title level category')
      .populate('teacher', 'fullName avatar')
      .sort({ endedAt: -1, createdAt: -1 })
      .lean();

    // 5. Class sessions that are happening or about to. A session has a weekday and a time but no date, so a
    // "scheduled" one the teacher created over a week ago and never started is stale, not upcoming (live data: 51 of
    // the 60 scheduled sessions were), and is left out. A paused class is still the student's class right now.
    const staleBefore = new Date(Date.now() - OPEN_SESSION_DAYS * 24 * 60 * 60 * 1000);
    const activeSessions = await ClassSession.find({
      student: studentId,
      isActive: { $ne: false },
      $or: [
        { status: { $in: ["in-progress", "paused"] } },
        { status: "scheduled", createdAt: { $gte: staleBefore } }
      ]
    })
      .select("classId course teacher classType dayOfWeek startTime endTime duration status startedAt meetLink createdAt updatedAt")
      .populate('course', 'title level category')
      .populate('teacher', 'fullName avatar')
      .sort({ startTime: 1 })
      .lean();

    // The student's weekly routine, always: when each class runs, from the active weekly schedules. A schedule that has
    // ended is left out; one that has not started yet carries its start date.
    const nowMs = Date.now();
    const weeklySchedule = (schedules || []).flatMap(sch => {
      if (sch.effectiveTo && new Date(sch.effectiveTo).getTime() < nowMs) return [];
      const startsOn = sch.effectiveFrom && new Date(sch.effectiveFrom).getTime() > nowMs ? new Date(sch.effectiveFrom).toISOString() : null;
      const course = sch.course && typeof sch.course === "object" ? sch.course : null;
      return weeklySlotsOf(sch).map(slot => ({
        id: `${sch._id}:${slot.day}`,
        courseId: course?._id ? course._id.toString() : null,
        courseTitle: course?.title || (typeof sch.course === "string" ? sch.course : "Class"),
        teacherName: sch.teacher?.fullName || assignedTeacher?.fullName || "",
        meetLink: sch.teacher?.meetLink || null,
        day: slot.day,
        startMins: slot.startMins,
        endMins: slot.endMins,
        startsOn
      }));
    });

    // 6. Fallback: Only if student has zero enrolled courses, check current active/upcoming sessions
    // Note: Completed sessions from history must NEVER be pushed into active Enrolled Courses.
    if (classes.length === 0 && activeSessions.length > 0) {
      activeSessions.forEach(sess => {
        if (sess.course) {
          const courseTitle = typeof sess.course === "object" ? sess.course.title : sess.course;
          const courseId = typeof sess.course === "object" && sess.course._id ? sess.course._id.toString() : "";
          if (!isCourseAlreadyListed(courseId, courseTitle) && courseTitle) {
            classes.push({
              _id: courseId || `session_course_${sess._id}`,
              title: courseTitle,
              category: (typeof sess.course === "object" && sess.course.category) || "Islamic Studies",
              level: (typeof sess.course === "object" && sess.course.level) || "All Levels",
              instructor: (typeof sess.course === "object" && sess.course.instructor) || sess.teacher || assignedTeacher,
              progress: 0,
              enrollmentStatus: "active",
              createdAt: sess.createdAt || new Date(),
              updatedAt: sess.updatedAt || new Date()
            });
          }
        }
      });
    }

    // 7. Compute dynamic progress for each course based on completed class sessions & curriculum progression
    classes.forEach(c => {
      const cId = c._id ? c._id.toString() : "";
      const cTitle = c.title || "";

      // Count completed sessions for this specific course
      const completedForCourse = history.filter(h => {
        const hId = h.course?._id ? h.course._id.toString() : (h.course?.toString() || "");
        const hTitle = h.course?.title || (typeof h.course === "string" ? h.course : "");
        return (
          (cId && hId && cId === hId) ||
          (cTitle && hTitle && cTitle.toLowerCase() === hTitle.toLowerCase())
        );
      }).length;

      // If explicit enrollment progress > 0, use it; otherwise compute based on completed sessions
      if (typeof c.progress === "number" && c.progress > 0) {
        c.progress = Math.min(100, c.progress);
      } else if (completedForCourse > 0) {
        // Milestone formula: 12 sessions per term (1 session = ~8-10%, 2 sessions = ~17-20%, 12+ sessions = 100%)
        c.progress = Math.min(100, Math.round((completedForCourse / 10) * 100));
      } else {
        c.progress = 0;
      }
    });

    // Who the history belongs to, for the header of the monthly lesson summary PDF
    const student = studentDoc ? { fullName: studentDoc.fullName, studentId: studentDoc.studentId } : null;

    return { success: true, classes, history, activeSessions, weeklySchedule, student };
  } catch (error) {
    console.error("getStudentClasses error:", error);
    return { success: false, message: error.message, classes: [], history: [], activeSessions: [], weeklySchedule: [], student: null };
  }
}

export async function getStudentSchedule(studentId) {
  try {
    const { Schedule } = await getModels();
    const schedule = await Schedule.findOne({ student: studentId })
      .populate('course', 'title')
      .populate('teacher', 'fullName email')
      .lean();
      
    return { success: true, schedule };
  } catch (error) {
    return { success: false, message: error.message };
  }
}

export async function getStudentAssignments(studentId) {
  try {
    const { Enrollment, Assessment, Submission } = await getModels();
    const enrollments = await Enrollment.find({ student: studentId }).lean();
    const courseIds = enrollments.map(e => e.course);
    
    const assessments = await Assessment.find({ course: { $in: courseIds } })
      .populate('course', 'title')
      .sort({ dueDate: 1 })
      .lean();
      
    const submissions = await Submission.find({ student: studentId }).lean();
    
    // Map submissions onto assessments for the student's view
    const formatted = assessments.map(a => {
      const sub = submissions.find(s => s.assessment.toString() === a._id.toString());
      return {
        ...a,
        submission: sub || null,
        isSubmitted: !!sub,
      };
    });
      
    return { success: true, assignments: formatted };
  } catch (error) {
    return { success: false, message: error.message };
  }
}

export async function getStudentGrades(studentId) {
  try {
    const { Submission } = await getModels();
    const submissions = await Submission.find({ student: studentId, status: "graded" })
      .populate({
        path: 'assessment',
        populate: { path: 'course', select: 'title' }
      })
      .populate('gradedBy', 'fullName')
      .sort({ gradedAt: -1 })
      .lean();
      
    return { success: true, grades: submissions };
  } catch (error) {
    return { success: false, message: error.message };
  }
}

export async function submitAssignment(studentId, assessmentId, content) {
  try {
    const { Submission, Assessment } = await getModels();
    
    // Ensure not already submitted
    const existing = await Submission.findOne({ student: studentId, assessment: assessmentId });
    if (existing) {
      return { success: false, message: "Already submitted." };
    }
    
    const assessment = await Assessment.findById(assessmentId);
    if (!assessment) return { success: false, message: "Assessment not found." };
    
    const isLate = new Date() > new Date(assessment.dueDate);

    const submission = new Submission({
      student: studentId,
      assessment: assessmentId,
      content,
      status: "submitted",
      isLate
    });
    
    await submission.save();
    
    // Increment submission count on assessment
    await Assessment.findByIdAndUpdate(assessmentId, { $inc: { submissionsCount: 1 } });
    
    return { success: true, submission };
  } catch (error) {
    return { success: false, message: error.message };
  }
}

export async function updateStudentProfile(studentId, data) {
  try {
    const { Student } = await getModels();
    const updated = await Student.findByIdAndUpdate(
      studentId,
      { $set: data },
      { new: true }
    ).select('-password');
    return { success: true, student: updated };
  } catch (error) {
    return { success: false, message: error.message };
  }
}
