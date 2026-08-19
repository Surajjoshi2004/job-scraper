/**
 * Classifies an HTTP response for the ingestion pipeline.
 *
 * The classifier only answers:
 * "What kind of response did we receive?"
 *
 * It does not decide whether we should retry or stop.
 */
export function classifyResponse(response) {
    const contentType =
        response.headers.get("content-type") || "";

    // The source explicitly tells us that we are being rate limited.
    if (response.status === 429) {
        return {
            type: "RATE_LIMITED",
            retryable: true
        };
    }

    // These usually represent temporary server-side failures.
    if ([500, 502, 503, 504].includes(response.status)) {
        return {
            type: "TEMPORARY_FAILURE",
            retryable: true
        };
    }

    // We should not blindly retry access-control failures.
    if ([401, 403].includes(response.status)) {
        return {
            type: "ACCESS_DENIED",
            retryable: false
        };
    }

    // Any other non-success HTTP status is an error.
    if (!response.ok) {
        return {
            type: "HTTP_ERROR",
            retryable: false
        };
    }

    // A successful HTTP status is not enough.
    // Our ingestion expects JSON from the source.
    if (!contentType.includes("application/json")) {
        return {
            type: "UNEXPECTED_RESPONSE",
            retryable: false
        };
    }

    return {
        type: "SUCCESS",
        retryable: false
    };
}