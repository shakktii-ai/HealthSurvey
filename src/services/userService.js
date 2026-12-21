import { connectToDatabase } from "@/lib/mongodb";
import User from "@/models/User";
import { hashPassword, invalidateSessionUserCache } from "@/lib/auth";
import { logAudit } from "@/lib/audit";

const VALID_ROLES = ["superadmin", "field_worker", "donor"];

/**
 * Service to manage users, roles, and status changes for Superadmin operations.
 */

export async function listUsers() {
  await connectToDatabase();
  const users = await User.find()
    .sort({ createdAt: -1 })
    .select("-password -resetPasswordToken -resetPasswordExpires");

  return users.map((u) => u.toSafeObject());
}

export async function createUser({ name, email, password, role, status = "active" }) {
  if (!name || !email || !password) {
    return {
      success: false,
      error: "Name, email, and password are required",
      status: 400,
    };
  }

  const validRoles = VALID_ROLES;
  if (role && !validRoles.includes(role)) {
    return {
      success: false,
      error: `Invalid role. Must be one of: ${validRoles.join(", ")}`,
      status: 400,
    };
  }

  const normalizedEmail = email.trim().toLowerCase();

  await connectToDatabase();

  const existing = await User.findOne({ email: normalizedEmail });
  if (existing) {
    return {
      success: false,
      error: "A user with this email already exists",
      status: 409,
    };
  }

  const hashedPassword = await hashPassword(password);

  const newUser = await User.create({
    name: name.trim(),
    email: normalizedEmail,
    password: hashedPassword,
    role: role || "field_worker",
    status: status || "active",
  });

  return {
    success: true,
    user: newUser.toSafeObject(),
    status: 201,
  };
}

export async function toggleUserStatus(userId, newStatus, requestingUserId) {
  if (userId === requestingUserId) {
    return {
      success: false,
      error: "You cannot change your own account status",
      status: 400,
    };
  }

  if (!["active", "inactive"].includes(newStatus)) {
    return {
      success: false,
      error: "Status must be either 'active' or 'inactive'",
      status: 400,
    };
  }

  await connectToDatabase();
  const user = await User.findById(userId);
  if (!user) {
    return {
      success: false,
      error: "User not found",
      status: 404,
    };
  }

  const previousStatus = user.status;
  user.status = newStatus;
  await user.save();
  invalidateSessionUserCache(userId);

  if (requestingUserId) {
    await logAudit({
      actor: { id: requestingUserId },
      entityType: "User",
      entityId: user._id,
      action: "STATUS_CHANGE",
      before: { email: user.email, status: previousStatus },
      after: { email: user.email, status: newStatus },
    });
  }

  return {
    success: true,
    user: user.toSafeObject(),
    status: 200,
  };
}

/**
 * Updates any user's role (superadmin, field_worker, or donor),
 * guarding against removing the last active Superadmin.
 */
export async function updateUserRole(userId, newRole, actor) {
  if (!VALID_ROLES.includes(newRole)) {
    return {
      success: false,
      error: `Invalid role. Must be one of: ${VALID_ROLES.join(", ")}`,
      status: 400,
    };
  }

  await connectToDatabase();
  const user = await User.findById(userId);
  if (!user) {
    return {
      success: false,
      error: "User not found",
      status: 404,
    };
  }

  const previousRole = user.role;
  if (previousRole === newRole) {
    return {
      success: true,
      user: user.toSafeObject(),
      status: 200,
    };
  }

  // Prevent locking the platform out of any active Superadmin
  if (previousRole === "superadmin" && newRole !== "superadmin" && user.status === "active") {
    const otherActiveSuperadmins = await User.countDocuments({
      role: "superadmin",
      status: "active",
      _id: { $ne: user._id },
    });
    if (otherActiveSuperadmins === 0) {
      return {
        success: false,
        error: "Cannot change role of the last active Superadmin. Promote another user to Superadmin first.",
        status: 400,
      };
    }
  }

  user.role = newRole;
  await user.save();
  invalidateSessionUserCache(userId);

  if (actor) {
    await logAudit({
      actor,
      entityType: "User",
      entityId: user._id,
      action: "UPDATE",
      before: { email: user.email, role: previousRole },
      after: { email: user.email, role: newRole },
    });
  }

  return {
    success: true,
    user: user.toSafeObject(),
    status: 200,
  };
}
