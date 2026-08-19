const REQUIRED_FIELDS = [
    "id",
    "position",
    "company",
    "url"
];

export function validateJob(job) {
    const missingFields = REQUIRED_FIELDS.filter(
        field => !job[field]
    );

    return {
        job,
        valid: missingFields.length === 0,
        missingFields
    };
}