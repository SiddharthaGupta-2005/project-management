import { describe, expect, it, vi } from "vitest";
import mongoose from "mongoose";
import connectDB from "../../src/db/index.js";

describe("connectDB", () => {
  it("connects to MongoDB using MONGODB_URI with pool options and logs connection host", async () => {
    process.env.MONGODB_URI = "mongodb://localhost:27017/project-camp";
    delete process.env.MONGO_MAX_POOL_SIZE;
    delete process.env.MONGO_MIN_POOL_SIZE;
    const connectSpy = vi
      .spyOn(mongoose, "connect")
      .mockResolvedValueOnce({ connection: { host: "localhost" } });
    const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});

    await connectDB();

    expect(connectSpy).toHaveBeenCalledWith(
      "mongodb://localhost:27017/project-camp",
      {
        maxPoolSize: 50,
        minPoolSize: 5,
        serverSelectionTimeoutMS: 5000,
      }
    );
    expect(logSpy).toHaveBeenCalledWith("MongoDB connected! DB Host: localhost");
  });

  it("respects custom MONGO_MAX_POOL_SIZE and MONGO_MIN_POOL_SIZE env vars", async () => {
    process.env.MONGODB_URI = "mongodb://localhost:27017/project-camp";
    process.env.MONGO_MAX_POOL_SIZE = "80";
    process.env.MONGO_MIN_POOL_SIZE = "10";
    const connectSpy = vi
      .spyOn(mongoose, "connect")
      .mockResolvedValueOnce({ connection: { host: "localhost" } });
    vi.spyOn(console, "log").mockImplementation(() => {});

    await connectDB();

    expect(connectSpy).toHaveBeenCalledWith(
      "mongodb://localhost:27017/project-camp",
      {
        maxPoolSize: 80,
        minPoolSize: 10,
        serverSelectionTimeoutMS: 5000,
      }
    );
  });

  it("rejects with the database error instead of calling process.exit(1)", async () => {
    const dbErr = new Error("ECONNREFUSED");
    vi.spyOn(mongoose, "connect").mockRejectedValueOnce(dbErr);
    const exitSpy = vi.spyOn(process, "exit").mockImplementation(() => {});

    await expect(connectDB()).rejects.toThrow("ECONNREFUSED");
    expect(exitSpy).not.toHaveBeenCalled();
  });
});
