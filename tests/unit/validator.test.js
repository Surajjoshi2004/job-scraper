import { describe, expect, it } from "vitest";

import { validateJob } from "../../src/services/validateJob.js";

describe("validateJob", () => {
    it("accepts a valid job", () => {
        const job = {
            id: "123",
            position: "Software Engineer",
            company: "Example Corp",
            url: "https://example.com/job/123"
        };

        const result = validateJob(job);

        expect(result.valid).toBe(true);
        expect(result.missingFields).toEqual([]);
    });

    it("rejects a job with missing required fields", () => {
        const job = {
            id: "123",
            position: "Software Engineer"
        };

        const result = validateJob(job);

        expect(result.valid).toBe(false);
        expect(result.missingFields).toContain("company");
        expect(result.missingFields).toContain("url");
    });
});