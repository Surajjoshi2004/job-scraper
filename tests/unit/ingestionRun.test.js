import { describe, expect, it, vi, beforeEach } from "vitest";

const {
    createMock,
    findByIdAndUpdateMock
} = vi.hoisted(() => ({
    createMock: vi.fn(),
    findByIdAndUpdateMock: vi.fn()
}));

vi.mock("../../src/models/IngestionRun.js", () => ({
    IngestionRun: {
        create: createMock,
        findByIdAndUpdate: findByIdAndUpdateMock
    }
}));

import {
    startIngestionRun,
    completeIngestionRun,
    failIngestionRun
} from "../../src/services/ingestionRun.js";

describe("ingestionRun", () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    it("starts an ingestion run", async () => {
        const run = {
            _id: "run-123",
            source: "remoteok",
            status: "running"
        };

        createMock.mockResolvedValue(run);

        const result = await startIngestionRun("remoteok");

        expect(result).toEqual(run);

        expect(createMock).toHaveBeenCalledWith(
            expect.objectContaining({
                source: "remoteok",
                status: "running",
                startedAt: expect.any(Date)
            })
        );
    });

    it("completes an ingestion run with statistics", async () => {
        const stats = {
            parsed: 100,
            valid: 98,
            invalid: 2,
            inserted: 5,
            updated: 93
        };

        const run = {
            _id: "run-123",
            status: "success"
        };

        findByIdAndUpdateMock.mockResolvedValue(run);

        const result = await completeIngestionRun(
            "run-123",
            stats
        );

        expect(result).toEqual(run);

        expect(findByIdAndUpdateMock).toHaveBeenCalledWith(
            "run-123",
            {
                $set: expect.objectContaining({
                    status: "success",
                    finishedAt: expect.any(Date),
                    parsed: 100,
                    valid: 98,
                    invalid: 2,
                    inserted: 5,
                    updated: 93,
                    error: null
                })
            },
            {
                new: true
            }
        );
    });

    it("marks an ingestion run as failed", async () => {
        const run = {
            _id: "run-123",
            status: "failed",
            error: "Request timed out"
        };

        findByIdAndUpdateMock.mockResolvedValue(run);

        const result = await failIngestionRun(
            "run-123",
            new Error("Request timed out")
        );

        expect(result).toEqual(run);

        expect(findByIdAndUpdateMock).toHaveBeenCalledWith(
            "run-123",
            {
                $set: expect.objectContaining({
                    status: "failed",
                    finishedAt: expect.any(Date),
                    error: "Request timed out"
                })
            },
            {
                new: true
            }
        );
    });
});