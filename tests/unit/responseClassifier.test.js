import { describe, expect, it } from "vitest";

import { classifyResponse } from "../../src/ingestion/responseClassifier.js";

function createResponse(status, contentType) {
    return {
        status,
        ok: status >= 200 && status < 300,
        headers: {
            get: () => contentType
        }
    };
}

describe("classifyResponse", () => {
    it("classifies a JSON success response", () => {
        const response = createResponse(
            200,
            "application/json"
        );

        expect(classifyResponse(response)).toEqual({
            type: "SUCCESS",
            retryable: false
        });
    });

    it("classifies rate limiting", () => {
        const response = createResponse(
            429,
            "application/json"
        );

        expect(classifyResponse(response)).toEqual({
            type: "RATE_LIMITED",
            retryable: true
        });
    });

    it("classifies temporary server failures", () => {
        const response = createResponse(
            503,
            "application/json"
        );

        expect(classifyResponse(response)).toEqual({
            type: "TEMPORARY_FAILURE",
            retryable: true
        });
    });

    it("classifies access denial", () => {
        const response = createResponse(
            403,
            "text/html"
        );

        expect(classifyResponse(response)).toEqual({
            type: "ACCESS_DENIED",
            retryable: false
        });
    });

    it("detects HTML returned with HTTP 200", () => {
        const response = createResponse(
            200,
            "text/html; charset=UTF-8"
        );

        expect(classifyResponse(response)).toEqual({
            type: "UNEXPECTED_RESPONSE",
            retryable: false
        });
    });
});