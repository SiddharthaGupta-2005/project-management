import bcrypt from "bcryptjs";
import crypto from "crypto";
import jwt from "jsonwebtoken";
import mongoose from "mongoose";
import { User } from "../models/user.models.js";
import { ApiError } from "../utils/api-error.js";
import { ApiResponse } from "../utils/api-response.js";
import { asyncHandler } from "../utils/async-handler.js";
import { USER_TEMPORARY_TOKEN_EXPIRY } from "../utils/constants.js";
import { EMAIL_JOB_TYPES, enqueueEmailJob } from "../queues/email.queue.js";

const ALLOWED_SAME_SITE = new Set(["lax", "strict", "none"]);
const DUMMY_BCRYPT_HASH =
  "$2a$10$N9qo8uLOickgx2ZMRZoMyeIjZAgcfl7p92ldGxad68LJZdL17lhWy";
const RESEND_COOLDOWN_MS = 60 * 1000;
const DEFAULT_ACCESS_COOKIE_MAX_AGE_MS = 24 * 60 * 60 * 1000;
const DEFAULT_REFRESH_COOKIE_MAX_AGE_MS = 10 * 24 * 60 * 60 * 1000;
const DURATION_UNITS_MS = {
  ms: 1,
  s: 1000,
  m: 60 * 1000,
  h: 60 * 60 * 1000,
  d: 24 * 60 * 60 * 1000,
  w: 7 * 24 * 60 * 60 * 1000,
};

const parseDurationToMs = (value, fallbackMs) => {
  if (typeof value === "number" && Number.isFinite(value) && value > 0) {
    return value * 1000;
  }
  if (typeof value !== "string") {
    return fallbackMs;
  }
  const trimmed = value.trim();
  if (!trimmed) {
    return fallbackMs;
  }
  if (/^\d+$/.test(trimmed)) {
    const seconds = Number(trimmed);
    return seconds > 0 ? seconds * 1000 : fallbackMs;
  }
  const match = trimmed.match(/^(\d+(?:\.\d+)?)\s*(ms|s|m|h|d|w)$/i);
  if (!match) {
    return fallbackMs;
  }
  const amount = Number(match[1]);
  const unitMs = DURATION_UNITS_MS[match[2].toLowerCase()];
  if (!Number.isFinite(amount) || amount <= 0 || !unitMs) {
    return fallbackMs;
  }
  return Math.floor(amount * unitMs);
};

const isWithinTokenCooldown = (expiryValue) => {
  if (!expiryValue) {
    return false;
  }
  const expiryMs = new Date(expiryValue).getTime();
  const issuedAtMs = expiryMs - USER_TEMPORARY_TOKEN_EXPIRY;
  const now = Date.now();
  return (
    Number.isFinite(issuedAtMs) &&
    now >= issuedAtMs &&
    now - issuedAtMs < RESEND_COOLDOWN_MS
  );
};
const getJwtVerifyOptions = () => ({
  algorithms: ["HS256"],
  issuer: process.env.JWT_ISSUER || "project-camp-api",
  audience: process.env.JWT_AUDIENCE || "project-camp-client",
});

const hashToken = (token) =>
  crypto.createHash("sha256").update(token).digest("hex");

const isValidRefreshTokenHash = (incomingToken, storedHash) => {
  if (
    typeof incomingToken !== "string" ||
    !incomingToken ||
    typeof storedHash !== "string" ||
    !/^[a-f0-9]{64}$/i.test(storedHash)
  ) {
    return false;
  }

  const incomingHash = hashToken(incomingToken);
  const incomingBuf = Buffer.from(incomingHash, "hex");
  const storedBuf = Buffer.from(storedHash, "hex");

  if (incomingBuf.length !== storedBuf.length) {
    return false;
  }

  return crypto.timingSafeEqual(incomingBuf, storedBuf);
};

const generateAccessAndRefreshTokens = async (userId) => {
  try {
    const user = await User.findById(userId);
    const accessToken = user.generateAccessToken();
    const refreshToken = user.generateRefreshToken();

    user.refreshToken = hashToken(refreshToken);
    await user.save({ validateBeforeSave: false });

    return { accessToken, refreshToken };
  } catch (error) {
    throw new ApiError(
      500,
      "Something went wrong while generating access and refresh tokens"
    );
  }
};

const getCookieOptions = ({ isRefresh = false, maxAge } = {}) => {
  const rawSameSite = (process.env.COOKIE_SAME_SITE || "lax")
    .trim()
    .toLowerCase();
  const sameSite = ALLOWED_SAME_SITE.has(rawSameSite) ? rawSameSite : "lax";
  const isProduction = process.env.NODE_ENV === "production";
  const secure =
    sameSite === "none" || isProduction
      ? true
      : process.env.COOKIE_SECURE === "true";

  const options = {
    httpOnly: true,
    secure,
    sameSite,
    path: isRefresh ? "/api/v1/auth" : "/",
  };

  if (maxAge !== undefined) {
    options.maxAge = maxAge;
  }

  const domain = process.env.COOKIE_DOMAIN?.trim();
  if (domain) {
    options.domain = domain;
  }

  return options;
};

const getTrustedRedirectBaseUrl = (envVarName, defaultPath) => {
  const configured = process.env[envVarName]?.trim();
  if (configured) {
    let parsed;
    try {
      parsed = new URL(configured);
    } catch {
      throw new ApiError(500, `${envVarName} must be a valid HTTP(S) URL`);
    }
    if (!["http:", "https:"].includes(parsed.protocol)) {
      throw new ApiError(500, `${envVarName} must use http or https protocol`);
    }
    return configured.replace(/\/+$/, "");
  }

  if (process.env.NODE_ENV === "production") {
    throw new ApiError(500, `${envVarName} must be configured in production`);
  }

  const publicAppUrl = process.env.APP_PUBLIC_URL?.trim();
  if (publicAppUrl && /^https?:\/\//i.test(publicAppUrl)) {
    return `${publicAppUrl.replace(/\/+$/, "")}${defaultPath}`;
  }

  const primaryCorsOrigin = (process.env.CORS_ORIGIN || "")
    .split(",")
    .map((origin) => origin.trim())
    .find((origin) => /^https?:\/\//i.test(origin));
  if (primaryCorsOrigin) {
    return `${primaryCorsOrigin.replace(/\/+$/, "")}${defaultPath}`;
  }

  return `http://localhost:${process.env.PORT || 8000}/api/v1/auth${defaultPath}`;
};

const registerUser = asyncHandler(async (req, res) => {
  const { email, username, password, fullName } = req.body;

  const existedUser = await User.findOne({
    $or: [{ username: username.toLowerCase() }, { email: email.toLowerCase() }],
  });

  if (existedUser) {
    throw new ApiError(409, "User with email or username already exists");
  }

  const verificationBaseUrl = getTrustedRedirectBaseUrl(
    "EMAIL_VERIFICATION_REDIRECT_URL",
    "/verify-email"
  );

  let user;
  try {
    user = await User.create({
      email,
      password,
      username,
      fullName,
      isEmailVerified: false,
    });
  } catch (error) {
    if (error?.code === 11000) {
      throw new ApiError(409, "User with email or username already exists");
    }
    throw error;
  }

  const { unHashedToken, hashedToken, tokenExpiry } =
    user.generateTemporaryToken();

  user.emailVerificationToken = hashedToken;
  user.emailVerificationExpiry = tokenExpiry;
  await user.save({ validateBeforeSave: false });

  try {
    await enqueueEmailJob({
      type: EMAIL_JOB_TYPES.EMAIL_VERIFICATION,
      email: user.email,
      subject: "Please verify your email",
      username: user.username,
      verificationUrl: `${verificationBaseUrl}/${unHashedToken}`,
    });
  } catch {
    await User.findByIdAndDelete(user._id).catch(() => {});
    throw new ApiError(
      503,
      "Unable to send verification email. Please try again."
    );
  }

  const createdUser = await User.findById(user._id).select(
    "-password -refreshToken -emailVerificationToken -emailVerificationExpiry -forgotPasswordToken -forgotPasswordExpiry"
  );

  if (!createdUser) {
    throw new ApiError(500, "Something went wrong while registering the user");
  }

  return res
    .status(201)
    .json(
      new ApiResponse(
        201,
        { user: createdUser },
        "User registered successfully and verification email has been sent."
      )
    );
});

const loginUser = asyncHandler(async (req, res) => {
  const { email, username, password } = req.body;

  if (
    (email !== undefined && typeof email !== "string") ||
    (username !== undefined && typeof username !== "string") ||
    typeof password !== "string" ||
    !password
  ) {
    throw new ApiError(
      400,
      "Email, username, and password must be valid strings"
    );
  }

  const normalizedEmail = email?.trim().toLowerCase();
  const normalizedUsername = username?.trim().toLowerCase();

  if (!normalizedUsername && !normalizedEmail) {
    throw new ApiError(400, "Username or email is required");
  }

  const query = [];
  if (normalizedUsername) query.push({ username: normalizedUsername });
  if (normalizedEmail) query.push({ email: normalizedEmail });

  const user = await User.findOne({ $or: query });

  if (!user) {
    await bcrypt.compare(password, DUMMY_BCRYPT_HASH);
    throw new ApiError(401, "Invalid user credentials");
  }

  const isPasswordValid = await user.isPasswordCorrect(password);
  if (!isPasswordValid) {
    throw new ApiError(401, "Invalid user credentials");
  }

  if (!user.isEmailVerified) {
    throw new ApiError(
      403,
      "Please verify your email address before signing in. You can request a new verification email via /api/v1/auth/resend-email-verification."
    );
  }

  const { accessToken, refreshToken } = await generateAccessAndRefreshTokens(
    user._id
  );

  const loggedInUser = await User.findById(user._id).select(
    "-password -refreshToken -emailVerificationToken -emailVerificationExpiry -forgotPasswordToken -forgotPasswordExpiry"
  );

  const accessCookieOptions = getCookieOptions({
    maxAge: parseDurationToMs(
      process.env.ACCESS_TOKEN_EXPIRY,
      DEFAULT_ACCESS_COOKIE_MAX_AGE_MS
    ),
  });
  const refreshCookieOptions = getCookieOptions({
    isRefresh: true,
    maxAge: parseDurationToMs(
      process.env.REFRESH_TOKEN_EXPIRY,
      DEFAULT_REFRESH_COOKIE_MAX_AGE_MS
    ),
  });

  return res
    .status(200)
    .cookie("accessToken", accessToken, accessCookieOptions)
    .cookie("refreshToken", refreshToken, refreshCookieOptions)
    .json(
      new ApiResponse(
        200,
        {
          user: loggedInUser,
          accessToken,
          refreshToken,
        },
        "User logged in successfully"
      )
    );
});

const logoutUser = asyncHandler(async (req, res) => {
  await User.findByIdAndUpdate(
    req.user._id,
    {
      $set: { refreshToken: "" },
      $inc: { tokenVersion: 1 },
    },
    { new: true }
  );

  const accessCookieOptions = getCookieOptions();
  const refreshCookieOptions = getCookieOptions({ isRefresh: true });

  return res
    .status(200)
    .clearCookie("accessToken", accessCookieOptions)
    .clearCookie("refreshToken", refreshCookieOptions)
    .json(new ApiResponse(200, {}, "User logged out successfully"));
});

const getCurrentUser = asyncHandler(async (req, res) => {
  return res
    .status(200)
    .json(
      new ApiResponse(200, req.user, "Current user fetched successfully")
    );
});

const verifyEmail = asyncHandler(async (req, res) => {
  const { verificationToken } = req.params;

  if (!verificationToken) {
    throw new ApiError(400, "Email verification token is missing");
  }

  const hashedToken = crypto
    .createHash("sha256")
    .update(verificationToken)
    .digest("hex");

  const user = await User.findOne({
    emailVerificationToken: hashedToken,
    emailVerificationExpiry: { $gt: Date.now() },
  });

  if (!user) {
    throw new ApiError(400, "Token is invalid or expired");
  }

  user.emailVerificationToken = undefined;
  user.emailVerificationExpiry = undefined;
  user.isEmailVerified = true;
  await user.save({ validateBeforeSave: false });

  return res
    .status(200)
    .json(
      new ApiResponse(
        200,
        { isEmailVerified: true },
        "Email verified successfully"
      )
    );
});

const resendEmailVerification = asyncHandler(async (req, res) => {
  const isAuthenticated = Boolean(req.user?._id);
  let user = null;

  if (isAuthenticated) {
    user = await User.findById(req.user._id);
  } else if (typeof req.body?.email === "string" && req.body.email.trim()) {
    user = await User.findOne({
      email: req.body.email.trim().toLowerCase(),
    });
  } else {
    throw new ApiError(401, "Unauthorized request");
  }

  if (!user) {
    if (!isAuthenticated) {
      return res
        .status(200)
        .json(
          new ApiResponse(
            200,
            {},
            "If an unverified account with that email exists, a verification email has been sent."
          )
        );
    }
    throw new ApiError(404, "User does not exist");
  }

  if (user.isEmailVerified) {
    if (!isAuthenticated) {
      return res
        .status(200)
        .json(
          new ApiResponse(
            200,
            {},
            "If an unverified account with that email exists, a verification email has been sent."
          )
        );
    }
    throw new ApiError(409, "Email is already verified");
  }

  if (isWithinTokenCooldown(user.emailVerificationExpiry)) {
    throw new ApiError(
      429,
      "Please wait before requesting another verification email"
    );
  }

  const verificationBaseUrl = getTrustedRedirectBaseUrl(
    "EMAIL_VERIFICATION_REDIRECT_URL",
    "/verify-email"
  );

  const previousVerificationToken = user.emailVerificationToken;
  const previousVerificationExpiry = user.emailVerificationExpiry;

  const { unHashedToken, hashedToken, tokenExpiry } =
    user.generateTemporaryToken();

  user.emailVerificationToken = hashedToken;
  user.emailVerificationExpiry = tokenExpiry;
  await user.save({ validateBeforeSave: false });

  try {
    await enqueueEmailJob({
      type: EMAIL_JOB_TYPES.EMAIL_VERIFICATION,
      email: user.email,
      subject: "Please verify your email",
      username: user.username,
      verificationUrl: `${verificationBaseUrl}/${unHashedToken}`,
    });
  } catch {
    user.emailVerificationToken = previousVerificationToken;
    user.emailVerificationExpiry = previousVerificationExpiry;
    await user.save({ validateBeforeSave: false }).catch(() => {});
    throw new ApiError(
      503,
      "Unable to send verification email. Please try again."
    );
  }

  return res
    .status(200)
    .json(
      new ApiResponse(
        200,
        {},
        isAuthenticated
          ? "Verification email has been resent to your inbox"
          : "If an unverified account with that email exists, a verification email has been sent."
      )
    );
});

const refreshAccessToken = asyncHandler(async (req, res) => {
  const incomingRefreshToken =
    req.cookies?.refreshToken || req.body?.refreshToken;

  if (!incomingRefreshToken || typeof incomingRefreshToken !== "string") {
    throw new ApiError(401, "Unauthorized request: refresh token missing");
  }

  try {
    const decodedToken = jwt.verify(
      incomingRefreshToken,
      process.env.REFRESH_TOKEN_SECRET,
      getJwtVerifyOptions()
    );

    if (
      decodedToken?.tokenType !== "refresh" ||
      typeof decodedToken?._id !== "string" ||
      !mongoose.Types.ObjectId.isValid(decodedToken._id) ||
      typeof decodedToken?.tokenVersion !== "number"
    ) {
      throw new ApiError(401, "Invalid refresh token");
    }

    const user = await User.findById(decodedToken._id);
    if (!user) {
      throw new ApiError(401, "Invalid refresh token");
    }

    if (!user.isEmailVerified) {
      throw new ApiError(
        403,
        "Please verify your email address before refreshing session"
      );
    }

    if (decodedToken.tokenVersion !== (user.tokenVersion ?? 0)) {
      throw new ApiError(401, "Refresh token is expired or used");
    }

    if (!isValidRefreshTokenHash(incomingRefreshToken, user.refreshToken)) {
      throw new ApiError(401, "Refresh token is expired or used");
    }

    const { accessToken, refreshToken: newRefreshToken } =
      await generateAccessAndRefreshTokens(user._id);

    const accessCookieOptions = getCookieOptions({
      maxAge: parseDurationToMs(
        process.env.ACCESS_TOKEN_EXPIRY,
        DEFAULT_ACCESS_COOKIE_MAX_AGE_MS
      ),
    });
    const refreshCookieOptions = getCookieOptions({
      isRefresh: true,
      maxAge: parseDurationToMs(
        process.env.REFRESH_TOKEN_EXPIRY,
        DEFAULT_REFRESH_COOKIE_MAX_AGE_MS
      ),
    });

    return res
      .status(200)
      .cookie("accessToken", accessToken, accessCookieOptions)
      .cookie("refreshToken", newRefreshToken, refreshCookieOptions)
      .json(
        new ApiResponse(
          200,
          { accessToken, refreshToken: newRefreshToken },
          "Access token refreshed successfully"
        )
      );
  } catch (error) {
    if (error instanceof ApiError) {
      throw error;
    }
    throw new ApiError(401, "Invalid refresh token");
  }
});

const forgotPasswordRequest = asyncHandler(async (req, res) => {
  const { email } = req.body;
  const genericResponseMessage =
    "If an account with that email exists, password reset instructions have been sent to your email.";

  const user = await User.findOne({ email: email.toLowerCase() });
  if (!user) {
    return res
      .status(200)
      .json(new ApiResponse(200, {}, genericResponseMessage));
  }

  if (isWithinTokenCooldown(user.forgotPasswordExpiry)) {
    return res
      .status(200)
      .json(new ApiResponse(200, {}, genericResponseMessage));
  }

  const resetBaseUrl = getTrustedRedirectBaseUrl(
    "FORGOT_PASSWORD_REDIRECT_URL",
    "/reset-password"
  );

  const previousResetToken = user.forgotPasswordToken;
  const previousResetExpiry = user.forgotPasswordExpiry;

  const { unHashedToken, hashedToken, tokenExpiry } =
    user.generateTemporaryToken();

  user.forgotPasswordToken = hashedToken;
  user.forgotPasswordExpiry = tokenExpiry;
  await user.save({ validateBeforeSave: false });

  try {
    await enqueueEmailJob({
      type: EMAIL_JOB_TYPES.FORGOT_PASSWORD,
      email: user.email,
      subject: "Password reset request",
      username: user.username,
      resetUrl: `${resetBaseUrl}/${unHashedToken}`,
    });
  } catch {
    user.forgotPasswordToken = previousResetToken;
    user.forgotPasswordExpiry = previousResetExpiry;
    await user.save({ validateBeforeSave: false }).catch(() => {});
    throw new ApiError(
      503,
      "Unable to send password reset email. Please try again."
    );
  }

  return res
    .status(200)
    .json(new ApiResponse(200, {}, genericResponseMessage));
});

const resetForgotPassword = asyncHandler(async (req, res) => {
  const { resetToken } = req.params;
  const { newPassword } = req.body;

  const hashedToken = crypto
    .createHash("sha256")
    .update(resetToken)
    .digest("hex");

  const user = await User.findOne({
    forgotPasswordToken: hashedToken,
    forgotPasswordExpiry: { $gt: Date.now() },
  });

  if (!user) {
    throw new ApiError(400, "Reset token is invalid or expired");
  }

  user.forgotPasswordToken = undefined;
  user.forgotPasswordExpiry = undefined;
  user.password = newPassword;
  user.refreshToken = "";
  user.tokenVersion = (user.tokenVersion ?? 0) + 1;
  user.passwordChangedAt = new Date();
  await user.save({ validateBeforeSave: false });

  return res
    .status(200)
    .clearCookie("accessToken", getCookieOptions())
    .clearCookie("refreshToken", getCookieOptions({ isRefresh: true }))
    .json(new ApiResponse(200, {}, "Password reset successfully"));
});

const changeCurrentPassword = asyncHandler(async (req, res) => {
  const { oldPassword, newPassword } = req.body;

  const user = await User.findById(req.user._id);
  const isPasswordValid = await user.isPasswordCorrect(oldPassword);

  if (!isPasswordValid) {
    throw new ApiError(400, "Old password is incorrect");
  }

  user.password = newPassword;
  user.refreshToken = "";
  user.tokenVersion = (user.tokenVersion ?? 0) + 1;
  user.passwordChangedAt = new Date();
  await user.save({ validateBeforeSave: false });

  return res
    .status(200)
    .clearCookie("accessToken", getCookieOptions())
    .clearCookie("refreshToken", getCookieOptions({ isRefresh: true }))
    .json(new ApiResponse(200, {}, "Password changed successfully"));
});

export {
  registerUser,
  loginUser,
  logoutUser,
  getCurrentUser,
  verifyEmail,
  resendEmailVerification,
  refreshAccessToken,
  forgotPasswordRequest,
  resetForgotPassword,
  changeCurrentPassword,
};
