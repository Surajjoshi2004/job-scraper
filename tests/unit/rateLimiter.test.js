import { describe, expect, it, vi } from "vitest";

import { createRateLimiter } from "../../src/ingestion/rateLimiter.js";

describe("createRateLimiter", () => {
    it("allows the first request immediately", async () => {
        const limiter = createRateLimiter({
            minInterval: 1000
        });

        const startTime = Date.now();

        await limiter.wait();

        const elapsedTime = Date.now() - startTime;

        expect(elapsedTime).toBeLessThan(100);
    });

    it("delays subsequent requests", async () => {
        vi.useFakeTimers();

        const limiter = createRateLimiter({
            minInterval: 1000
        });

        await limiter.wait();

        const secondWait = limiter.wait();

        await vi.advanceTimersByTimeAsync(1000);

        await secondWait;

        vi.useRealTimers();
    });
});