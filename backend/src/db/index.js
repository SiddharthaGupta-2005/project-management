import mongoose from "mongoose";

const connectDB = async () => {
  const maxPoolSize = Number(process.env.MONGO_MAX_POOL_SIZE) || 50;
  const minPoolSize = Number(process.env.MONGO_MIN_POOL_SIZE) || 5;
  const connectionInstance = await mongoose.connect(process.env.MONGODB_URI, {
    maxPoolSize,
    minPoolSize,
    serverSelectionTimeoutMS: 5000,
  });
  console.log(
    `MongoDB connected! DB Host: ${connectionInstance.connection.host}`
  );
  return connectionInstance;
};

export default connectDB;
