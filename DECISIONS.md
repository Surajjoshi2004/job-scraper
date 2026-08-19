# Job Scraper Architecture and Decision Record

## Executive Summary

This project is a resilient, source-oriented job-ingestion service. It collects listings from the configured public RemoteOK JSON endpoint, converts them into a source-independent job model, and persists them in MongoDB without creating duplicates on repeated runs.

The implementation deliberately separates source configuration and parsing from request resilience, validation, persistence, and operational reporting. Its core protections are request pacing, bounded timeout, response classification, safe retries, circuit breaking, and a fail-closed policy for access-denied responses.

Implemented today: MongoDB connection, a startup-triggered RemoteOK ingestion run, resilient network handling, normalized persistence, and operational run and source-health records. Pending: a scheduler, distributed coordination, database-backed read routes, manual run trigger, and observability infrastructure.

## Primary ASCII Flowchart

                         +----------------------+
                         |     Application      |
                         |       Startup        |
                         +----------+-----------+
                                    |
                                    v
                         +----------------------+
                         | Connect to MongoDB   |
                         |  (MONGODB_URI)       |
                         +----------+-----------+
                                    |
                  +-----------------+------------------+
                  |                                    |
                  v                                    v
       +----------------------+             +----------------------+
       | Start Express API    |             | Create IngestionRun  |
       | GET /health available|             |    status: running   |
       +----------------------+             +----------+-----------+
                                                        |
                                                        v
                                             +----------------------+
                                             | Circuit breaker open? |
                                             +----+-------------+---+
                                                  |             |
                                                yes             no
                                                  |             |
                                                  v             v
                                   +--------------------+  +----------------------+
                                   | Record failed run  |  | Rate-limit request   |
                                   | and source failure |  | minimum: 1 second    |
                                   +--------------------+  +----------+-----------+
                                                                     |
                                                                     v
                                                          +----------------------+
                                                          | Fetch RemoteOK JSON   |
                                                          | timeout: 10 seconds   |
                                                          +----------+-----------+
                                                                     |
                                                                     v
                                                          +----------------------+
                                                          | Classify response     |
                                                          +--+--------+--------+--+
                                                             |        |        |
                                                         success    retry     stop
                                                             |        |        |
                                                             v        v        v
                                                +----------------+  +-------------------+
                                                | Parse JSON and |  | Backoff and retry |
                                                | validate jobs  |  | max 3 attempts   |
                                                +-------+--------+  +-------------------+
                                                        |
                                                        v
                                                +----------------------+
                                                | Normalize into common |
                                                | Job data contract     |
                                                +----------+-----------+
                                                           |
                                                           v
                                                +----------------------+
                                                | MongoDB bulk upsert   |
                                                | key: source + ID      |
                                                +----------+-----------+
                                                           |
                                                           v
                                                +----------------------+
                                                | Record SourceHealth  |
                                                | Complete IngestionRun|
                                                +----------------------+
~~~

## System Context

~~~mermaid
flowchart LR
    Source[RemoteOK JSON API] -->|HTTPS JSON| Pipeline
    Client[Client or evaluator] --> API[Express API]
    subgraph Node.js application
        Pipeline[Ingestion pipeline]
        API
    end
    Pipeline --> Mongo[(MongoDB)]
    API --> Mongo
~~~

RemoteOK is outside the trust boundary. Its schema, availability, status codes, content type, and body are treated as untrusted input. MongoDB is the durable system of record for normalized jobs, ingestion-run history, and aggregate source health.

## Architecture Flow

~~~mermaid
flowchart TB
    Start[server.js] --> DB[connectDatabase]
    Start --> App[Start Express]
    Start --> Runner[runRemoteOkIngestion]

    Runner --> Run[Create IngestionRun]
    Runner --> Breaker[Circuit breaker]
    Breaker --> Config[RemoteOK URL config]
    Config --> Fetcher[fetchJson]
    Fetcher --> Limiter[Rate limiter]
    Fetcher --> Retry[Exponential retry]
    Fetcher --> Classifier[Response classifier]
    Classifier --> Policy[Request policy]
    Fetcher --> RemoteOK[RemoteOK]

    Runner --> Parser[RemoteOK parser]
    Parser --> Validator[Job validator]
    Validator --> Normalizer[Job normalizer]
    Normalizer --> Repo[Job repository]
    Repo --> Jobs[(Job collection)]
    Runner --> HealthSvc[SourceHealth service]
    Run --> Runs[(IngestionRun collection)]
    HealthSvc --> Health[(SourceHealth collection)]
~~~

| Layer | Responsibility | Current implementation |
| --- | --- | --- |
| Bootstrap | Load environment, connect database, start server, launch one run | server.js and config/db.js |
| Source adapter | Source configuration and source-specific response parsing | sources/remoteok.js and parsers/remoteokParser.js |
| Request resilience | Pacing, timeout, classification, retry, circuit breaker | ingestion directory |
| Processing | Validate and normalize raw source records | validateJob.js and normalizeJob.js |
| Persistence | Idempotently write jobs and operational state | MongoDB models and services |
| HTTP surface | Liveness endpoint and placeholders | app.js |

This separation prevents RemoteOK field names and network concerns from leaking into the common data model or persistence layer.

## Startup and Execution Model

1. Environment configuration is loaded.
2. MONGODB_URI is required; the process fails fast if it is missing or MongoDB cannot connect.
3. Express listens on PORT, defaulting to 3000.
4. One runRemoteOkIngestion call is executed.

The listener starts before ingestion. As a result, a later ingestion failure can coexist with a reachable health endpoint. This is correct for basic liveness, but a production deployment should later expose dependency-aware readiness.

There is no cron job, queue worker, or active API-triggered run currently. Before adding scheduled execution, the system needs a durable lock or queue to prevent overlapping runs.

## Request Resilience and Source Protection

~~~mermaid
flowchart TD
    A[Create running IngestionRun] --> B{Circuit allows request?}
    B -->|No| X[Fail run and record source failure]
    B -->|Yes| C[Wait for rate limiter]
    C --> D[Fetch with 10-second timeout]
    D --> E[Classify status and content type]
    E -->|JSON success| F[Parse JSON]
    E -->|Retryable response| G{Attempts remaining?}
    G -->|Yes| H[Wait exponential backoff]
    H --> C
    G -->|No| X
    E -->|Stop response| X
~~~

| Control | Implemented policy | Purpose |
| --- | --- | --- |
| Request rate | At least 1,000 ms between attempts | Avoid back-to-back source requests, including retries |
| Timeout | Abort each request after 10 seconds | Bound a stalled source call |
| Retry budget | At most three attempts | Bound source load and total run latency |
| Backoff | 1,000 ms then 2,000 ms | Give transient faults time to recover |
| Circuit breaker | Opens after three source failures; half-open probe after 30 seconds | Protect an unhealthy source |
| Content validation | Successful responses must include application/json | Prevent HTML or error pages being parsed as data |

### Response Decision Matrix

| Condition | Classification | Action |
| --- | --- | --- |
| 2xx with JSON content type | SUCCESS | Parse and continue |
| HTTP 429 | RATE_LIMITED | Retry |
| HTTP 500, 502, 503, or 504 | TEMPORARY_FAILURE | Retry |
| Request timeout | REQUEST_TIMEOUT | Retry |
| HTTP 401 or 403 | ACCESS_DENIED | Stop; do not retry |
| Other non-2xx status | HTTP_ERROR | Stop |
| 2xx response without JSON content type | UNEXPECTED_RESPONSE | Stop |

The response classifier says what happened; the request policy says whether to continue, retry, or stop. Keeping those roles separate makes network behavior testable and avoids scattered retry logic.

The safety boundary is explicit: the service does not solve CAPTCHAs, bypass authentication, rotate identities, or evade access controls. Access denial is recorded and treated as a stop condition.

## Data Lineage and Processing

~~~mermaid
flowchart LR
    Raw[RemoteOK JSON array] --> Parse[Parser]
    Parse --> Parsed[Records with id, position, company]
    Parsed --> Validate[Validate required fields]
    Validate -->|valid| Normalize[Normalize common Job model]
    Validate -->|invalid| Rejected[Returned in invalidJobs; not persisted]
    Normalize --> Upsert[bulkWrite upserts]
    Upsert --> Stored[(MongoDB jobs)]
~~~

The processing path has four focused steps:

1. The parser requires a top-level array and keeps records with id, position, and company.
2. The validator checks id, position, company, and url.
3. The normalizer maps RemoteOK names into the common Job contract and fixes source to remoteok.
4. The repository bulk-upserts valid normalized jobs.

| Common field | RemoteOK mapping or transformation |
| --- | --- |
| externalId | id |
| source | constant remoteok |
| title | position |
| company | company |
| location and description | Preserved when present |
| url and applyUrl | url and apply_url |
| tags | Source array, otherwise empty array |
| salaryMin and salaryMax | Source values; falsy values become null |
| postedAt | Convert source date, otherwise null |
| scrapedAt | Timestamp generated during ingestion |

postedAt represents the source-provided publication time. scrapedAt represents when this application observed the listing. Both are retained so freshness can be assessed correctly.

The parser currently filters records missing id, position, or company before validation. Those records therefore do not contribute to the invalid counter. A future improvement is to retain all structurally reachable records for validation and send rejected records to a quarantine collection.

## Persistence, Identity, and Idempotency

~~~mermaid
erDiagram
    JOB {
        string source
        string externalId
        string title
        string company
        string url
        date postedAt
        date scrapedAt
    }
    INGESTION_RUN {
        string source
        string status
        date startedAt
        date finishedAt
        number parsed
        number valid
        number invalid
        number inserted
        number updated
        string error
    }
    SOURCE_HEALTH {
        string source
        string status
        number consecutiveFailures
        number totalSuccesses
        number totalFailures
        date lastSuccessAt
        date lastFailureAt
        string lastError
    }
~~~

The compound key source plus externalId is the identity of a job. The Job schema enforces a unique compound index on that pair. The repository creates MongoDB bulkWrite update operations with upsert enabled, so repeating an existing source record updates it rather than creating a duplicate.

Including source in the key prevents identifier collisions when other permitted sources are added.

| Record | Question answered | Lifecycle |
| --- | --- | --- |
| Job | What is the canonical current listing? | Unique by source and external ID |
| IngestionRun | What occurred during this execution? | Created as running, then set to success or failed |
| SourceHealth | How has this source behaved over time? | Tracks counters, latest event, and health status |

Successful source ingestion resets consecutiveFailures and increments totalSuccesses. A source failure increments failure counters; the persisted health becomes degraded and then unhealthy after three consecutive failures.

## Success and Failure Semantics

~~~mermaid
flowchart TD
    Success[Jobs persisted] --> Reset[Breaker recordSuccess]
    Reset --> Healthy[Record SourceHealth success]
    Healthy --> Complete[Complete IngestionRun with statistics]

    Error[Pipeline error] --> SourceQ{sourceFailure?}
    SourceQ -->|Yes| RecordFailure[Breaker and SourceHealth failure]
    SourceQ -->|No| FailRun[Fail IngestionRun only]
    RecordFailure --> FailRun
    FailRun --> Rethrow[Re-throw original error]
~~~

A successful run records parsed, valid, invalid, inserted, and updated counts. Success is declared only after job persistence, source-health update, and run completion update succeed.

Access denial, timeout, retry exhaustion, unexpected response content, and an open circuit are source failures. Parser, normalization, and database failures fail the run but do not automatically degrade RemoteOK health. This preserves the distinction between upstream behavior and an internal defect.

There is no transaction across job writes, source-health updates, and run-state updates. If failure recording itself fails, the original ingestion error is retained and re-thrown instead of being hidden.

## Current HTTP API

| Endpoint | Current response | Status |
| --- | --- | --- |
| GET /health | status ok JSON | Implemented liveness endpoint |
| GET /jobs | Placeholder message | Not connected to MongoDB |
| GET /sources | Placeholder message | Not connected to MongoDB |
| GET /ingestion | Placeholder message | Not connected to MongoDB |

The files in src/routes are intended module boundaries but are not wired into the Express app. The public directory is also not currently served. The ingestion pipeline and persistence layers are the implemented core; consumer-facing read APIs remain a planned extension.

## Configuration and Security

| Variable | Required | Use |
| --- | --- | --- |
| MONGODB_URI | Yes | MongoDB connection string |
| REMOTEOK_URL | Yes | RemoteOK JSON endpoint |
| PORT | No | Express port, default 3000 |

Secrets belong in environment configuration or a secret manager, never in source control, logs, or HTTP responses. A deployment should use a least-privilege MongoDB user.

## Test Evidence and Traceability

Existing unit tests cover circuit-breaker transitions, response classification, request policy, retry behavior, rate-limiter timing, validation, source-health updates, and ingestion-run updates.

| Requirement | Design response | Code location |
| --- | --- | --- |
| Bounded request duration | 10-second abort controller | ingestion/fetcher.js |
| Respectful pacing | 1-second minimum interval | ingestion/rateLimiter.js |
| Temporary-fault recovery | Bounded exponential retry | ingestion/retry.js |
| Access-control safety | Stop on 401 and 403 | response classifier and policy |
| Source protection | Closed, open, and half-open circuit breaker | ingestion/circuitBreaker.js |
| Validation | Required source fields | services/validateJob.js |
| Duplicate prevention | Unique key plus upsert | models/Job.js and jobRepository.js |
| Per-run observability | Status, counts, and error | models/IngestionRun.js |
| Source observability | Aggregate health counters | models/SourceHealth.js |

Recommended integration coverage is: a full source-to-Mongo success path, repeated ingestion deduplication, 429 followed by success, 403 without retry, timeout retry, circuit opening after three source failures, and proof that parser or database failures do not degrade source health.

## Known Limits and Evolution Plan

- Circuit-breaker and rate-limiter state are in process memory, so they are not shared by multiple Node instances and reset on restart.
- No distributed lock prevents concurrent runs in multiple processes.
- Retry behavior does not yet honor a Retry-After header.
- Empty arrays are accepted as success; no anomaly threshold detects a sudden source-data drop.
- Rejected records are not persisted to a quarantine or dead-letter collection.
- No response-size limit, structured logging, tracing, metrics, or alerting is configured.
- Database-backed read endpoints, scheduling, and an authenticated manual-run trigger are pending.

Recommended delivery order: add end-to-end runner tests; introduce a durable run lock and scheduled or queued execution; implement paginated read endpoints; use shared rate-limit and breaker state for horizontal scale; then add anomaly detection, metrics, and alerts.

## Evaluation Conclusion

The implemented system is small but architecturally disciplined. It isolates source-specific concerns, protects external dependencies, uses idempotent persistence, and provides two complementary operational records: detailed run history and aggregate source health.

Its resilience and data-lineage behavior are implemented, while consumer APIs and scale-out infrastructure are transparently documented as future work. This makes the project straightforward to evaluate for reliability, modularity, safety, and extensibility.
