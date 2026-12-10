---
title: Channel
description: A channel connects two endpoints and carries bytes and handles between them. This page explains its queues, signals, calls and replies, and how it fails.
---

## Overview

A channel is a pair of connected endpoints, and each endpoint is a handle. A message written to one endpoint is read from the other, and carries bytes and handles. The MIDL runtime makes protocol calls through channel syscalls.

A channel owns one first-in, first-out queue for each direction, and the signals of each endpoint. It depends on the handle table, which holds the endpoint handles and the handles in transit, and on the signal and wait mechanism: `object_wait_one`, `object_wait_async` and ports.

A channel has no reply operation, no handle revocation, no broadcast and never more than two endpoints. The [reference](reference.md) lists every operation, limit and error.

## Model

### Endpoints and queues

`channel_create` makes two endpoints, and the rights of a new endpoint handle are listed under [`channel_create`](reference.md#channel_create). A write on one endpoint appends a message to the queue that the other endpoint reads. Each direction has its own queue with its own limits, listed in [Types](reference.md#types). Only the bytes of a message count toward the byte limit, and an empty message counts toward the message limit.

### Messages and handles in transit

A message has bytes and handles, each up to a limit listed in [Types](reference.md#types). Every handle that a message carries needs the `TRANSFER` right, and it arrives with the rights it was sent with. A message cannot carry the endpoint it is written through or that endpoint's peer, and cannot list the same handle twice.

### Signals

| Signal | Set | Cleared |
|---|---|---|
| `WRITABLE` | On a new channel. On the writing endpoint when a read makes room in the queue it writes into. | On the writing endpoint when the queue it writes into becomes full. On an endpoint when its peer is dropped. |
| `READABLE` | On the reading endpoint when a write queues a message for it. | On that endpoint when a read empties its queue. |
| `PEER_CLOSED` | On an endpoint when its peer is dropped. | Never. |

A new channel has `WRITABLE` set and no other signal. User space cannot set or clear the signals of a channel.

### Calls and replies

There is no reply operation. `channel_call` writes a request and waits for the reply.

The kernel gives each request a transaction id and writes it, little-endian, over the first 4 bytes of the request. The id has bit 31 set, and below it the counter of the calling endpoint. A reply is a `channel_write` of at least 4 bytes whose first 4 bytes hold that id, little-endian. A write is matched against the outstanding calls of the receiving endpoint. A message whose id matches one completes that call. A message whose id belongs to an abandoned call is discarded, and the write still returns `OK`. Any other message is an ordinary message, including one with bit 31 set and an id that matches no call. Kernel call ids have bit 31 set, asynchronous MIDL client transaction ids have it clear, and one-way messages and events use transaction id 0.

Each endpoint counts its outstanding calls and its abandoned calls against `RETIRED_MAX`. A call is abandoned when its wait ends without a reply, which happens on a timeout, a cancel, an interrupt or the peer closing, and when its request write fails. The caller never sees the id of an abandoned call. The id is freed only when a message with that id arrives and is discarded. When the peer closes, calls on the endpoint return `PEER_CLOSED`, and the abandoned ids stay until the endpoint is dropped.

### Closing an endpoint

Dropping an endpoint sets `PEER_CLOSED` and clears `WRITABLE` on its peer. The messages queued toward the dropped endpoint are discarded, and their handles are closed. Messages already queued toward the surviving endpoint stay readable, and `channel_read` returns `PEER_CLOSED` only when that queue is empty. A write after the peer is gone returns `PEER_CLOSED`. Closing the handle of a blocked `channel_call` from another thread ends the call with `CANCELED`.

## Behavior

`channel_write` and `channel_read` never block. When the queue is full or empty they return `SHOULD_WAIT`, and the caller waits with `object_wait_one`, `object_wait_async` or a port, on a signal mask of `PEER_CLOSED` and either `WRITABLE`, to write, or `READABLE`, to read, and tries again. The mask includes `PEER_CLOSED` because a peer drop clears `WRITABLE` and sets `PEER_CLOSED`. `channel_call` never waits for room in the peer's queue either, and returns `SHOULD_WAIT` when the queue is full. After a failed `channel_write` the carried handles are still in the caller's handle table, and the MIDL wrapper of the Rust runtime closes them on every failed write.

`channel_call` blocks until a reply arrives, the peer closes, the handle is closed by another thread, a pending signal ends the wait, or the deadline passes. A reply that is already stored still wins over a peer that has closed. A call that ends with `INTERRUPTED` is never issued again, and a signal handler with the restart flag lets the call continue.

What happens to the request's handles depends on how far the call got. A failure before the request is queued leaves the handles with the caller for `INVALID_ARGS` and `ACCESS_DENIED`, and the kernel closes them for every other failure. After the request is queued its handles are with the peer, in its queue or already read, and a timeout, a cancel, an interrupt or a failure to prepare the wait does not take the request back. When the peer closes, the request goes with the peer's queue, and its handles are closed.

```mermaid
sequenceDiagram
    participant Caller
    participant Kernel
    participant Peer
    Caller->>Kernel: channel_call(request)
    alt INVALID_ARGS or ACCESS_DENIED
        Kernel-->>Caller: nothing sent, handles stay with caller
    else other failure before queueing
        Kernel-->>Caller: nothing queued, kernel closes handles
    else the request is queued
        Kernel->>Peer: request with its handles
        Note over Caller,Kernel: the calling thread waits
        alt a reply with the same transaction id
            Peer->>Kernel: channel_write(reply)
            Kernel-->>Caller: OK with the reply
        else reply larger than the read buffers
            Kernel-->>Caller: BUFFER_TOO_SMALL, reply dropped
        else reply's handles cannot be installed
            Kernel-->>Caller: NO_RESOURCES or NO_MEMORY, reply dropped
        else the peer closed
            Kernel-->>Caller: PEER_CLOSED
        else the handle was closed
            Kernel-->>Caller: CANCELED
        else a pending signal
            Kernel-->>Caller: INTERRUPTED
        else the deadline passed
            Kernel-->>Caller: TIMED_OUT
        end
        Note over Caller,Kernel: without a reply the call is abandoned
    end
```

## Implementation

The channel lives in the kernel core, in `kernel/core/src/object/channel.rs`. The state of a channel is under a spin lock. Objects are dropped with no lock held. The trait `PeerObserver` is implemented by `Process` and registered with `Core::set_observer`, and its method `peer_closed` runs without the channel lock. A call runs on the calling thread, and a reply wakes it through `reply_delivered`.

Queued messages hold the endpoint cores that they carry. A collector destroys cycles of endpoints that are carried only by queued messages.

## Invariants

- A write queues the whole message or nothing, because it reserves room before it pushes.
- A handle leaves the caller's handle table only after its message is queued.
- Messages are first in, first out in each direction.
- A message's charge stays on the writer's budget until the message is read or dropped.
- A message that matches an outstanding call of the receiving endpoint completes that call and does not set `READABLE`.
- `PEER_CLOSED` is only ever set. User space cannot set or clear any signal of a channel, because channel handles lack the `SIGNAL` right.
- Endpoints that form a cycle and are carried only by queued messages are destroyed by a collector, so they do not leak.

Deliberately absent: handle revocation on channels, broadcast, and more than two endpoints.

## Failure modes

The exact state after each call is in the error tables of the [reference](reference.md#operations).

| Failure | Cause | Effect | Recovery |
|---|---|---|---|
| Queue full for a write | The queue holds its maximum number of messages or bytes. | `channel_write` returns `SHOULD_WAIT`. | Wait for `WRITABLE`, then write again. |
| Queue full for a call | The queue of the peer is full when `channel_call` sends its request. | `channel_call` returns `SHOULD_WAIT`, and the call is abandoned. It counts against `RETIRED_MAX`, listed in [Types](reference.md#types). It is freed only when a message with its id arrives or when the endpoint is dropped, and the first never happens because the id was never sent. | Wait for `WRITABLE` before the next call, so that a call does not meet a full queue. |
| Read buffers too small | The oldest queued message is larger than the caller's buffers. | `channel_read` returns `BUFFER_TOO_SMALL`. | Read again with larger buffers. |
| Reply too big for a call | The reply is larger than the read buffers of `channel_call`. | `channel_call` returns `BUFFER_TOO_SMALL`, and the call is not issued again. | Make a new call with larger buffers. |
| Reply's handles cannot be installed | The caller's handle table is full, or the kernel cannot allocate memory. | `channel_call` returns `NO_RESOURCES` or `NO_MEMORY`. | Close handles, then make a new call. |
| Too many pending calls | The endpoint has `RETIRED_MAX` calls that are outstanding or abandoned. | `channel_call` returns `NO_RESOURCES`. | Close the endpoint and use a new channel. An abandoned call is freed only when a message with its id arrives. |
| Peer dropped | The other endpoint was closed. | `channel_write` returns `PEER_CLOSED`. A call in progress ends, unless a reply is already stored. `channel_read` returns the queued messages first. | Close the local endpoint. |
| Handle table full | The caller's handle table is full. | `channel_create` and `channel_read` return `NO_RESOURCES`. | Close handles, then try again. |
| Reply arrives after its call was abandoned | A call timed out, was canceled or was interrupted. | The reply is discarded, and the writer's `channel_write` returns `OK`. | None is needed. The id of the abandoned call is freed. |

## Security considerations

- The dispatch checks the rights on the channel handle before the handler runs: `WRITE` to write, `READ` to read, and `READ` and `WRITE` to call. The handler checks `TRANSFER` on every handle that a message carries.
- A writer pays for what it sends: the charge for a message is on the writer's budget, as listed under [Invariants](#invariants). A call is charged to the budget of the caller.
- The queue limits bound the memory that a peer can hold in a queue.
- The kernel has no handle revocation on channels, so a sender cannot take a handle back once its message is queued.
- User space cannot set or clear the signals of a channel, so a peer cannot forge `READABLE` or `PEER_CLOSED`.
