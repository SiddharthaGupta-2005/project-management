import jwt from "jsonwebtoken";
import mongoose from "mongoose";
import { User } from "../models/user.models.js";
import { ProjectMember } from "../models/projectmember.models.js";
import { ApiError } from "../utils/api-error.js";
import { asyncHandler } from "../utils/async-handler.js";

const extractBearerToken = (req) => {
  const authHeader = req.header("Authorization");
  if (!authHeader || typeof authHeader !== "string") {
    return undefined;
  }
  const match = authHeader.match(/^Bearer\s+(\S+)$/);
  return match ? match[1] : undefined;
};

const verifyAccessTokenPayload = (token) =>
  jwt.verify(token, process.env.ACCESS_TOKEN_SECRET, {
    algorithms: ["HS256"],
    issuer: process.env.JWT_ISSUER || "project-camp-api",
    audience: process.env.JWT_AUDIENCE || "project-camp-client",
  });

const isRevokedOrInvalidUserSession = (decodedToken, user) => {
  if (!user) return true;
  if (decodedToken?.tokenType !== "access") return true;
  if (typeof decodedToken?.tokenVersion !== "number") return true;
  if (decodedToken.tokenVersion !== (user.tokenVersion ?? 0)) return true;

  if (
    user.passwordChangedAt &&
    typeof decodedToken.iat === "number" &&
    Math.floor(new Date(user.passwordChangedAt).getTime() / 1000) >
      decodedToken.iat
  ) {
    return true;
  }

  return false;
};

export const verifyJWT = asyncHandler(async (req, _, next) => {
  const token = req.cookies?.accessToken || extractBearerToken(req);

  if (!token) {
    throw new ApiError(401, "Unauthorized request");
  }

  try {
    const decodedToken = verifyAccessTokenPayload(token);

    if (
      typeof decodedToken?._id !== "string" ||
      !mongoose.Types.ObjectId.isValid(decodedToken._id)
    ) {
      throw new ApiError(401, "Invalid access token");
    }

    const user = await User.findById(decodedToken._id)
      .select(
        "-password -refreshToken -emailVerificationToken -emailVerificationExpiry -forgotPasswordToken -forgotPasswordExpiry"
      )
      .lean();

    if (isRevokedOrInvalidUserSession(decodedToken, user)) {
      throw new ApiError(401, "Invalid access token");
    }

    req.user = user;
    next();
  } catch (error) {
    if (error instanceof ApiError) {
      throw error;
    }
    throw new ApiError(401, "Invalid access token");
  }
});

export const optionalVerifyJWT = asyncHandler(async (req, _, next) => {
  const token = req.cookies?.accessToken || extractBearerToken(req);

  if (!token) {
    return next();
  }

  try {
    const decodedToken = verifyAccessTokenPayload(token);

    if (
      typeof decodedToken?._id === "string" &&
      mongoose.Types.ObjectId.isValid(decodedToken._id)
    ) {
      const user = await User.findById(decodedToken._id)
        .select(
          "-password -refreshToken -emailVerificationToken -emailVerificationExpiry -forgotPasswordToken -forgotPasswordExpiry"
        )
        .lean();

      if (!isRevokedOrInvalidUserSession(decodedToken, user)) {
        req.user = user;
      }
    }
  } catch {
    // Ignore invalid/expired optional auth tokens and let controller fallback handle it
  }

  next();
});

export const validateProjectPermission = (roles = []) =>
  asyncHandler(async (req, _, next) => {
    const { projectId } = req.params;

    if (!projectId || !mongoose.Types.ObjectId.isValid(projectId)) {
      throw new ApiError(400, "Invalid or missing project ID");
    }

    const projectMember = await ProjectMember.findOne({
      project: new mongoose.Types.ObjectId(projectId),
      user: new mongoose.Types.ObjectId(req.user._id),
    });

    if (!projectMember) {
      throw new ApiError(404, "Project not found or you are not a member");
    }

    const givenRole = projectMember.role;
    req.user.role = givenRole;

    if (!roles.includes(givenRole)) {
      throw new ApiError(
        403,
        "You do not have permission to perform this action"
      );
    }

    next();
  });
