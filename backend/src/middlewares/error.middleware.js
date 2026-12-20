import mongoose from "mongoose";
import multer from "multer";
import { ApiError } from "../utils/api-error.js";

const errorHandler = (err, req, res, next) => {
  const isProduction = process.env.NODE_ENV === "production";
  const isDevelopment = process.env.NODE_ENV === "development";
  let error = err;

  if (error instanceof multer.MulterError) {
    error = new ApiError(400, error.message, [], err.stack);
  } else if (error instanceof mongoose.Error) {
    const rawStatus = Number(error.statusCode);
    const statusCode =
      Number.isInteger(rawStatus) && rawStatus >= 400 && rawStatus <= 599
        ? rawStatus
        : 400;
    const message = isProduction
      ? "Invalid request data"
      : error.message || "Invalid request data";
    error = new ApiError(
      statusCode,
      message,
      isProduction ? [] : error?.errors || [],
      err.stack
    );
  } else if (!(error instanceof ApiError)) {
    const rawStatus = Number(error.statusCode);
    const statusCode =
      Number.isInteger(rawStatus) && rawStatus >= 400 && rawStatus <= 599
        ? rawStatus
        : 500;
    const message =
      isProduction && statusCode >= 500
        ? "Internal server error"
        : error.message || "Something went wrong";
    error = new ApiError(
      statusCode,
      message,
      isProduction && statusCode >= 500 ? [] : error?.errors || [],
      err.stack
    );
  }

  const responseStatus =
    Number.isInteger(Number(error.statusCode)) &&
    error.statusCode >= 400 &&
    error.statusCode <= 599
      ? error.statusCode
      : 500;

  const responseMessage =
    isProduction && responseStatus >= 500
      ? "Internal server error"
      : error.message;

  const response = {
    statusCode: responseStatus,
    message: responseMessage,
    success: false,
    errors: error.errors,
    ...(isDevelopment ? { stack: error.stack } : {}),
  };

  return res.status(responseStatus).json(response);
};

export { errorHandler };
