import { Router } from "express";
import {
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
} from "../controllers/auth.controllers.js";
import {
  optionalVerifyJWT,
  verifyJWT,
} from "../middlewares/auth.middleware.js";
import {
  accountAuthLimiter,
  sensitiveAuthLimiter,
} from "../middlewares/rate-limit.middleware.js";
import { validate } from "../middlewares/validator.middleware.js";
import { ApiError } from "../utils/api-error.js";
import {
  userRegisterValidator,
  userLoginValidator,
  userChangeCurrentPasswordValidator,
  userForgotPasswordValidator,
  userResetForgotPasswordValidator,
  resendEmailVerificationValidator,
} from "../validators/index.js";

const requireHexTokenParam = (paramName) => (req, _res, next) => {
  const token = req.params?.[paramName];
  if (typeof token !== "string" || !/^[a-f0-9]{40}$/i.test(token)) {
    return next(new ApiError(400, "Token is invalid or expired"));
  }
  return next();
};

const router = Router();

// Unsecured routes
router.route("/register").post(userRegisterValidator(), validate, registerUser);
router
  .route("/login")
  .post(
    sensitiveAuthLimiter,
    accountAuthLimiter,
    userLoginValidator(),
    validate,
    loginUser
  );
router.route("/refresh-token").post(refreshAccessToken);
router
  .route("/verify-email/:verificationToken")
  .get(requireHexTokenParam("verificationToken"), verifyEmail);
router
  .route("/forgot-password")
  .post(
    sensitiveAuthLimiter,
    accountAuthLimiter,
    userForgotPasswordValidator(),
    validate,
    forgotPasswordRequest
  );
router
  .route("/reset-password/:resetToken")
  .post(
    sensitiveAuthLimiter,
    requireHexTokenParam("resetToken"),
    userResetForgotPasswordValidator(),
    validate,
    resetForgotPassword
  );

// Secured routes
router.route("/logout").post(verifyJWT, logoutUser);
router.route("/current-user").get(verifyJWT, getCurrentUser);
router
  .route("/change-password")
  .post(
    verifyJWT,
    userChangeCurrentPasswordValidator(),
    validate,
    changeCurrentPassword
  );
router
  .route("/resend-email-verification")
  .post(
    sensitiveAuthLimiter,
    accountAuthLimiter,
    optionalVerifyJWT,
    resendEmailVerificationValidator(),
    validate,
    resendEmailVerification
  );

export default router;
