/**
 * Creates a simple request rate limiter.
 *
 * The limiter ensures that requests are separated by at least
 * the configured interval. This prevents our ingestion process
 * from sending requests back-to-back.
 */
export function createRateLimiter({ minInterval = 1000 } = {}) {
    let lastRequestTime = 0;

    /**
     * Waits until the next request is allowed.
     */
    async function wait() {
        const currentTime = Date.now();

        const elapsedTime = currentTime - lastRequestTime;

        const remainingTime = Math.max(
            0,
            minInterval - elapsedTime
        );

        if (remainingTime > 0) {
            await new Promise(resolve => {
                setTimeout(resolve, remainingTime);
            });
        }

        lastRequestTime = Date.now();
    }

    return {
        wait
    };
}