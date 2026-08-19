import "dotenv/config";

import app from "./src/app.js";

import { connectDatabase } from "./src/config/db.js";
import { runRemoteOkIngestion } from "./src/ingestion/runner.js";

const PORT = process.env.PORT || 3000;

async function start() {
    try {
        await connectDatabase();

        app.listen(PORT, () => {
            console.log(`Server running on port ${PORT}`);
        });

        const result = await runRemoteOkIngestion();

        console.log("Ingestion completed successfully.");
        console.log(`Parsed jobs: ${result.stats.parsed}`);
        console.log(`Valid jobs: ${result.stats.valid}`);
        console.log(`Invalid jobs: ${result.stats.invalid}`);
        console.log(`Inserted jobs: ${result.stats.inserted}`);
        console.log(`Updated jobs: ${result.stats.updated}`);

    } catch (error) {
        console.error(
            "Application startup failed:",
            error.message
        );

        process.exitCode = 1;
    }
}

start();