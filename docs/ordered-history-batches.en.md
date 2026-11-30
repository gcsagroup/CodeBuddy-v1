# Ordered history notification batches

Clients advertise `codebuddy/orderedNotificationBatch: 1` in initialize.clientCapabilities._meta. The server enables batching only after successful initialization. Missing or unknown versions retain individual JSON-RPC objects. New clients continue to accept legacy individual objects; no data migration is required.

Only synchronous session/load replay sections are grouped. Replay-start, history, subsequent state and completion retain their original order. Arrays contain at most 128 notifications and 1 MiB of UTF-8 JSON. Oversized individual tool results remain complete standalone objects. Buffers flush at section end and before requests/responses; no delayed flush timer is used.

The client validates the entire nonempty array before delivering its entries, accepting only JSON-RPC 2.0 notifications without IDs. It expands them sequentially into the existing SDK stream. Malformed batches terminate the connection. Received notifications drain before closure errors; a partial replay never synthesizes successful load completion or retries task execution. Reconnection uses existing restoration, with unchanged ownership and persistence.

This negotiated ordered-notification extension does not adopt generic concurrent batch execution. See [JSON-RPC 2.0 Batch](https://www.jsonrpc.org/specification#batch). No dependency is added.

Regression coverage includes legacy/unknown capabilities, count/byte limits, large Unicode tool results, exact content/order, completion ordering, mixed frames, malformed batches and disconnects. Product acceptance additionally requires normal writable restoration, full-content digests and click-to-visible latency; transport benchmarks alone do not establish a product improvement.
