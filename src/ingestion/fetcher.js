import { retryWithBackoff } from "./retry.js";
import { classifyResponse } from "./responseClassifier.js";
import { getRequestDecision } from "./requestPolicy.js";

/**
 * Fetches JSON data from an external source.
 *
 * Responsibilities:
 * - Request pacing
 * - Request timeout
 * - Response classification
 * - Retry handling
 * - Response validation
 *
 * Source-specific parsing remains outside this module.
 *
 * @param {string} url
 * @param {object} rateLimiter
 * @returns {Promise<any>}
 */
export async function fetchJson(url, rateLimiter) {
    return retryWithBackoff(
        async () => {
            // Respect the source-specific request pacing policy.
            await rateLimiter.wait();

            const controller = new AbortController();

            // Prevent the source from keeping our ingestion
            // process blocked indefinitely.
            const timeout = setTimeout(() => {
                controller.abort();
            }, 10_000);

            try {
                const response = await fetch(url, {
                    signal: controller.signal
                });

                // Determine what kind of response we received.
                const classification = classifyResponse(response);

                // Determine what the ingestion pipeline should do.
                const decision = getRequestDecision(classification);

                if (decision.action === "STOP") {
                    const error = new Error(
                        `Source request stopped: ${classification.type}`
                    );

                    // Preserve useful information for logging,
                    // source health, and debugging.
                    error.status = response.status;
                    error.classification = classification.type;

                    // Explicitly identify this as a source-level failure.
                    error.sourceFailure = true;

                    throw error;
                }

                if (decision.action === "RETRY") {
                    const error = new Error(
                        `Retryable source response: ${classification.type}`
                    );

                    // Preserve the HTTP status for the retry policy.
                    error.status = response.status;
                    error.classification = classification.type;

                    // This failure originated from the external source.
                    error.sourceFailure = true;

                    throw error;
                }

                // At this point the response has been classified
                // as a successful JSON response.
                return await response.json();

            } catch (error) {
                // Convert AbortError into our own timeout error
                // so the retry policy can recognize it.
                if (error.name === "AbortError") {
                    const timeoutError = new Error(
                        `Request timed out: ${url}`
                    );

                    timeoutError.code = "REQUEST_TIMEOUT";

                    // A timeout means the external source failed
                    // to respond within our allowed time.
                    timeoutError.sourceFailure = true;

                    throw timeoutError;
                }

                throw error;

            } finally {
                // Always clean up the timeout.
                clearTimeout(timeout);
            }
        },
        {
            maxAttempts: 3,
            initialDelay: 1000,

            shouldRetry: error => {
                // Retry temporary HTTP failures and rate limiting.
                if (error.status) {
                    return [
                        429,
                        500,
                        502,
                        503,
                        504
                    ].includes(error.status);
                }

                // Network failures and timeouts may be temporary.
                return error.code === "REQUEST_TIMEOUT";
            }
        }
    );
}