const mongoose = require('mongoose');

const parsePositiveInt = (value, fallback, max) => {
    const parsed = Number.parseInt(value, 10);
    if (!Number.isFinite(parsed) || parsed < 1) return fallback;
    return Math.min(parsed, max);
};

const connectDB = async () => {
    try {
        const directConnection =
            String(process.env.MONGO_DIRECT_CONNECTION || '').toLowerCase() === 'true';

        const conn = await mongoose.connect(process.env.MONGO_URI, {
            family: 4,
            directConnection,
            maxPoolSize: parsePositiveInt(process.env.MONGO_MAX_POOL_SIZE, 100, 500),
            minPoolSize: parsePositiveInt(process.env.MONGO_MIN_POOL_SIZE, 1, 100),
            maxConnecting: parsePositiveInt(process.env.MONGO_MAX_CONNECTING, 10, 100),
            serverSelectionTimeoutMS: parsePositiveInt(
                process.env.MONGO_SERVER_SELECTION_TIMEOUT_MS,
                30_000,
                60_000,
            ),
            waitQueueTimeoutMS: parsePositiveInt(
                process.env.MONGO_WAIT_QUEUE_TIMEOUT_MS,
                30_000,
                60_000,
            ),
        });
        console.log(`✅ MongoDB Connected: ${conn.connection.host}`);
    } catch (error) {
        console.error(`❌ MongoDB Connection Error: ${error.message}`);
        process.exit(1);
    }
};

module.exports = connectDB;
