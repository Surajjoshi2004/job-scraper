/**
 * Creates a circuit breaker for an external source.
 *
 * States:
 *
 * CLOSED   → Requests are allowed normally.
 * OPEN     → Requests are blocked because the source has
 *            experienced too many consecutive failures.
 * HALF_OPEN → A single test request is allowed after the
 *             cooldown period.
 */
export function createCircuitBreaker({
    failureThreshold = 3,
    resetTimeout = 30_000
} = {}) {
    let state = "CLOSED";
    let failureCount = 0;
    let openedAt = null;

    /**
     * Determines whether a request is currently allowed.
     */
    function canRequest() {
        if (state === "CLOSED") {
            return true;
        }

        if (state === "OPEN") {
            const elapsedTime = Date.now() - openedAt;

            // Cooldown has finished. Allow one test request.
            if (elapsedTime >= resetTimeout) {
                state = "HALF_OPEN";

                return true;
            }

            return false;
        }

        // HALF_OPEN allows one request to test the source.
        return true;
    }

    /**
     * Records a successful request.
     *
     * A successful HALF_OPEN request means the source
     * has recovered, so we return to CLOSED.
     */
    function recordSuccess() {
        failureCount = 0;
        openedAt = null;
        state = "CLOSED";
    }

    /**
     * Records a failed request.
     *
     * Once the failure threshold is reached, the circuit opens
     * and future requests are temporarily blocked.
     */
    function recordFailure() {
        failureCount += 1;

        if (failureCount >= failureThreshold) {
            state = "OPEN";
            openedAt = Date.now();
        }
    }

    /**
     * Returns the current circuit state.
     */
    function getState() {
        return {
            state,
            failureCount
        };
    }

    return {
        canRequest,
        recordSuccess,
        recordFailure,
        getState
    };
}