import { describe, expect, it, vi, beforeEach } from "vitest";

import {
    recordSourceSuccess,
    recordSourceFailure,
    getSourceHealth
} from "../../src/services/sourceHealth.js";

const {
    findOneAndUpdateMock,
    findOneMock
} = vi.hoisted(() => ({
    findOneAndUpdateMock: vi.fn(),
    findOneMock: vi.fn()
}));

vi.mock("../../src/models/SourceHealth.js", () => ({
    SourceHealth: {
        findOneAndUpdate: findOneAndUpdateMock,
        findOne: findOneMock
    }
}));

describe("sourceHealth", () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    it("records a successful source run", async () => {
        const health = {
            source: "remoteok",
            status: "healthy",
            consecutiveFailures: 0,
            totalSuccesses: 5
        };

        findOneAndUpdateMock.mockResolvedValue(health);

        const result = await recordSourceSuccess("remoteok");

        expect(result).toEqual(health);

        expect(findOneAndUpdateMock).toHaveBeenCalledWith(
            { source: "remoteok" },
            expect.objectContaining({
                $set: expect.objectContaining({
                    status: "healthy",
                    consecutiveFailures: 0,
                    lastError: null
                }),
                $inc: {
                    totalSuccesses: 1
                }
            }),
            expect.objectContaining({
                upsert: true,
                new: true
            })
        );
    });

    it("records the first source failure as degraded", async () => {
        findOneMock.mockResolvedValue({
            source: "remoteok",
            consecutiveFailures: 0
        });

        const health = {
            source: "remoteok",
            status: "degraded",
            consecutiveFailures: 1,
            totalFailures: 1
        };

        findOneAndUpdateMock.mockResolvedValue(health);

        const result = await recordSourceFailure(
            "remoteok",
            new Error("Request failed")
        );

        expect(result).toEqual(health);

        expect(findOneAndUpdateMock).toHaveBeenCalledWith(
            { source: "remoteok" },
            expect.objectContaining({
                $set: expect.objectContaining({
                    status: "degraded",
                    consecutiveFailures: 1,
                    lastError: "Request failed"
                }),
                $inc: {
                    totalFailures: 1
                }
            }),
            expect.objectContaining({
                upsert: true,
                new: true
            })
        );
    });

    it("marks a source unhealthy after three consecutive failures", async () => {
        findOneMock.mockResolvedValue({
            source: "remoteok",
            consecutiveFailures: 2
        });

        const health = {
            source: "remoteok",
            status: "unhealthy",
            consecutiveFailures: 3,
            totalFailures: 3
        };

        findOneAndUpdateMock.mockResolvedValue(health);

        const result = await recordSourceFailure(
            "remoteok",
            new Error("503 Service Unavailable")
        );

        expect(result.status).toBe("unhealthy");
        expect(result.consecutiveFailures).toBe(3);
    });

    it("resets consecutive failures after a successful run", async () => {
        const health = {
            source: "remoteok",
            status: "healthy",
            consecutiveFailures: 0
        };

        findOneAndUpdateMock.mockResolvedValue(health);

        const result = await recordSourceSuccess("remoteok");

        expect(result.status).toBe("healthy");
        expect(result.consecutiveFailures).toBe(0);
    });

    it("retrieves source health", async () => {
        const health = {
            source: "remoteok",
            status: "healthy",
            consecutiveFailures: 0
        };

        findOneMock.mockReturnValue({
            lean: vi.fn().mockResolvedValue(health)
        });

        const result = await getSourceHealth("remoteok");

        expect(result).toEqual(health);

        expect(findOneMock).toHaveBeenCalledWith({
            source: "remoteok"
        });
    });
});