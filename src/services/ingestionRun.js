import { IngestionRun } from "../models/IngestionRun.js";

/**
 * Creates a new ingestion run in the running state.
 */
export async function startIngestionRun(source) {
    return IngestionRun.create({
        source,
        status: "running",
        startedAt: new Date()
    });
}

/**
 * Marks an ingestion run as successful and stores
 * the processing statistics.
 */
export async function completeIngestionRun(runId, stats) {
    return IngestionRun.findByIdAndUpdate(
        runId,
        {
            $set: {
                status: "success",
                finishedAt: new Date(),
                parsed: stats.parsed,
                valid: stats.valid,
                invalid: stats.invalid,
                inserted: stats.inserted,
                updated: stats.updated,
                error: null
            }
        },
        {
            new: true
        }
    );
}

/**
 * Marks an ingestion run as failed.
 */
export async function failIngestionRun(runId, error) {
    return IngestionRun.findByIdAndUpdate(
        runId,
        {
            $set: {
                status: "failed",
                finishedAt: new Date(),
                error: error?.message ?? "Unknown error"
            }
        },
        {
            new: true
        }
    );
}