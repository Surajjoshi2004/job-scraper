# Assumptions

- **Target difficulty:** The system is designed assuming the target job platform has anti-automation defenses comparable to platforms such as LinkedIn, Naukri, Indeed, or Wellfound.

- **Detection surface:** We assume the target can detect automated clients through request frequency and timing, unusual behavioral patterns, browser/headless characteristics, session behavior, missing or inconsistent request metadata, IP-based rate limiting, CAPTCHA challenges, and changes in response structure.

- **Live demonstration:** The deployed demo will use **one permitted, low-risk public job source** (RSS/API). We will not use a live LinkedIn, Naukri, Indeed, or Wellfound account for the demonstration.

- **Architecture vs. demo source:** The ingestion architecture is designed for a difficult/hostile source, while the public source is used only as the safe validation target for the end-to-end pipeline.

- **Failure assumption:** A source may return rate-limit responses, temporary errors, empty results, malformed data, timeouts, or changed markup at any point. These are treated as expected operational conditions rather than exceptional cases.

- **Source changes:** We assume the source's response format or markup can change without notice. The system therefore validates extracted data and detects anomalous/empty ingestion rather than silently accepting bad results.

- **Blocking:** If a source repeatedly blocks or rate-limits the system, the system should back off, mark the source unhealthy, and use an approved fallback where available rather than continuously retrying.

- **Access boundary:** The system does not assume that CAPTCHA solving, authentication bypass, or circumvention of access controls is acceptable. The design stops at the point where continued collection would require bypassing explicit access restrictions or violating the source's terms.

- **Data objective:** The primary objective is reliable job-listing ingestion. Features such as AI ranking, notifications, or advanced recommendation are secondary and are not the core of this challenge.

- **Source abstraction:** Each source is treated as an independent adapter so that changing or adding a source does not require rewriting the common ingestion, validation, storage, and API layers.





## 1. Project Overview

We are building a resilient job-ingestion system capable of collecting job listings from public job sources.

The system is designed assuming that a target platform such as LinkedIn, Naukri, Indeed, or Wellfound may have anti-automation and access-control mechanisms including:

- Rate limiting
- IP-based restrictions
- Bot/automation detection
- Browser/headless detection
- Session and cookie requirements
- CAPTCHA or authentication challenges
- Request/behavior analysis
- Changing HTML or response structures
- Empty or malformed responses

The live demonstration will use **RemoteOK** as the permitted real-world source. We will not use a live LinkedIn or Naukri account for the demonstration.

---

## 2. Why RemoteOK?

RemoteOK provides a real public job source that allows us to demonstrate the complete ingestion pipeline without attempting to bypass access controls on a protected platform.

The objective is not to claim that RemoteOK has the same anti-bot defenses as LinkedIn or Naukri.

Instead:

- RemoteOK demonstrates real-world data acquisition.
- A controlled mock source simulates hostile-source conditions.
- The same ingestion pipeline handles both.

This allows us to demonstrate resilience without deliberately bypassing security mechanisms on a real platform.

---

## 3. System Architecture

```text
                    REAL SOURCE
                       │
                    RemoteOK
                       │
                       ▼
                ┌─────────────┐
                │   Fetcher   │
                └──────┬──────┘
                       │
                       ▼
              Response Classifier
                       │
              ┌────────┴────────┐
              │                 │
           SUCCESS            FAILURE
              │                 │
              ▼                 ▼
           Parser        Retry / Backoff
              │                 │
              ▼                 ▼
         Validation       Circuit Breaker
              │                 │
              ▼                 ▼
         Normalization       Fallback
              │
              ▼
        Deduplication
              │
              ▼
           MongoDB
              │
              ▼
         Express API



*******************
                  ┌──────────────┐
                  │   RemoteOK   │
                  └──────┬───────┘
                         │
                         ▼
                  ┌──────────────┐
                  │    Fetcher   │
                  └──────┬───────┘
                         │
                         ▼
                  ┌──────────────┐
                  │    Parser    │
                  └──────┬───────┘
                         │
                         ▼
                  ┌──────────────┐
                  │   Validator  │
                  └──────┬───────┘
                         │
                         ▼
                  ┌──────────────┐
                  │  Normalizer  │
                  └──────┬───────┘
                         │
                         ▼
                  ┌──────────────┐
                  │ JobRepository│
                  └──────┬───────┘
                         │
                         ▼
                  ┌──────────────┐
                  │   MongoDB    │
                  └──────────────┘