---
title: btrfs driver
description: The btrfs driver mounts a btrfs partition through the shim that runs Linux's btrfs code, and serves it as the root file system with subvolumes, access lists, watches and shared memory objects.
---

## Overview

The btrfs driver is the root file system's server. It binds to partitions of the Mikros root file system type, `gpt:fa730af6-8ba3-42d9-b155-466909d08135`, and to any partition whose first bytes show btrfs (`fs:btrfs`). On `Start` it gives its shim the partition behind the bus channel, which it reads and writes through `mikros.storage.Block`, mounts the btrfs on it, and publishes it as a service of the class `filesystem` that serves `mikros.fs.Filesystem`, and the management of its subvolumes as a service of the class `subvolumes`. The driver is one program: Rust that serves the protocols, linked with the library that the shim builds from Linux's btrfs code. This chapter describes what the driver exposes and does, and not that code, which is GPL-2.0 licensed and not described in the manual.

It depends on the [partition driver](../../storage/partition/index.md) for the partition, on the [permission broker](../../../services/permbroker/index.md) and its app numbers for the right to manage access lists, on the [time service](../../../services/timesvc/index.md) for the time page, and on the [device manager](../../../services/devicemgr/index.md). The [nodes page](nodes.md) has the `Node` methods and the [reference](reference.md) the `Subvolumes` cards.

## Model

### The device and the manifest

| Key | Value | Effect |
|---|---|---|
| `match` | `gpt:fa730af6-8ba3-42d9-b155-466909d08135`, `fs:btrfs` | The root file system's partition type, and any partition with btrfs on it. |
| `kind` | `normal` | A normal driver. |
| `permissions` | `system.permissions.read`, `system.permissions.request` | To ask the broker whether a subject may manage access lists. |

The package is `image = "boot"`, built on `mikros-rt` without the standard library; its license is GPL-2.0-only, with the file `COPYING`. The package's `build.rs` links the static library `libbtrfs.a` that `cargo xtask` builds from the [pinned Linux sources](../../../ports/hardware.md#linux) with the shim, and passes a linker option to keep start and stop sections. The shim's own files are under `shim/` and the Rust side of its interface under `src/linux`.

### The partition's properties

| Property | Meaning |
|---|---|
| `cache` | When `quick-disconnect`, every change is durable when its call returns. Any other value, or none, lets changes be written back. |
| `live` | When `true`, the file system is mounted read-only with `rescue=nologreplay`, so that not even the log tree is replayed. |
| `system` | The version of the system that the root's `system` entry shows. |
| `partition_guid` | The `id` that `QueryFilesystem` reports. |

### The mount

The disk is reached through one buffer, cut into up to 16 slots of at most 1 MiB each and no more than the disk moves in one request, so that the shim's workers' requests run together. The block size must be a power of two of at most 4096 bytes. A disk that gives no buffer fails `Start` with `NO_RESOURCES`.

The mount is read-only when the disk reports `READ_ONLY` or the partition is live. The options are `space_cache=v2,compress=zstd`, with `discard=async` added when the disk takes `Discard` (the shim then passes discards to it), and `rescue=nologreplay` instead of discard for a live system. Data is compressed with zstd only. The shim may hold a quarter of the machine's memory, at least 64 MiB, which sizes its hash tables and the page cache's dirty limits.

| Failure of `Start` | Status |
|---|---|
| No bus channel | `INVALID_ARGS` |
| The partition holds no btrfs (the mount answers `EINVAL`) | `NOT_SUPPORTED` |
| `system` names a version that `@system` does not have | `NOT_FOUND`, logged: the file system is not published |
| Any other failure of the shim or the mount | `INTERNAL` |
| A second `Start` | `BAD_STATE` |

### The root

The root of the served file system is the top-level subvolume. When it holds `@system`, the root also has an entry `system`, the root of the version of the system that is booted. The version is named by the partition's `system` property, which must name a directory in `@system` that is the root of a subvolume of its own; without the property, the target of the link `@system/current`, a name without `/`, at the mount. The entry exists only when such a version is found. It is not a subvolume: it is an alias that `ReadDirectory` lists first at the root, hiding a real entry named `system`, and that cannot be created, removed, renamed, replaced or linked over (those calls fail with `ACCESS_DENIED`).

### What is published

`Start` replies `OK` first. A task then registers the class `filesystem`, whose protocol is `device.filesystem`, and, only when that worked, the class `subvolumes`, whose protocol is `device.subvolumes`, so that the directory lets in only callers that hold `system.subvolumes.manage`. A failed publication is silent.

A second task, the harvest, marks what clients wrote through mappings of memory objects of files dirty in the page cache every 5 s, so that it is written back.

## Behavior

### `Filesystem`

`GetRoot` serves the root with the rights asked and no subject; `WRITE` on a read-only file system fails with `READ_ONLY`. The policy needs `system.filesystems.mount` for `GetRoot` and `QueryFilesystem`; the driver does not check it itself. `QueryFilesystem` reports:

| Field | Value |
|---|---|
| `type` | `btrfs` |
| `block_size` | The block size that the file system reports |
| `total_bytes` | The blocks times the block size |
| `free_bytes` | The blocks available to a user that is not the root, times the block size |
| `read_only` | Whether the mount is read-only |
| label | The label of the primary superblock at `0x10000`, at most 64 bytes of its 256 |
| `id` | The partition's `partition_guid`, whatever its length |

### Nodes

A node is identified by its device and inode. The connections to one node share its record, which holds the names, locks, waiters and the access list that was read, so that nodes are kept in a map of weak references. Each connection is a task of its own, and its locks and watches end when it closes. A node that is unlinked keeps serving its open connections; the removal is announced to watchers, as `SELF_REMOVED` when no links remain or the node is a directory. Deleting a subvolume makes the driver forget its device.

### Durability

| `cache` | A change is durable |
|---|---|
| `quick-disconnect` | When its call returns: each call that changes the file system runs a commit of the whole file system first, and a failure of that fails the call. Writes through mappings of memory objects are not covered. |
| otherwise | When it is written back: by the shim's own timing, by `Sync`, by the harvest of mapped writes every 5 s, or at `Stop`. |

`Sync` runs a commit of the whole file system when the root has `@system`, so that the boot manager, which does not read the log tree, sees the change; otherwise it syncs the node. `Create`, `Open` with `CREATE` or `TRUNCATE`, `Unlink`, `Rename`, `Write` and the other changes are durable in the quick mode.

### Memory objects of files

Each file that a client asks a memory object for gets a paged memory object, with dirty tracking and stable writeback, whose pages are lent from the shim's page cache, so that readers and writers through the server and through mappings share one copy. A thread of the driver answers the objects' page requests, so that the executor may wait for pages. A `PRIVATE` object is a clone, or pinned read-only. While a file is mapped by a memory object whose mapping can execute, or is being run, `Write`, `Truncate` and opening with `TRUNCATE` give `BUSY`, and making the subvolume writable again while a file of it is pinned by a copy gives `BUSY`.

### Threads

A call into the shim that may wait long, for the disk or for writeback, runs on a thread of the host layer's pool, which queues a packet on the executor's port when it is done; the pool is not capped, and a call that cannot get a thread runs on the executor's thread. The threads are reused: a thread whose work is done waits for more.

### Time

UTC comes from the time service's time page, mapped read-only at `Start`. Without a page, UTC is the monotonic clock for the life of the process.

### Reconnect

The partition's channel outlives the partition driver's restarts. When it closes before a request completes, the request's thread waits. `Reconnect` gives a new channel, and the disk checks that it is the old one: the same block size, block count, model and serial number. A disk that differs sets the driver's disk to failed and the call to `IO`; a buffer that cannot be made leaves it down with `NO_RESOURCES`. On success, the unfinished requests go again one at a time, in the order in which they first came, before any other, each copying what it writes into the new buffer. When no new channel is up within 10 s, or the driver stops, the requests fail and the disk is failed.

### Stop

`Stop` fails the requests that wait for the disk, waits for the shim's calls, harvests the mapped writes, syncs the mount and flushes the partition, ignoring their errors, then replies and ends the process with exit code 0. `ResetChild`, `ConnectChild` and `PrepareShutdown` fail with `NOT_SUPPORTED`.

## Invariants

- A node is served by one record, whatever the number of its connections.
- A connection's rights never exceed those of the connection that opened it.
- A changing call on a read-only file system fails with `READ_ONLY`.
- A change in the quick mode is durable when its call returns, or the call fails.

Deliberately absent: sockets, revocable memory objects, any compression but zstd, and a check by the driver of the permissions that the policy names for the services (the directory enforces them).

## Failure modes

| Failure | Cause | Effect | Recovery |
|---|---|---|---|
| The file system is not published | `system` names a missing version, or the partition holds no btrfs | `Start` fails with `NOT_FOUND` or `NOT_SUPPORTED`. | None. |
| The disk is lost | The partition driver restarts | Requests wait up to 10 s, then fail with `IO`. | `Reconnect`. |
| A different disk comes back | Another disk behind the same channel | The disk is failed; requests fail with `IO`. | None. |
| A write is refused | A `BUSY` mapping, a read-only file system, or no space | `BUSY`, `READ_ONLY` or `NO_SPACE`. | The client repeats later. |

## Security considerations

- The rights of a connection are checked on each call. The driver checks the access list of each node against the connection's subject, as [the nodes page](nodes.md) says, and the connection rights bound what a subject can do.
- Changing an access list as someone who does not own the node needs `admin.acls.manage`, which the driver asks of the broker.
- The partition is read through the channel of its driver only, and the driver needs no DMA or ports.
