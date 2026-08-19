import { describe, expect, it, vi } from "vitest";

import { retryWithBackoff } from "../../src/ingestion/retry.js";

describe("retryWithBackoff", () => {
    it("returns successfully without retrying when operation succeeds", async () => {
        const operation = vi.fn().mockResolvedValue("success");

        const result = await retryWithBackoff(operation, {
            maxAttempts: 3,
            initialDelay: 1,
            shouldRetry: () => true
        });

        expect(result).toBe("success");
        expect(operation).toHaveBeenCalledTimes(1);
    });

    it("retries when the error is retryable", async () => {
        const operation = vi
            .fn()
            .mockRejectedValueOnce(new Error("temporary failure"))
            .mockResolvedValue("success");

        const result = await retryWithBackoff(operation, {
            maxAttempts: 3,
            initialDelay: 1,
            shouldRetry: () => true
        });

        expect(result).toBe("success");
        expect(operation).toHaveBeenCalledTimes(2);
    });

    it("stops retrying when the error is not retryable", async () => {
        const operation = vi
            .fn()
            .mockRejectedValue(new Error("permanent failure"));

        await expect(
            retryWithBackoff(operation, {
                maxAttempts: 3,
                initialDelay: 1,
                shouldRetry: () => false
            })
        ).rejects.toThrow("permanent failure");

        expect(operation).toHaveBeenCalledTimes(1);
    });

    it("stops after the maximum number of attempts", async () => {
        const operation = vi
            .fn()
            .mockRejectedValue(new Error("temporary failure"));

        await expect(
            retryWithBackoff(operation, {
                maxAttempts: 3,
                initialDelay: 1,
                shouldRetry: () => true
            })
        ).rejects.toThrow("temporary failure");

        expect(operation).toHaveBeenCalledTimes(3);
    });
});