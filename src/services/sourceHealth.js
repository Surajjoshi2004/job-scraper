import { SourceHealth } from "../models/SourceHealth.js";

/**
 * Records a successful ingestion for a source.
 *
 * A successful run resets consecutive failures because
 * the source has demonstrated that it is responding again.
 */
export async function recordSourceSuccess(source) {
    return SourceHealth.findOneAndUpdate(
        { source },

        {
            $set: {
                status: "healthy",
                consecutiveFailures: 0,
                lastSuccessAt: new Date(),
                lastError: null
            },

            $inc: {
                totalSuccesses: 1
            }
        },

        {
            upsert: true,
            new: true,
            setDefaultsOnInsert: true
        }
    );
}

/**
 * Records a failed ingestion for a source.
 *
 * Repeated failures gradually move the source from healthy
 * to degraded and eventually unhealthy.
 */
export async function recordSourceFailure(source, error) {
    const existingHealth = await SourceHealth.findOne({ source });

    const consecutiveFailures =
        (existingHealth?.consecutiveFailures ?? 0) + 1;

    let status = "degraded";

    if (consecutiveFailures >= 3) {
        status = "unhealthy";
    }

    return SourceHealth.findOneAndUpdate(
        { source },

        {
            $set: {
                status,
                consecutiveFailures,
                lastFailureAt: new Date(),
                lastError: error?.message ?? "Unknown error"
            },

            $inc: {
                totalFailures: 1
            }
        },

        {
            upsert: true,
            new: true,
            setDefaultsOnInsert: true
        }
    );
}

/**
 * Returns the current health information for a source.
 */
export async function getSourceHealth(source) {
    return SourceHealth.findOne({ source }).lean();
}