import { getRemoteOkUrl } from "../sources/remoteok.js";

import { fetchJson } from "./fetcher.js";
import { createRateLimiter } from "./rateLimiter.js";
import { createCircuitBreaker } from "./circuitBreaker.js";

import { parseRemoteOkJobs } from "../parsers/remoteokParser.js";
import { validateJob } from "../services/validateJob.js";
import { normalizeJob } from "../services/normalizeJob.js";
import { upsertJobs } from "../services/jobRepository.js";

import {
    recordSourceSuccess,
    recordSourceFailure
} from "../services/sourceHealth.js";

import {
    startIngestionRun,
    completeIngestionRun,
    failIngestionRun
} from "../services/ingestionRun.js";

/**
 * Name used to identify the external source consistently
 * across SourceHealth and IngestionRun records.
 */
const SOURCE_NAME = "remoteok";

/**
 * Rate limiter for RemoteOK.
 *
 * Requests to this source are separated by at least
 * one second.
 */
const remoteOkRateLimiter = createRateLimiter({
    minInterval: 1000
});

/**
 * Circuit breaker for RemoteOK.
 *
 * After three failed source requests, the source is
 * temporarily considered unhealthy.
 */
const remoteOkCircuitBreaker = createCircuitBreaker({
    failureThreshold: 3,
    resetTimeout: 30_000
});

/**
 * Runs one complete ingestion cycle for RemoteOK.
 *
 * Pipeline:
 *
 * Source
 *   ↓
 * Circuit Breaker
 *   ↓
 * Rate Limiter
 *   ↓
 * Fetcher
 *   ↓
 * Parser
 *   ↓
 * Validator
 *   ↓
 * Normalizer
 *   ↓
 * Persistence
 *
 * An IngestionRun records the lifecycle of this entire
 * execution.
 */
export async function runRemoteOkIngestion() {
    /*
     * Create an ingestion-run record before doing any work.
     *
     * This gives us observability even when the run fails
     * very early.
     */
    const ingestionRun = await startIngestionRun(
        SOURCE_NAME
    );

    try {
        /*
         * Check the circuit before contacting the source.
         *
         * If the circuit is OPEN, we avoid sending another
         * request to an unhealthy source.
         */
        if (!remoteOkCircuitBreaker.canRequest()) {
            const error = new Error(
                "RemoteOK circuit breaker is OPEN. " +
                "Ingestion request skipped."
            );

            /*
             * This is a source-level failure because the
             * circuit is protecting us from an unhealthy source.
             */
            error.sourceFailure = true;

            throw error;
        }

        const remoteOkUrl = getRemoteOkUrl();

        /*
         * Fetch the source data.
         *
         * fetchJson handles:
         * - rate limiting
         * - timeout
         * - response classification
         * - retry/backoff
         */
        const rawResponse = await fetchJson(
            remoteOkUrl,
            remoteOkRateLimiter
        );

        /*
         * Extract actual job records from the source response.
         */
        const parsedJobs = parseRemoteOkJobs(rawResponse);

        /*
         * Validate every parsed job and keep the validation
         * result so invalid records can be inspected later.
         */
        const validationResults = parsedJobs.map(
            validateJob
        );

        const validJobs = validationResults
            .filter(result => result.valid)
            .map(result => result.job);

        const invalidJobs = validationResults
            .filter(result => !result.valid);

        /*
         * Convert valid RemoteOK records into our common
         * application-wide job format.
         */
        const normalizedJobs = validJobs.map(
            normalizeJob
        );

        /*
         * Insert new jobs and update jobs that already exist.
         */
        const persistenceResult = await upsertJobs(
            normalizedJobs
        );

        const stats = {
            parsed: parsedJobs.length,
            valid: validJobs.length,
            invalid: invalidJobs.length,
            inserted: persistenceResult.inserted,
            updated: persistenceResult.updated
        };

        /*
         * The complete ingestion pipeline succeeded.
         *
         * Only now do we consider the source healthy.
         */
        remoteOkCircuitBreaker.recordSuccess();

        await recordSourceSuccess(SOURCE_NAME);

        /*
         * Mark the ingestion run as successfully completed.
         */
        await completeIngestionRun(
            ingestionRun._id,
            stats
        );

        return {
            normalizedJobs,
            stats,
            invalidJobs
        };

    } catch (error) {
        /*
         * Only update source health when the failure originated
         * from the external source.
         *
         * Parser, validation, and MongoDB failures should not
         * incorrectly make RemoteOK look unhealthy.
         */
        if (error.sourceFailure) {
            remoteOkCircuitBreaker.recordFailure();

            await recordSourceFailure(
                SOURCE_NAME,
                error
            );
        }

        /*
         * Record the failed ingestion run.
         *
         * If this database update itself fails, preserve the
         * original ingestion error rather than hiding it.
         */
        try {
            await failIngestionRun(
                ingestionRun._id,
                error
            );
        } catch (runError) {
            console.error(
                "Failed to record ingestion run:",
                runError.message
            );
        }

        // Preserve the original error for server.js.
        throw error;
    }
}