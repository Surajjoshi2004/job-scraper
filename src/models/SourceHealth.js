import mongoose from "mongoose";

/**
 * Stores the current health state and historical counters
 * for an external job source.
 *
 * One document represents one source, for example:
 * {
 *     source: "remoteok",
 *     status: "healthy",
 *     consecutiveFailures: 0,
 *     totalSuccesses: 10,
 *     totalFailures: 2
 * }
 */
const sourceHealthSchema = new mongoose.Schema(
    {
        // Unique identifier for the external source.
        source: {
            type: String,
            required: true,
            unique: true,
            index: true
        },

        // Current health state of the source.
        status: {
            type: String,
            enum: ["healthy", "degraded", "unhealthy"],
            default: "healthy"
        },

        // Number of failures that happened consecutively.
        consecutiveFailures: {
            type: Number,
            default: 0,
            min: 0
        },

        // Total number of successful ingestion attempts.
        totalSuccesses: {
            type: Number,
            default: 0,
            min: 0
        },

        // Total number of failed ingestion attempts.
        totalFailures: {
            type: Number,
            default: 0,
            min: 0
        },

        // Timestamp of the most recent successful ingestion.
        lastSuccessAt: {
            type: Date,
            default: null
        },

        // Timestamp of the most recent failed ingestion.
        lastFailureAt: {
            type: Date,
            default: null
        },

        // Human-readable description of the most recent failure.
        lastError: {
            type: String,
            default: null
        }
    },
    {
        timestamps: true
    }
);

export const SourceHealth = mongoose.model(
    "SourceHealth",
    sourceHealthSchema
);