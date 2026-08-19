import express from "express";

const app = express();

app.use(express.json());

/**
 * Health check.
 */
app.get("/health", (req, res) => {
    res.json({
        status: "ok"
    });
});

/**
 * Basic jobs endpoint.
 *
 * We'll connect this to MongoDB if needed,
 * but for the final demo the ingestion pipeline
 * is the important part.
 */
app.get("/jobs", (req, res) => {
    res.json({
        message: "Jobs API is running"
    });
});

/**
 * Source health endpoint.
 */
app.get("/sources", (req, res) => {
    res.json({
        message: "Sources API is running"
    });
});

/**
 * Ingestion endpoint.
 */
app.get("/ingestion", (req, res) => {
    res.json({
        message: "Ingestion API is running"
    });
});

export default app;