import { Job } from "../models/Job.js";

/**
 * Inserts new jobs or updates existing jobs.
 *
 * A job is identified by the combination of its source
 * and external ID. This prevents duplicate records when
 * the same source is ingested repeatedly.
 */
export async function upsertJobs(jobs) {
    if (!Array.isArray(jobs) || jobs.length === 0) {
        return {
            inserted: 0,
            updated: 0
        };
    }

    const operations = jobs.map(job => ({
        updateOne: {
            filter: {
                source: job.source,
                externalId: job.externalId
            },
            update: {
                $set: job
            },
            upsert: true
        }
    }));

    const result = await Job.bulkWrite(operations);

    return {
        inserted: result.upsertedCount,
        updated: result.modifiedCount
    };
}