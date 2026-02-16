import mongoose, { type Model, type Types, type HydratedDocument } from "mongoose";
import bcrypt from "bcryptjs";

export interface IUser {
  firstName: string;
  lastName: string;
  username: string;
  email: string;
  emailVerifiedAt: Date | null;
  password: string;
  profilePhoto: string | null;
  roles: Types.ObjectId[];
  isActive: boolean;
  contactNo: string | null;
  lastLoginIp: string | null;
  lastLoginDate: Date | null;
  refreshToken: string | null;
  failedLoginAttempts: number;
  lockedUntil: Date | null;
  deletedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface IUserMethods {
  comparePassword(candidatePassword: string): Promise<boolean>;
}

export interface IUserVirtuals {
  fullName: string;
}

export type UserDocument = HydratedDocument<IUser, IUserMethods & IUserVirtuals>;

type UserModel = Model<IUser, object, IUserMethods, IUserVirtuals>;

const userSchema = new mongoose.Schema<IUser, UserModel, IUserMethods, object, IUserVirtuals>(
  {
    firstName: { type: String, required: true, trim: true },
    lastName: { type: String, required: true, trim: true },
    username: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      lowercase: true,
    },
    email: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      lowercase: true,
    },
    emailVerifiedAt: { type: Date, default: null },
    password: {
      type: String,
      required: true,
      minlength: 8,
      select: false,
    },
    profilePhoto: { type: String, default: null },
    roles: [{ type: mongoose.Schema.Types.ObjectId, ref: "Role" }],
    isActive: { type: Boolean, default: true },
    contactNo: { type: String, trim: true, default: null },
    lastLoginIp: { type: String, default: null },
    lastLoginDate: { type: Date, default: null },
    refreshToken: { type: String, select: false, default: null },
    failedLoginAttempts: { type: Number, default: 0 },
    lockedUntil: { type: Date, default: null },
    deletedAt: { type: Date, default: null },
  },
  {
    timestamps: true,
    toJSON: {
      virtuals: true,
      transform(_doc: unknown, ret: Record<string, unknown>) {
        ret.id = ret._id;
        delete ret._id;
        delete ret.__v;
        delete ret.password;
        delete ret.refreshToken;
        delete ret.failedLoginAttempts;
        delete ret.lockedUntil;
        return ret;
      },
    },
  },
);

// Virtual: fullName
userSchema.virtual("fullName").get(function () {
  return `${this.firstName} ${this.lastName}`.trim();
});

// Indexes
userSchema.index({ deletedAt: 1 });
userSchema.index({ email: 1 });
userSchema.index({ username: 1 });
userSchema.index({ roles: 1 });

// Pre-save: hash password if modified
userSchema.pre("save", async function (next) {
  if (!this.isModified("password")) return next();
  this.password = await bcrypt.hash(this.password, 12);
  next();
});

// Instance method: compare password
userSchema.methods.comparePassword = async function (candidatePassword: string): Promise<boolean> {
  return bcrypt.compare(candidatePassword, this.password);
};

// Query middleware: exclude soft-deleted by default
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- Mongoose regex pre hooks don't expose getOptions() in types
userSchema.pre(/^find/, function (this: any, next) {
  if (this.getOptions().includeSoftDeleted) return next();
  this.where({ deletedAt: null });
  next();
});

const User = mongoose.model<IUser, UserModel>("User", userSchema);
export default User;
