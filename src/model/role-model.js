import mongoose, { Schema } from "mongoose";

const roleSchema = new Schema(
  {
    name: { type: String, required: true, trim: true, unique: true },
    description: { type: String, trim: true, default: "" },
    usersCount: { type: Number, default: 0 },
    permissions: [{ type: String }],
    status: { type: String, enum: ["active", "inactive"], default: "active" },
    // The role this one reports to on the Workflow chart; empty means it reports straight to the CEO
    reportsTo: { type: Schema.Types.ObjectId, ref: "Role", default: null, index: true },
  },
  {
    timestamps: true,
    versionKey: false,
  }
);

// Hot reload cleanup for dev environment, so schema changes apply without a restart
if (process.env.NODE_ENV !== "production" && mongoose.models.Role) {
  mongoose.deleteModel("Role");
}

export const RoleModel = mongoose.models.Role ?? mongoose.model("Role", roleSchema);
