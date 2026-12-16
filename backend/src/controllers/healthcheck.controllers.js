import mongoose from "mongoose";
import { ApiResponse } from "../utils/api-response.js";
import { asyncHandler } from "../utils/async-handler.js";

const healthCheck = asyncHandler(async (req, res) => {
  const isDbConnected = mongoose.connection.readyState === 1;
  const basePayload = {
    uptime: process.uptime(),
    timestamp: new Date().toISOString(),
  };

  if (!isDbConnected) {
    return res.status(503).json(
      new ApiResponse(
        503,
        {
          status: "ERROR",
          database: "disconnected",
          readyState: mongoose.connection.readyState,
          ...basePayload,
        },
        "Database connection unavailable"
      )
    );
  }

  return res.status(200).json(
    new ApiResponse(
      200,
      {
        status: "OK",
        database: "connected",
        ...basePayload,
      },
      "Server is running"
    )
  );
});

export { healthCheck };
