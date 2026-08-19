# Job Scraper — Architecture Decisions

## What this system does

The application imports public job listings from RemoteOK, converts them into a single internal job format, and stores them in MongoDB. It is designed so that running the importer again updates existing listings instead of creating duplicates.

## End-to-End Flow

~~~text
                 +----------------------+
                 |  Start application   |
                 +----------+-----------+
                            |
                            v
                 +----------------------+
                 | Connect to MongoDB   |
                 +----------+-----------+
                            |
                            v
                 +----------------------+
                 | Create ingestion run |
                 +----------+-----------+
                            |
                            v
                 +----------------------+
                 | Circuit breaker      |
                 +----+-------------+---+
                      |             |
                   blocked        allowed
                      |             |
                      v             v
              Record failed    Rate-limit request
              run + health          (1 sec)
                                    |
                                    v
                           Fetch RemoteOK JSON
                           timeout: 10 seconds
                                    |
                                    v
                         +----------+-----------+
                         | Classify response    |
                         +----+--------+--------+
                              |        | 
                           success    retry / stop
                              |        |
                              v        v
                        Parse JSON   Backoff and retry
                              |      (maximum 3 attempts)
                              v
                     Validate required fields
                              |
                              v
                     Normalize job data
                              |
                              v
                  Bulk upsert into MongoDB
                              |
                              v
               Complete run + update source health
~~~

## Decisions That Matter

**One common Job model.** RemoteOK uses source-specific names such as position and apply_url. The normalizer converts them into title and applyUrl, so the database and future APIs do not depend on any one source.

**Duplicate protection by design.** A job is identified by source plus externalId. MongoDB enforces this compound unique key, and bulk upsert updates the existing document when the same job is collected again.

**Respectful and bounded network requests.** Every request is separated by at least one second and aborted after ten seconds. Temporary responses are retried at most three times with exponential backoff, which gives a source a chance to recover without endlessly delaying the application.

**Fail closed on access controls.** HTTP 401 and 403 are never retried. The service records the failure and does not attempt to bypass authentication, CAPTCHAs, or source restrictions.

**Circuit breaker for repeated outages.** After three source failures, the circuit opens and prevents further outbound requests for 30 seconds. The next permitted call is a recovery probe. This protects both the source and the application from repeated failures.

**Separate operational records.** IngestionRun stores the result of one execution: its status, timing, counts, and error. SourceHealth records a source's longer-term condition: successes, failures, consecutive failures, and last error. Keeping them separate makes troubleshooting much clearer.

## Failure Rules

| Situation | Decision |
| --- | --- |
| HTTP 429 or 500/502/503/504 | Retry with backoff |
| Request timeout | Retry if attempts remain |
| HTTP 401 or 403 | Stop immediately |
| Successful response without JSON | Stop; do not parse unexpected content |
| Parser or MongoDB error | Fail this run; do not incorrectly blame the source |

## Current Scope

Implemented: MongoDB connection, startup-triggered ingestion, timeout, rate limiting, retries, circuit breaker, validation, normalization, bulk upsert, run history, and source health.

Next: end-to-end integration tests, a scheduler or queue with a run lock, MongoDB-backed read endpoints, and shared coordination plus monitoring for multi-instance deployment.
