---
title: Streams
description: The kernel stream, a pair of connected endpoints that carries a byte stream in each direction without message boundaries, with its signals, limits and operations.
---

## Overview

A stream is a pair of connected endpoints, each a handle, that carries bytes in both directions. A write on one endpoint appends bytes to the queue that the other endpoint reads, and the bytes come out in the order that they went in, with no boundary between writes. A stream differs from a [channel](../channel/index.md) in that it carries no handles and no messages, only bytes.

A stream has no call to wait on it. A thread waits for its signals with `object_wait_one`, or gets them as packets from a port, as [Waiting](index.md) describes. A call that writes an output can wait for a pager when the output lies in a paged memory object, as [Memory objects](../memory-objects/pager.md#page-requests) describes.

## Model

### Queues

Each direction has a queue of at most `QUEUE_BYTES` bytes. A write appends as many bytes as fit. A write of at most `ATOMIC_WRITE` bytes is appended whole or not at all, and a larger write may be appended in part, so the caller has to look at the number that the call returns. A read removes bytes from the front of its queue, and returns how many.

### Signals

| Signal | Set | Cleared |
|---|---|---|
| `WRITABLE` | On both endpoints when the stream is made. On an endpoint when its peer reads at least one byte from the queue that it writes into. | On an endpoint when the queue that it writes into is full. On an endpoint when its peer is dropped. |
| `READABLE` | On an endpoint when its peer writes at least one byte. | On an endpoint when a read empties its queue. |
| `PEER_CLOSED` | On an endpoint when its peer is dropped. | Never. |

Bytes that were queued before the peer closed stay readable. A read of an empty queue returns `PEER_CLOSED` once the peer is gone, and `SHOULD_WAIT` before. A write after the peer is gone returns `PEER_CLOSED`.

### Charges

A stream is charged `STREAM_COST` to the budget of its creator for as long as it exists. The cost includes both queues at their full size, so the memory is charged when the stream is made, and the kernel reserves it then. A write and a read each use a buffer in kernel memory of up to `QUEUE_BYTES` bytes for the length of the call, charged to the caller's budget.

## Operations

### `stream_create`

```text
stream_create(
    options: u32,
    out0: *mut Handle,
    out1: *mut Handle,
) -> Status
```

Syscall number 73.

| Field | Value |
|---|---|
| Parameters | `options` must be 0. `out0` and `out1` receive the two endpoint handles. |
| Rights | No handle argument. Each new endpoint handle has `DUPLICATE`, `TRANSFER`, `READ`, `WRITE`, `WAIT` and `INSPECT`. |
| Blocks | No. |
| Effects | Both handles are inserted into the caller's handle table, or neither is. Both endpoints have `WRITABLE` set and no other signal. The stream is charged `STREAM_COST` to the caller's budget. |

| Error | Returned when | State after |
|---|---|---|
| `INVALID_ARGS` | `options` is not 0, or `out0` or `out1` is not in writable user memory. | No handle is inserted. |
| `NO_MEMORY` | The kernel cannot allocate the queues or the state. | No handle is inserted. |
| `NO_RESOURCES` | The charge exceeds a limit of the caller's budget, or the handle table is full. | No handle is inserted. |

### `stream_write`

```text
stream_write(
    stream: Handle,
    bytes: *const u8,
    len: u64,
    actual: *mut u64,
) -> Status
```

Syscall number 74.

| Field | Value |
|---|---|
| Parameters | `bytes` and `len` are the data. `actual` receives the number of bytes that were appended. At most `QUEUE_BYTES` bytes are read from `bytes` in one call. |
| Rights | `WRITE` on `stream`, checked by the dispatch. |
| Blocks | No. |
| Effects | Up to `len` bytes are appended to the queue toward the peer, as the model says. The peer gets `READABLE` when at least one byte was appended. The caller's endpoint loses `WRITABLE` when the queue is full afterwards. A write of 0 bytes succeeds when the queue has room, and changes nothing. |

| Error | Returned when | State after |
|---|---|---|
| `INVALID_ARGS` | `actual` or `bytes` is not in the user address range. | Nothing changed. |
| `NO_RESOURCES` or `NO_MEMORY` | The kernel's buffer cannot be charged or allocated. | Nothing changed. |
| `INVALID_ARGS` | `bytes` cannot be read, or `actual` is not in writable user memory. | Nothing changed. |
| `PEER_CLOSED` | The peer is gone. | Nothing changed. |
| `SHOULD_WAIT` | The queue is full, or `len` is at most `ATOMIC_WRITE` and above the room that is left. | Nothing changed. |

### `stream_read`

```text
stream_read(
    stream: Handle,
    bytes: *mut u8,
    len: u64,
    actual: *mut u64,
) -> Status
```

Syscall number 75.

| Field | Value |
|---|---|
| Parameters | `bytes` and `len` are the buffer. `actual` receives the number of bytes that were read, at most `QUEUE_BYTES` in one call whatever `len` is. |
| Rights | `READ` on `stream`, checked by the dispatch. |
| Blocks | No. |
| Effects | Up to `len` bytes are copied from the front of the queue and removed. The caller's endpoint loses `READABLE` when the queue is empty afterwards, and the peer gets `WRITABLE` when at least one byte was read. |

| Error | Returned when | State after |
|---|---|---|
| `INVALID_ARGS` | `actual` or `bytes` is not in the user address range, or the pages of `actual` or `bytes` are not writable user memory. This is checked before the queue, so it also applies to an empty queue. | Nothing changed. |
| `NO_RESOURCES` or `NO_MEMORY` | The kernel's buffer cannot be charged or allocated, or the output cannot be charged. | Nothing changed. |
| `PEER_CLOSED` | The queue is empty and the peer is gone. | Nothing changed. |
| `SHOULD_WAIT` | The queue is empty and the peer is there. | Nothing changed. |

## Types

| Name | Value | Meaning |
|---|---|---|
| `QUEUE_BYTES` | 65536 bytes | The bytes that the queue toward each endpoint holds. |
| `ATOMIC_WRITE` | 4096 bytes | The largest write that is appended whole or not at all. |
| `STREAM_COST` | 2 times the size of an endpoint, plus the size of the shared state, plus 2 times `QUEUE_BYTES` | The kernel memory that a stream costs its creator's budget. |

## Invariants

- The bytes of a direction come out in the order that they went in, with none lost and none repeated, except when the stream is dropped.
- A queue holds at most `QUEUE_BYTES` bytes.
- A write of at most `ATOMIC_WRITE` bytes is never split.
- `PEER_CLOSED` is only ever set on an endpoint, and `READABLE` and `WRITABLE` follow the contents of the queues.

## Failure modes

| Failure | Cause | Effect | Recovery |
|---|---|---|---|
| The queue is full | The reader is slower than the writer | `stream_write` returns `SHOULD_WAIT`. | Wait for `WRITABLE`, then write again. |
| The queue is empty | The writer is slower than the reader | `stream_read` returns `SHOULD_WAIT`. | Wait for `READABLE`, then read again. |
| The peer is gone | The other endpoint was dropped | A write returns `PEER_CLOSED`, and a read does after the queued bytes are read. | Close the endpoint. |

## Security considerations

- A stream carries only bytes, so it cannot be used to move a handle. A holder of one endpoint can read what the holder of the other writes, and nothing else.
- The stream's memory is charged to the creator when it is made, so a process cannot make the kernel hold the queues of streams that it has not paid for.
- The signals of a stream can be set only by the kernel, as for a channel, so a peer cannot forge `READABLE` or `PEER_CLOSED`.
