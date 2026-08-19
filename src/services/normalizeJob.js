// Converts a source-specific RemoteOK job into our common job format.
// The rest of the application should not depend on RemoteOK field names.
export function normalizeJob(job) {
    return {
        // RemoteOK's unique identifier for this job.
        // Used later for deduplication.
        externalId: job.id,

        // Identifies which source provided this job.
        source: "remoteok",

        // Convert RemoteOK's "position" field to our standard "title".
        title: job.position,

        company: job.company,
        location: job.location,
        description: job.description,

        // Keep the public listing URL and application URL separately.
        url: job.url,
        applyUrl: job.apply_url,

        // Some jobs may not have tags, so always store an array.
        tags: Array.isArray(job.tags) ? job.tags : [],

        // RemoteOK uses 0 when salary information is unavailable.
        // Store null instead because it represents "unknown" more clearly.
        salaryMin: job.salary_min || null,
        salaryMax: job.salary_max || null,

        // Convert the source's date string into a JavaScript Date.
        postedAt: job.date
            ? new Date(job.date)
            : null,

        // This is our timestamp, not the source's timestamp.
        // It tells us when our system collected the job.
        scrapedAt: new Date()
    };
}