const REMOTEOK_URL = process.env.REMOTEOK_URL;

export function getRemoteOkUrl() {
    if (!REMOTEOK_URL) {
        throw new Error("REMOTEOK_URL is not configured");
    }

    return REMOTEOK_URL;
}