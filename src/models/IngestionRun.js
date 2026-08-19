import mongoose from "mongoose";

/**
 * Stores the result of one ingestion execution.
 *
 * SourceHealth answers:
 * "How healthy is the source overall?"
 *
 * IngestionRun answers:
 * "What happened during this particular run?"
 */
const ingestionRunSchema = new mongoose.Schema(
    {
        source: {
            type: String,
            required: true,
            index: true
        },

        status: {
            type: String,
            enum: ["running", "success", "failed"],
            required: true
        },

        startedAt: {
            type: Date,
            required: true
        },

        finishedAt: {
            type: Date,
            default: null
        },

        parsed: {
            type: Number,
            default: 0,
            min: 0
        },

        valid: {
            type: Number,
            default: 0,
            min: 0
        },

        invalid: {
            type: Number,
            default: 0,
            min: 0
        },

        inserted: {
            type: Number,
            default: 0,
            min: 0
        },

        updated: {
            type: Number,
            default: 0,
            min: 0
        },

        error: {
            type: String,
            default: null
        }
    },
    {
        timestamps: true
    }
);

export const IngestionRun = mongoose.model(
    "IngestionRun",
    ingestionRunSchema
);