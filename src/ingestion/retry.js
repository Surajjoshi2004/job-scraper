/**
 * Waits for a specified amount of time.
 *
 * Used between retry attempts so we don't immediately
 * send another request to a source that just failed.
 */
function sleep(milliseconds) {
    return new Promise(resolve => {
        setTimeout(resolve, milliseconds);
    });
}

/**
 * Retries an asynchronous operation using exponential backoff.
 *
 * Example with a 1-second initial delay:
 *
 * Attempt 1 → failure
 *             wait 1s
 *
 * Attempt 2 → failure
 *             wait 2s
 *
 * Attempt 3 → failure
 *             wait 4s
 *
 * The caller decides which errors are safe to retry.
 */
export async function retryWithBackoff(
    operation,
    {
        maxAttempts = 3,
        initialDelay = 1000,
        shouldRetry
    } = {}
) {
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
        try {
            return await operation();
        } catch (error) {
            const isLastAttempt = attempt === maxAttempts;

            // Never retry an error that we know should not be retried.
            if (isLastAttempt || !shouldRetry(error)) {
                throw error;
            }

            const delay = initialDelay * 2 ** (attempt - 1);

            console.log(
                `Request failed. Retrying in ${delay}ms ` +
                `(attempt ${attempt + 1}/${maxAttempts})`
            );

            await sleep(delay);
        }
    }
}