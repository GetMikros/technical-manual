---
title: Channel reference
description: Every channel operation as a card with its signature, rights, blocking, effects and errors, followed by the limits and layouts.
---

## Overview

The operations of a channel. The syscalls are declared in `kernel/syscalls.yaml` with the rights of each handle argument. Before a handler runs, the generated dispatch checks the `channel` handle and returns `BAD_HANDLE` for an invalid handle, then `WRONG_TYPE` for a handle of another object type, then `ACCESS_DENIED` for a missing right. A dispatch error leaves everything unchanged, because the handler does not run. How a channel works is in [Channel](index.md).

`object_wait_one`, `object_wait_async`, ports, `handle_close`, `handle_duplicate` and `handle_replace` also act on channel endpoints, and belong to the objects they work on. `exception_channel_create` returns an ordinary endpoint whose other end the kernel keeps, and is not covered here.

## Operations

### `channel_create`

```text
channel_create(
    options: u32,
    out0: *mut Handle,
    out1: *mut Handle,
) -> Status
```

Syscall number 23.

| Field | Value |
|---|---|
| Parameters | `options` must be 0. `out0` and `out1` receive the two endpoint handles. |
| Rights | No handle argument. Each new endpoint handle has `DUPLICATE`, `TRANSFER`, `READ`, `WRITE`, `WAIT` and `INSPECT`. |
| Blocks | No. |
| Effects | Both handles are inserted into the caller's handle table, or neither is. The new channel has `WRITABLE` set and no other signal. The channel is charged to the caller's budget. |

| Error | Returned when | State after |
|---|---|---|
| `INVALID_ARGS` | `options` is not 0, or `out0` or `out1` is not writable. | No handle is inserted. |
| `NO_RESOURCES` | The handle table is full, or a budget limit is exceeded. | No handle is inserted. |
| `NO_MEMORY` | The kernel cannot allocate the state of the channel, or cannot reserve a handle slot. | No handle is inserted. |

Example, from `user/runtime/mikros-rt/src/midl.rs`:

```rust
pub fn channel_create() -> Result<(u32, u32), i32> {
    let (mut a, mut b) = (0, 0);
    status(unsafe { sys::channel_create(0, &mut a, &mut b) })?;
    Ok((a, b))
}
```

### `channel_write`

```text
channel_write(
    channel: Handle,
    bytes: *const u8,
    len: u64,
    handles: *const Handle,
    count: u64,
) -> Status
```

Syscall number 24.

| Field | Value |
|---|---|
| Parameters | `bytes` and `len` are the message, at most `BYTES_MAX` bytes. `handles` and `count` are the handles to carry, at most `HANDLES_MAX`, with no duplicates, and neither `channel` nor its peer. A reply is a write that carries the transaction id of a call, as described in [Calls and replies](index.md#calls-and-replies). |
| Rights | `WRITE` on `channel`, checked by the dispatch. `TRANSFER` on every handle in `handles`, checked by the handler. |
| Blocks | No. A full queue returns `SHOULD_WAIT`. |
| Effects | The message is queued whole or not at all. The carried handles leave the caller's handle table only after the message is queued. `READABLE` is set on the reading endpoint, and `WRITABLE` is cleared on the writing endpoint when the queue becomes full. The message is charged to the writer's budget until it is read or dropped. A write whose id belongs to an abandoned call at the receiving endpoint returns `OK`, and the message is dropped. |

| Error | Returned when | State after |
|---|---|---|
| `OUT_OF_RANGE` | `len` is above `BYTES_MAX`, or `count` is above `HANDLES_MAX`. | The message is not queued, and the carried handles stay in the caller's table. |
| `INVALID_ARGS` | A handle appears twice in `handles`, or `channel` or its peer is carried. | The message is not queued, and the carried handles stay in the caller's table. |
| `BAD_HANDLE` | A handle in `handles` is not a valid handle. | The message is not queued, and the carried handles stay in the caller's table. |
| `ACCESS_DENIED` | A handle in `handles` lacks `TRANSFER`. | The message is not queued, and the carried handles stay in the caller's table. |
| `SHOULD_WAIT` | The queue is full. | The message is not queued, and the carried handles stay in the caller's table. |
| `PEER_CLOSED` | The peer endpoint is gone. | The message is not queued, and the carried handles stay in the caller's table. |
| `NO_RESOURCES` | The charge for the message exceeds a budget limit. | The message is not queued, and the carried handles stay in the caller's table. |
| `NO_MEMORY` | The kernel cannot allocate the message. | The message is not queued, and the carried handles stay in the caller's table. |

Example, a reply, from `user/tests/system/syscalls-threads/src/main.rs`:

```rust
let mut reply = [0u8; 8];
reply[..4].copy_from_slice(&request.bytes[..4]);
reply[4..].copy_from_slice(b"pong");
check("replying", unsafe { sys::channel_write(ours, reply.as_ptr(), 8, core::ptr::null(), 0) })?;
```

### `channel_read`

```text
channel_read(
    channel: Handle,
    bytes: *mut u8,
    bytes_cap: u64,
    handles: *mut Handle,
    handles_cap: u64,
    out_len: *mut u64,
    out_count: *mut u64,
) -> Status
```

Syscall number 25.

| Field | Value |
|---|---|
| Parameters | `bytes` and `bytes_cap` are the buffer for the message bytes and its capacity. `handles` and `handles_cap` are the buffer for the handles and its capacity. `out_len` and `out_count` receive the length and the handle count of the message. |
| Rights | `READ` on `channel`, checked by the dispatch. |
| Blocks | No. An empty queue returns `SHOULD_WAIT`, or `PEER_CLOSED` when the peer is gone. |
| Effects | The oldest message is removed from the queue, and its handles are inserted into the caller's handle table with the rights they were sent with. `READABLE` is cleared when the read empties the queue, and `WRITABLE` is set on the writing endpoint when the read makes room. The charge for the message is released. |

| Error | Returned when | State after |
|---|---|---|
| `INVALID_ARGS` | `out_len` or `out_count` is not writable. A byte or handle buffer is not writable for the size of the message, which is checked only when the sizes fit. A buffer lies outside user space. | Nothing is read. |
| `SHOULD_WAIT` | The queue is empty and the peer is alive. | Nothing is read. |
| `PEER_CLOSED` | The queue is empty and the peer is gone. | Nothing is read. |
| `BUFFER_TOO_SMALL` | The oldest message is larger than the buffers. | Only `out_len` and `out_count` are written. The message stays queued. |
| `NO_RESOURCES` | The handle table is full, or a budget limit is exceeded, while the handles are installed. | `out_len` and `out_count` are written. The message stays queued. |
| `NO_RESOURCES` or `NO_MEMORY` | The kernel cannot prepare the buffers, because a budget limit is exceeded or memory runs out. Or the kernel cannot allocate memory while it converts the handles of the message. | No sizes are written. The message stays queued. |

Example in C, from `user/tests/wayland-c/wayland.c`:

```c
return mikros_channel_read(server, (uint8_t *)message, sizeof message, handles, 64, &message_len, &handle_count) == 0;
```

### `channel_call`

```text
channel_call(
    channel: Handle,
    options: u32,
    deadline: i64,
    call_args: *const u8,
    out: *mut u8,
) -> Status
```

Syscall number 65.

| Field | Value |
|---|---|
| Parameters | `options` must be 0. `deadline` is an absolute time, as listed in [Types](#types). `call_args` points to a block of 0x40 bytes that holds the request and the reply buffers. `out` receives the length and the handle count of the reply. Both layouts are in [Types](#types). The request is at least 4 bytes long, at most `BYTES_MAX` bytes, with at most `HANDLES_MAX` handles. The kernel overwrites its first 4 bytes with the transaction id. |
| Rights | `READ` and `WRITE` on `channel`, checked by the dispatch. `TRANSFER` on every handle in the request, checked by the handler. |
| Blocks | Yes. Until a reply arrives, the peer closes, another thread closes the handle, a pending signal ends the wait, or the deadline passes. It never waits for room in the peer's queue. |
| Effects | The request is queued for the peer, and a matching reply completes the call without setting `READABLE`. A call whose wait ends without a reply, or whose request write fails, is abandoned and counts against `RETIRED_MAX`. A reply that arrives later is discarded. A call that ends with `INTERRUPTED` is never issued again, and a signal handler with the restart flag lets the call continue. |

| Error | Returned when | State after |
|---|---|---|
| `INVALID_ARGS` | `options` is not 0, the request is shorter than 4 bytes, `call_args` is not readable, `out` is not writable, a handle appears twice in the request, or `channel` or its peer is carried. | Nothing is sent. The request's handles stay in the caller's table. |
| `ACCESS_DENIED` | A handle in the request lacks `TRANSFER`. | Nothing is sent. The request's handles stay in the caller's table. |
| `BAD_HANDLE` | A handle in the request is not a valid handle. | Nothing is queued. The kernel closes the request's handles. |
| `OUT_OF_RANGE` | The request is longer than `BYTES_MAX`, or carries more than `HANDLES_MAX` handles. | Nothing is queued. The kernel closes the request's handles. |
| `SHOULD_WAIT` | The peer's queue is full. | Nothing is queued. The kernel closes the request's handles. |
| `PEER_CLOSED` | The peer was already gone before the request was sent. | Nothing is queued. The kernel closes the request's handles. |
| `NO_RESOURCES` | The endpoint has `RETIRED_MAX` calls that are outstanding or abandoned, or a budget limit is exceeded. | Nothing is queued. The kernel closes the request's handles. |
| `NO_MEMORY` | The kernel cannot allocate memory for the request. | Nothing is queued. The kernel closes the request's handles. |
| `PEER_CLOSED` | The peer closed during the wait and no reply was stored. A stored reply wins over a closed peer. | The request and its handles were destroyed with the peer's queue. The call is abandoned. |
| `TIMED_OUT` | The deadline passed before a reply arrived, or the thread is dead. | The request stays with the peer, in its queue or already read, with its handles. The call is abandoned. |
| `CANCELED` | Another thread closed the handle of `channel`. | The request stays with the peer, in its queue or already read, with its handles. The call is abandoned. |
| `INTERRUPTED` | A pending signal ended the wait, or the exit of the thread was requested. | The request stays with the peer, in its queue or already read, with its handles. The call is abandoned. |
| `NO_RESOURCES` | After the request was queued, a budget limit is exceeded when the kernel reserves what it needs to wait. | The request stays with the peer, in its queue or already read, with its handles. The call is abandoned. |
| `NO_MEMORY` | After the request was queued, the kernel runs out of memory when it reserves what it needs to wait, or cannot give the endpoints that the reply carries back as handles. | The request stays with the peer, in its queue or already read, with its handles. The call is abandoned, and a reply that arrived is dropped. |
| `BUFFER_TOO_SMALL` | The reply is larger than the reply buffers. | The reply is dropped, and its sizes are written to `out`. The call is not issued again. |
| `INVALID_ARGS` | A reply buffer is not writable. This is checked after the reply arrived. | The reply and its handles are dropped, and no sizes are written. |
| `NO_RESOURCES` | The handle table is full, or a budget limit is exceeded, while the handles of the reply are installed. | The reply is dropped, and its sizes are written to `out`. |
| `NO_RESOURCES` or `NO_MEMORY` | The kernel cannot prepare the reply buffers, because a budget limit is exceeded or memory runs out. Or the kernel runs out of memory while it installs the handles of the reply. | The reply is dropped, and no sizes are written. |

Example, from `user/runtime/mikros-rt/src/midl.rs`, which sets up the argument block and the call. On `OK` it reads `out[0]` as the length of the reply and `out[1]` as its handle count:

```rust
let args: [u64; 8] = [
    bytes.as_ptr() as u64,
    bytes.len() as u64,
    handles.as_ptr() as u64,
    handles.len() as u64,
    reply_bytes as u64,
    BYTES_MAX as u64,
    reply_handles as u64,
    HANDLES_MAX as u64,
];
let mut out = [0u64; 2];

// SAFETY: the arguments and the buffers they point to are valid.
let s = unsafe {
    sys::channel_call(
        channel,
        0,
        deadline,
        args.as_ptr().cast(),
        out.as_mut_ptr().cast(),
    )
};
```

## Types

| Name | Value | Meaning |
|---|---|---|
| `BYTES_MAX` | 65536 bytes | The largest message. |
| `HANDLES_MAX` | 64 handles | The most handles in one message. |
| `QUEUE_MESSAGES` | 128 messages | The messages one queue holds. An empty message counts. |
| `QUEUE_BYTES` | 524288 bytes | The message bytes one queue holds. The limit is checked before a message is pushed, so a queue can hold up to 589823 bytes. Each direction has its own queue. |
| `CALL_ID` | Bit 31 | The bit of the transaction id that marks a call of the kernel. |
| `RETIRED_MAX` | 1024 calls | The calls of one endpoint that can be outstanding or abandoned. |
| Handle table | 65536 handles | The handles one process can hold. |
| Deadline | `i64`, nanoseconds | An absolute time on the monotonic clock. `i64::MAX` means no deadline. |

The `call_args` block of `channel_call` is 0x40 bytes of eight little-endian `u64` fields:

| Offset | Size | Field |
|---|---|---|
| 0 | 8 | Request bytes pointer |
| 8 | 8 | Request length |
| 16 | 8 | Request handles pointer |
| 24 | 8 | Request handle count |
| 32 | 8 | Reply bytes pointer |
| 40 | 8 | Reply bytes capacity |
| 48 | 8 | Reply handles pointer |
| 56 | 8 | Reply handles capacity |

The `out` block of `channel_call` is 16 bytes of two `u64` fields, in the byte order of the machine, which is little-endian on x86-64:

| Offset | Size | Field |
|---|---|---|
| 0 | 8 | Reply length |
| 8 | 8 | Reply handle count |

### Charges

The kernel charges kernel memory to a budget. Every charge is computed from the sizes of kernel structures, and the charge of a message also from its length and its handle count, so the interface gives no fixed value.

| Name | Formula | Charged to | Charged when | Released when |
|---|---|---|---|---|
| `CHANNEL_COST` | 2 times (the size of `Core` plus the size of `Endpoint`), plus the size of `SpinLock<Shared>` | The budget of the caller of `channel_create` or `exception_channel_create` | The channel is created. | The last reference to the channel's shared state is dropped, which is after both endpoints are destroyed and after no queued message carries one of them. |
| Message charge | The size of `Message`, plus the length of the message in bytes, plus the handle count times the size of `Entry` | The budget of the writer | A message is written, by `channel_write` or by the request of `channel_call`. | The message is read or dropped. A message queued toward an endpoint that is destroyed is dropped with it. |
| `TRANSIT_COST` | The size of `Slot`, once for each endpoint that the message carries | The budget of the writer | A message that carries endpoints is written. | The message is dropped. |
| `CALL_COST` | 2 times (the size of `Call` plus the size of the pair of a transaction id and an optional charge) | The budget of the caller | `channel_call` starts a call. | The reply of a completed call is taken. A call that was abandoned before its reply arrived keeps the charge until its late reply arrives and is discarded. A call whose reply had already arrived when it was abandoned releases the charge at once. Destroying the calling endpoint releases the charges of all its calls. |
| Wait charge | 2 times the size of `usize`, plus the size of `Waiter`, plus 2 times the size of `Arc<Waiter>`, plus 2 times the size of `Caller` | The budget of the caller | `channel_call` has queued its request and starts to wait for the reply. | The wait ends. |

A charge goes to the budget and to every ancestor of it. A charge that exceeds a limit of any of them fails with `NO_RESOURCES` and changes no budget.
