import mongoose from "mongoose";

const teacherNoteSchema = new mongoose.Schema(
  {
    teacherId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Teacher",
      required: true,
      index: true,
    },

    note: [
      {
        noteCreateId: {
          type: mongoose.Schema.Types.ObjectId,
          default: () => new mongoose.Types.ObjectId(),
        },

        userId: {
          type: mongoose.Schema.Types.ObjectId,
          ref: "User",
          required: true,
        },

        name: {
          type: String,
          required: true,
          trim: true,
        },

        type: {
          type: String,
          enum: ["note", "complaint", "bonus"],
          default: "note",
        },

        penaltyPoints: {
          type: Number,
          default: 0,
          min: 0,
          max: 100,
        },

        bonusPoints: {
          type: Number,
          default: 0,
          min: 0,
          max: 100,
        },

        createdAt: {
          type: Date,
          default: Date.now,
        },
      },
    ],
  },
  {
    timestamps: true,
  }
);

if (process.env.NODE_ENV !== "production" && mongoose.models.TeacherNote) {
  mongoose.deleteModel("TeacherNote");
}

const TeacherNote =
  mongoose.models.TeacherNote ||
  mongoose.model("TeacherNote", teacherNoteSchema);

export default TeacherNote;
