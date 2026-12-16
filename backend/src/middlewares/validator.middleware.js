import { validationResult } from "express-validator";
import { ApiError } from "../utils/api-error.js";
import { cleanupRequestFilesSync } from "../utils/storage.js";

export const validate = (req, _, next) => {
  const errors = validationResult(req);
  if (errors.isEmpty()) {
    return next();
  }

  cleanupRequestFilesSync(req);

  const extractedErrors = [];
  errors.array().map((err) =>
    extractedErrors.push({
      [err.path]: err.msg,
    })
  );

  throw new ApiError(422, "Received data is not valid", extractedErrors);
};
