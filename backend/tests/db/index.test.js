import { describe, expect, it, vi } from "vitest";
import mongoose from "mongoose";
import connectDB from "../../src/db/index.js";

describe("connectDB", () => {
  it("connects to MongoDB using MONGODB_URI and logs connection host", async () => {
    process.env.MONGODB_URI = "mongodb://localhost:27017/project-camp";
    const connectSpy = vi
      .spyOn(mongoose, "connect")
      .mockResolvedValueOnce({ connection: { host: "localhost" } });
    const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});

    await connectDB();

    expect(connectSpy).toHaveBeenCalledWith("mongodb://localhost:27017/project-camp");
    expect(logSpy).toHaveBeenCalledWith("MongoDB connected! DB Host: localhost");
  });

  it("logs error and exits process with code 1 when connection fails", async () => {
    const dbErr = new Error("ECONNREFUSED");
    vi.spyOn(mongoose, "connect").mockRejectedValueOnce(dbErr);
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const exitSpy = vi.spyOn(process, "exit").mockImplementation(() => {});

    await connectDB();

    expect(errorSpy).toHaveBeenCalledWith("MongoDB connection error:", dbErr);
    expect(exitSpy).toHaveBeenCalledWith(1);
  });
});
