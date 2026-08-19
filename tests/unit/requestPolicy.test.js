import { describe, expect, it } from "vitest";

import { getRequestDecision } from "../../src/ingestion/requestPolicy.js";

describe("getRequestDecision", () => {
    it("continues after a successful response", () => {
        expect(
            getRequestDecision({
                type: "SUCCESS"
            })
        ).toEqual({
            action: "CONTINUE"
        });
    });

    it("retries rate-limited responses", () => {
        expect(
            getRequestDecision({
                type: "RATE_LIMITED"
            })
        ).toEqual({
            action: "RETRY"
        });
    });

    it("retries temporary failures", () => {
        expect(
            getRequestDecision({
                type: "TEMPORARY_FAILURE"
            })
        ).toEqual({
            action: "RETRY"
        });
    });

    it("stops when access is denied", () => {
        expect(
            getRequestDecision({
                type: "ACCESS_DENIED"
            })
        ).toEqual({
            action: "STOP"
        });
    });

    it("stops when the source returns unexpected content", () => {
        expect(
            getRequestDecision({
                type: "UNEXPECTED_RESPONSE"
            })
        ).toEqual({
            action: "STOP"
        });
    });

    it("stops for unknown classifications", () => {
        expect(
            getRequestDecision({
                type: "UNKNOWN"
            })
        ).toEqual({
            action: "STOP"
        });
    });
});