# Architecture and Data-Flow Decisions

This document is the source of truth for the current job-ingestion architecture. It separates behavior that is implemented in the repository from behavior that is a design goal or a future extension.

## 1. Scope and Safety Assumptions

- The system ingests public job data. The live source is RemoteOK through its configured JSON endpoint (`REMOTEOK_URL`).
- The system may be used with sources that have rate limits, temporary failures, changing response formats, or access controls.
- The system must not solve CAPTCHAs, bypass authentication, evade access controls, or continue collection when doing so would violate source terms.
- RemoteOK is the permitted demonstration source. A mock source may be used for controlled failure tests, but it is not currently wired into the production startup path.
- The core objective is reliable acquisition and storage of job listings. Ranking, notifications, and recommendations are outside the current scope.
- Each source should eventually have its own adapter, parser, request policy, rate limiter, and circuit breaker while sharing validation, normalization contracts, persistence, and observability patterns.

## 2. Current Runtime Components

| Layer | Current responsibility | Implementation |
| --- | --- | --- |
| Process entry point | Loads environment, connects MongoDB, starts HTTP server, runs one ingestion cycle | `server.js` |
| HTTP application | Exposes health and placeholder jobs, source, and ingestion endpoints | `src/app.js` |
| Source configuration | Reads the RemoteOK endpoint from `REMOTEOK_URL` | `src/sources/remoteok.js` |
| Ingestion coordinator | Orchestrates one RemoteOK run and records run/source outcomes | `src/ingestion/runner.js` |
| Request pacing | Enforces a one-second minimum interval between RemoteOK requests | `src/ingestion/rateLimiter.js` |
| Circuit breaker | Allows, blocks, or probes the source after repeated source failures | `src/ingestion/circuitBreaker.js` |
| Fetch and retry | Applies pacing, a 10-second timeout, response classification, and up to three attempts | `src/ingestion/fetcher.js`, `src/ingestion/retry.js` |
| Request policy | Retries rate limits and temporary server failures; stops on access denial and unexpected content | `src/ingestion/responseClassifier.js`, `src/ingestion/requestPolicy.js` |
| Source parser | Requires an array and keeps records containing `id`, `position`, and `company` | `src/parsers/remoteokParser.js` |
| Validation | Checks required fields `id`, `position`, `company`, and `url` and reports invalid results | `src/services/validateJob.js` |
| Normalization | Converts RemoteOK fields to the common job model | `src/services/normalizeJob.js` |
| Persistence | Bulk upserts jobs by `(source, externalId)` | `src/services/jobRepository.js`, `src/models/Job.js` |
| Observability | Stores per-run statistics and aggregate source health | `src/services/ingestionRun.js`, `src/services/sourceHealth.js` |
| Database connection | Connects with `MONGODB_URI` | `src/config/db.js` |

The `src/routes/` files and `public/` files exist, but they are currently empty or unused. The active HTTP handlers are the placeholder handlers defined directly in `src/app.js`.

## 3. High-Level Architecture

```mermaid
flowchart LR
    S[RemoteOK JSON endpoint] --> C[Circuit breaker]
    C -->|allowed| L[Rate limiter: 1 second]
    L --> F[Fetcher: timeout and retry]
    F --> K[Response classifier and request policy]
    K -->|success JSON| P[RemoteOK parser]
    P --> V[Validation]
    V --> N[Common job normalization]
    N --> U[Bulk upsert]
    U --> M[(MongoDB)]

    C --> H[SourceHealth]
    F --> H
    U --> R[IngestionRun]
    P --> R
    V --> R
    M --> R

    M --> A[Express API]
```

The circuit breaker is checked before a source request. The fetcher's retry loop handles individual request attempts. Source health is updated only for errors explicitly marked `sourceFailure`; parser, validation, and MongoDB errors fail the run but do not incorrectly mark RemoteOK as unhealthy.

## 4. Startup and Trigger Flow

```mermaid
sequenceDiagram
    participant Process as server.js
    participant DB as MongoDB
    participant HTTP as Express
    participant Runner as ingestion runner
    participant Source as RemoteOK

    Process->>DB: connect using MONGODB_URI
    DB-->>Process: connection established
    Process->>HTTP: listen on PORT or 3000
    Process->>Runner: runRemoteOkIngestion()
    Runner->>DB: create IngestionRun(status=running)
    Runner->>Source: request through circuit/rate/retry controls
    Source-->>Runner: source response
    Runner->>DB: persist jobs and run outcome
    Runner-->>Process: result or error
```

Current behavior is one ingestion attempt during startup. There is no scheduler and no active HTTP route that triggers ingestion. If MongoDB connection fails, the server does not reach the ingestion call. If ingestion fails, startup logs the error and sets `process.exitCode = 1`; the HTTP listener may already have been created.

## 5. Detailed Ingestion Data Flow

### 5.1 Run initialization

1. `runRemoteOkIngestion()` uses the source identifier `remoteok`.
2. `startIngestionRun()` creates an `IngestionRun` document with `status: "running"` and `startedAt`.
3. The run ID is retained so the same document can be completed or failed later.

### 5.2 Source request control

1. The circuit breaker is checked. In `CLOSED`, a request is allowed. In `OPEN`, requests are blocked until 30 seconds have elapsed. After that, one `HALF_OPEN` probe is allowed.
2. `getRemoteOkUrl()` reads `REMOTEOK_URL`. A missing value fails the run before a request is made.
3. `fetchJson()` calls the rate limiter before every attempt. The first request is immediate; subsequent attempts are separated by at least one second.
4. The request uses `AbortController` and is aborted after 10 seconds.
5. The response is classified before its body is parsed:
   - `2xx` with an `application/json` content type: `SUCCESS`
   - `429`: `RATE_LIMITED`
   - `500`, `502`, `503`, or `504`: `TEMPORARY_FAILURE`
   - `401` or `403`: `ACCESS_DENIED`
   - other non-success status: `HTTP_ERROR`
   - successful status with non-JSON content: `UNEXPECTED_RESPONSE`
6. `RATE_LIMITED`, `TEMPORARY_FAILURE`, and request timeouts are retried up to three total attempts with exponential delays of 1 second and 2 seconds. Access denial, other HTTP errors, unexpected content, and non-retryable errors stop immediately.
7. A stopped or retry-exhausted source error carries `sourceFailure: true`, which lets the runner update source health.

### 5.3 Parse, validate, and normalize

1. On a successful JSON response, `parseRemoteOkJobs()` requires the top-level value to be an array.
2. The parser currently filters out records without `id`, `position`, or `company` before the validation service sees them. This means those records are not included in `parsed`, `invalid`, or `invalidJobs` results.
3. Remaining records are passed individually to `validateJob()`, which requires `id`, `position`, `company`, and `url`.
4. Valid records are passed to `normalizeJob()`. Invalid records are retained in memory as `{ job, valid: false, missingFields }` and are returned by the runner, but they are not stored in MongoDB.
5. The normalized common job shape is:

```json
{
  "externalId": "source job id",
  "source": "remoteok",
  "title": "job.position",
  "company": "job.company",
  "location": "job.location or null",
  "description": "job.description or null",
  "url": "job.url",
  "applyUrl": "job.apply_url or null",
  "tags": [],
  "salaryMin": 0,
  "salaryMax": 0,
  "postedAt": "Date from job.date or null",
  "scrapedAt": "Date generated by this ingestion run"
}
```

`salaryMin` and `salaryMax` become `null` when the source value is falsy, including RemoteOK's `0` for unavailable salary data. `postedAt` is the source posting date; `scrapedAt` is when this system collected the record.

### 5.4 Persistence and deduplication

1. The normalized array is sent to `upsertJobs()`.
2. Empty or non-array input produces zero inserts and updates.
3. Otherwise, the repository creates one MongoDB `updateOne` operation per job with `upsert: true`.
4. The filter is `{ source, externalId }`, matching the unique compound index on the `Job` model.
5. New source/ID pairs are inserted. Existing pairs are updated with `$set`, so repeated ingestion is idempotent for the same source identifier.
6. The runner records `inserted` and `updated` counts returned by `bulkWrite()`.

## 6. Success Flow

```mermaid
flowchart TD
    A[Valid JSON response] --> B[Parse array]
    B --> C[Validate records]
    C --> D[Normalize valid records]
    D --> E[Bulk upsert into Job collection]
    E --> F[Reset circuit to CLOSED]
    F --> G[SourceHealth: healthy, failures=0, totalSuccesses + 1]
    G --> H[IngestionRun: success and statistics]
    H --> I[Return normalizedJobs, stats, invalidJobs]
```

The run is considered successful only after parsing, validation, normalization, and persistence complete. A successful run records `parsed`, `valid`, `invalid`, `inserted`, and `updated` statistics, clears the run error, records source success, and resets the circuit breaker.

## 7. Failure Flow

```mermaid
flowchart TD
    A[Error anywhere in runner] --> B{error.sourceFailure?}
    B -->|yes| C[Record circuit failure]
    C --> D[SourceHealth failure update]
    B -->|no| E[Do not change source health]
    D --> F[Mark IngestionRun failed]
    E --> F
    F --> G[Re-throw original error]
```

- Source-level failures include rate-limit responses after retries, temporary HTTP failures after retries, request timeouts, access denial, unexpected response content, and an open circuit preventing a request.
- A source failure increments the circuit breaker and `SourceHealth.totalFailures`. Three consecutive source-health failures move the persisted source status to `unhealthy`; fewer failures use `degraded`.
- Parser errors, validation/pipeline errors, and MongoDB errors fail the `IngestionRun` but are intentionally not counted as source failures.
- If recording the failed run also fails, the original ingestion error is preserved and re-thrown.
- There is no implemented fallback source. The current behavior is to stop and report the failure.

## 8. Stored Data and Observability

### Job collection

The `Job` model stores the normalized listing fields, uses timestamps, and enforces uniqueness for `(source, externalId)`.

### IngestionRun collection

One document represents one execution. It stores source, lifecycle status (`running`, `success`, or `failed`), start/finish timestamps, processing counts, and the latest error message.

### SourceHealth collection

One document represents aggregate source health. It stores status (`healthy`, `degraded`, or `unhealthy`), consecutive failures, total successes/failures, last success/failure timestamps, and the latest error.

These records answer different questions: `IngestionRun` explains what happened in one execution; `SourceHealth` describes the source over time; `Job` contains the usable listing data.

## 9. HTTP and Consumer Flow (Current State)

```mermaid
flowchart LR
    Client[HTTP client] --> App[Express app]
    App --> H[/GET /health/]
    App --> J[/GET /jobs/]
    App --> S[/GET /sources/]
    App --> I[/GET /ingestion/]
```

- `GET /health` returns `{ "status": "ok" }`.
- `GET /jobs` returns a placeholder message and does not query MongoDB.
- `GET /sources` returns a placeholder message and does not query `SourceHealth`.
- `GET /ingestion` returns a placeholder message and does not start an ingestion run.
- No static frontend is mounted, and the files under `public/` are currently empty.

The intended future consumer flow is `Client -> Express route -> service/repository -> MongoDB`, but that read path is not implemented yet and must not be represented as working behavior.

## 10. Decisions and Gaps to Resolve

1. Keep source-specific fetching/parsing behind adapters. The current implementation has a RemoteOK-specific runner and parser; introducing a common source interface is the next step when a second source is added.
2. Add an explicit scheduler or authenticated/manual ingestion endpoint before describing ingestion as continuous. The current process runs once at startup.
3. Implement database-backed jobs, source-health, ingestion-run, and error responses in route modules before treating the API as a data consumer.
4. Decide whether parser filtering should be moved into validation so malformed records are counted and observable as invalid rather than silently excluded.
5. Add an approved fallback only when its source contract, ordering, deduplication behavior, and failure semantics are defined. Until then, source failure must stop collection.
6. Add empty-result/anomaly detection if the system must detect a source format change that returns a valid empty array. The current code accepts an empty array as a successful run.
7. Add integration coverage for the full runner with MongoDB or a test double. Current tests cover individual retry, policy, breaker, limiter, validation, source-health, and run-record behaviors, not the complete end-to-end pipeline.
                         ▼
                  ┌──────────────┐
                  │   MongoDB    │
                  └──────────────┘