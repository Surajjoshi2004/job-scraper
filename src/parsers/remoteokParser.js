export function parseRemoteOkJobs(data) {
    if (!Array.isArray(data)) {
        throw new Error("RemoteOK response must be an array");
    }

    return data.filter(job => {
        return job.id && job.position && job.company;
    });
}