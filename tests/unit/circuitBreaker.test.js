import { describe, expect, it, vi } from "vitest";

import { createCircuitBreaker } from "../../src/ingestion/circuitBreaker.js";

describe("createCircuitBreaker", () => {
    it("allows requests while the circuit is closed", () => {
        const breaker = createCircuitBreaker({
            failureThreshold: 3,
            resetTimeout: 1000
        });

        expect(breaker.canRequest()).toBe(true);

        expect(breaker.getState()).toEqual({
            state: "CLOSED",
            failureCount: 0
        });
    });

    it("opens after reaching the failure threshold", () => {
        const breaker = createCircuitBreaker({
            failureThreshold: 3,
            resetTimeout: 1000
        });

        breaker.recordFailure();
        breaker.recordFailure();
        breaker.recordFailure();

        expect(breaker.getState()).toEqual({
            state: "OPEN",
            failureCount: 3
        });

        expect(breaker.canRequest()).toBe(false);
    });

    it("resets after a successful request", () => {
        const breaker = createCircuitBreaker({
            failureThreshold: 3,
            resetTimeout: 1000
        });

        breaker.recordFailure();
        breaker.recordFailure();

        breaker.recordSuccess();

        expect(breaker.getState()).toEqual({
            state: "CLOSED",
            failureCount: 0
        });

        expect(breaker.canRequest()).toBe(true);
    });

    it("moves to half-open after the reset timeout", () => {
        vi.useFakeTimers();

        const breaker = createCircuitBreaker({
            failureThreshold: 1,
            resetTimeout: 1000
        });

        breaker.recordFailure();

        expect(breaker.canRequest()).toBe(false);

        vi.advanceTimersByTime(1000);

        expect(breaker.canRequest()).toBe(true);

        expect(breaker.getState().state).toBe("HALF_OPEN");

        vi.useRealTimers();
    });
});