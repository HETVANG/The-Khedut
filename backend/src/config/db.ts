import mongoose from 'mongoose';

// Note: Express-layer `noSqlSanitizer` middleware (in app.ts) strips all '$' and '.' keys
// from req.body, req.query, and req.params before controllers execute.
// Do NOT enable Mongoose's global `sanitizeFilter: true` here, as Mongoose 8 rewrites internal
// server-constructed `$in`, `$gte`, and `$ne` operators into `{ $eq: { ... } }` causing CastErrors.

export const connectDB = async (): Promise<void> => {
  const mongoUri = process.env.MONGODB_URI;
  if (!mongoUri) {
    throw new Error('[Database Error] MONGODB_URI is not set in environment variables');
  }

  try {
    const conn = await mongoose.connect(mongoUri, {
      maxPoolSize: 25,
      minPoolSize: 5,
      serverSelectionTimeoutMS: 5000,
      socketTimeoutMS: 45000,
    });
    console.log(`[Database] MongoDB Connected: ${conn.connection.host}`);
  } catch (error) {
    console.error(`[Database Error] Failed to connect to MongoDB Atlas: ${error instanceof Error ? error.message : error}`);
    throw error; // Propagate error to crash the bootstrap if failed
  }
};

mongoose.connection.on('disconnected', () => {
  console.warn('[Database Alert] MongoDB disconnected. Attempting to reconnect...');
});

mongoose.connection.on('error', (err) => {
  console.error(`[Database Error] Mongoose connection error: ${err}`);
});
