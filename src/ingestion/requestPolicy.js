/**
 * Decides what the ingestion pipeline should do
 * after a response has been classified.
 *
 * The policy layer does not perform the action.
 * It only returns the decision.
 */
export function getRequestDecision(classification) {
    switch (classification.type) {
        case "SUCCESS":
            return {
                action: "CONTINUE"
            };

        case "RATE_LIMITED":
            return {
                action: "RETRY"
            };

        case "TEMPORARY_FAILURE":
            return {
                action: "RETRY"
            };

        case "ACCESS_DENIED":
            return {
                action: "STOP"
            };

        case "UNEXPECTED_RESPONSE":
            return {
                action: "STOP"
            };

        case "HTTP_ERROR":
            return {
                action: "STOP"
            };

        default:
            return {
                action: "STOP"
            };
    }
}