---
title: tmpfs
description: The temporary file system keeps files, folders, links and sockets in memory and serves them as nodes. This page explains its model, start-up, structure and failure modes.
---

## Overview

tmpfs is a boot service that keeps a file system in memory: files, directories, symbolic links and sockets, with their names, modes, owners, access lists and times. It serves the root of that tree as `mikros.fs.Filesystem` and every node as `mikros.fs.Node`, sets the memory budgets of its directories through `mikros.fs.TemporaryFilesystem`, and sends events to the `Watcher` and `SocketListener` endpoints that clients give it. Nothing is stored anywhere else: when tmpfs ends, every file is gone.

It depends on the service manager, which starts it and connects clients to it, on the permission broker for `SetAcl`, and on the time service for the time page. Its callers include the process manager, which builds the folders of `/tmp` and of the services' and drivers' temporary files on it and sets their budgets, the permission broker and the log service. [Directory operations](directory-operations.md), [File operations](file-operations.md), [Access control](access.md), [Watchers](watchers.md) and [Memory and budgets](memory.md) describe the parts, and [The tmpfs reference](reference.md) lists the operations and limits.

## Model

### What it owns

| State | Owner | Page |
|---|---|---|
| The tree of nodes, with their names, modes, owners, lists and times | `Fs.tree`, a `Tree` of the module `memfs` | [Directory operations](directory-operations.md#model) |
| The connections to nodes, and how many each node has | One task per connection, and `Fs.refs` | This page |
| The memory of files, their paged objects and the budgets of directories | `File`, `Paged` and `Fs.budgets` | [Memory and budgets](memory.md#model) |
| The byte-range locks of files | `Fs.locks` | [File operations](file-operations.md#locks) |
| The watches | `Fs.watches` | [Watchers](watchers.md#model) |
| The tokens that name directories | `Fs.tokens` | [Directory operations](directory-operations.md#gettoken) |
| The time page, mapped from the time service | `TIME_PAGE` | This page |

### Protocols

| Protocol | Role of tmpfs | Page |
|---|---|---|
| `mikros.fs.Filesystem` | Serves it as a service protocol: `GetRoot` and `QueryFilesystem`. | [The tmpfs reference](reference.md) |
| `mikros.fs.TemporaryFilesystem` | Serves it as a service protocol: `SetBudget`. | [The tmpfs reference](reference.md) |
| `mikros.fs.Node` | Serves it on every connection that `GetRoot`, `Open`, `Clone` and `Restrict` make. | The pages of the operations |
| `mikros.fs.Watcher` | Is the client: sends `OnEvents` to the endpoint of `Node.Watch`. | [Watchers](watchers.md) |
| `mikros.fs.SocketListener` | Is the client: sends `Accept` to the endpoint of `Node.BindSocket`. | [Directory operations](directory-operations.md#connectsocket) |
| `mikros.fs.MemoryRevocation` | Neither serves nor calls it. `Node.GetRevocableMemoryObject` returns `NOT_SUPPORTED`. | [File operations](file-operations.md#getrevocablememoryobject) |

### The manifest

| Key | Value | Effect |
|---|---|---|
| `name`, `binary` | `tmpfs`, `/system/services/system.tmpfs/tmpfs` | The app ID is `system.tmpfs`. |
| `start` | `boot` | The service manager starts it at boot. |
| `permissions` | `system.permissions.read`, `system.permissions.request` | Granted to the service, which needs the second to ask the broker for `admin.acls.manage` in `SetAcl`. |
| `provides` | `mikros.fs.Filesystem` and `mikros.fs.TemporaryFilesystem`, each with the permission `system.filesystems.mount` | A client needs that permission to connect, as [the permission check](../../servicemgr/directory.md#the-permission-check) describes. |
| `after`, `restart`, `stop_timeout`, `boot_handles`, `priority` | Not set | No dependency of its own, the default `never` for `restart`, the default stop timeout, no boot handle and the default priority, as [the manifest reference](../../manifests/reference.md) lists. |

The package is a service of the boot image that uses the runtime `mikros-rt` without the standard library. The service manager makes every service but the broker wait for the broker, and starts the names that it calls early, among them `tmpfs`, first among those that are ready, as [the ordering function](../../servicemgr/supervisor.md#the-ordering-function) describes. Its standard output and error go to the log service.

### Nodes and connections

A node is a file, a directory, a link or a socket, with the data and names that [Directory operations](directory-operations.md#model) describes. A client talks to a node through a connection: a channel of the protocol `Node`, served by a task of its own. A connection holds the node's number, its rights, its subject if it has one, an offset, a setting for appending, a setting for case-insensitive names, and the number under which it owns locks and watches. The rights are fixed when the connection is made, and `Open` and `Clone` give at most the rights of the connection they were called on. A subject is added once, by `Restrict`, and never changes.

## Behavior

### Start-up

```mermaid
sequenceDiagram
    participant S as Service manager
    participant T as tmpfs
    participant D as Service directory
    participant K as Time service
    S->>T: start, startup transfer with the Provider channel
    alt the transfer fails, or it has no Provider channel
        T-->>S: exit code -1
    end
    T->>T: make the tree, the pager and the task for the time page
    par the time page
        T->>D: connect mikros.time.Clock, waits until it runs
        D->>K: forward
        K-->>T: GetTimePage, mapped read-only
    and the service loop
        S->>T: Provider.Connect for each client
        T->>T: serve Filesystem or TemporaryFilesystem on the channel
    end
```

The tree starts with an empty root of mode `0o755`, owner 0 and inode 1. The time page is not there yet when the root is made, so the root's four times are 0. A `Provider.Connect` for another protocol, or for a named instance, is not served and its channel is closed. The `ClientIdentity` of a connection is not read. tmpfs returns the exit code -1 when the `Provider` channel closes.

### Time

Every time that tmpfs writes is a number of nanoseconds since 1970 in UTC, taken from the time page that [the time service](../timesvc/index.md) shares: tmpfs asks that service for the page through the directory, which waits until the service runs, and maps it read-only into its own address space. A read of the time takes the word at offset 0 of the page, repeats while its low 32 bits are odd or change during the read, takes the signed 64-bit offset at offset 8, and adds it to the monotonic clock. Until the page is mapped, and for good when the connection to the time service or the mapping fails, every time is 0. A failed connection logs a warning. Reads of files and listings do not change the `accessed` time.

### A client reaches a node

```mermaid
sequenceDiagram
    participant C as Client
    participant D as Service directory
    participant T as tmpfs
    C->>D: Connect mikros.fs.Filesystem
    alt the client lacks system.filesystems.mount
        D-->>C: refused, nothing reaches tmpfs
    else
        D->>T: Provider.Connect
        C->>T: GetRoot, rights
        T-->>C: a Node connection to the root, with no subject
        C->>T: Open, Clone, Restrict
        T-->>C: more connections, each with its own task
    end
```

A connection without a subject is the holder of the whole tree within its rights. The client that holds it, which is the process manager in the tree, narrows it with `Open` and `Clone` and binds it to a process with `Restrict`.

### The life of a connection

The task of a connection reads one request at a time and answers it before it reads the next. It ends when the client closes the channel or sends a message that does not decode. It then sets its end flag, which wakes and ends the locks that wait, releases every lock of the connection, ends every watch of the connection, and lets go of the node: a node that has no name and no other connection goes with it. A request that cannot be answered, because the client went away, is dropped.

## Implementation

The package is one binary. `main.rs` declares `memfs`, which is built on the host too, and `service`, which is built only on Mikros. The names of the crate's modules below are those of the code.

| Module | Holds |
|---|---|
| `memfs` | The tree: `Tree`, `Node`, `Kind`, `Directory`, name checks, path resolution, `create`, `unlink`, `rename`, `exchange`, `link`, `list`. It knows nothing of connections, rights or watches. What files hold, `C`, and what sockets refer to, `S`, are type parameters that the service fills. |
| `service` | `main`, which starts the executor and the `Provider` loop. |
| `service::fs` | `Fs`, with the tree, the table of connections per node, tokens, locks, budgets and watches, the time page, and `serve_filesystem`. |
| `service::node` | The task of a connection and the code of every `Node` call. |
| `service::file`, `service::paged`, `service::budget` | File memory, the paged objects and the run tracker, and the budgets with `serve` for `TemporaryFilesystem`. |
| `service::watch` | The list of watches and the sending of events. |

The service runs on one thread, on the executor of the runtime. Every table is behind a `RefCell` and is never held across a wait, so there are no locks. A connection is one task, a paged object one task, and each wait for a lock one more task. The libraries are `mikros-acl` for the access lists and the broker question, `mikros-casefold` for the case-insensitive lookups and `mikros-runtrack` for the run tracker.

## Invariants

- A node's number is unique and never reused, and the root is 1 and has no name.
- A node is dropped only when it has no name and no connection holds it, and the root is never dropped.
- A name is unique within its directory, and holds neither `/` nor NUL, and is not empty, `.` or `..`.
- A directory has at most one name, and its link count is 2 plus its subdirectories.
- A connection that `Open` or `Clone` makes has a subset of the rights of the connection it came from, and a subject, once set, never changes.
- A file's size is at most `i64::MAX`.

Deliberately absent: persistence, a restart that keeps the files, a limit on the number of nodes, names, watches, tokens or connections, a limit on the memory of directories, links and sockets, a check of the mode bits, hard links to directories, the entries `.` and `..`, an update of the `accessed` time by a read, a lock that a read or a write respects, and a deadlock check for locks.

## Failure modes

| Failure | Cause | Effect | Recovery |
|---|---|---|---|
| tmpfs ends | A crash, or the `Provider` channel closes | Every file is gone. The manifest has no `restart`, which defaults to `never`, so it is not started again. Open connections fail. | None. A restart of the system. |
| A client sends a message that does not decode | A bound is exceeded, a handle has the wrong type, a field is not valid | The channel of that connection is closed. Others go on. | The client opens a new connection. |
| The time service is not reached | It does not start, or the directory refuses | A warning is logged, and every time stays 0. | None. |
| No pager | `pager_create` fails at start | The calls that need the paged object give `IO`. | None. |
| The broker does not answer | `SetAcl` waits for it | The connection's later calls wait. | The broker answers, or the client closes the connection. |
| A client leaves nodes behind | It makes entries in an unlinked directory that it holds open | The entries stay in the tree, unreachable, with their memory. | None. |

## Performance

A connection costs a channel and a task, and `Open` and `Clone` make one each. A `Read` costs one copy from the memory object into the reply buffer, up to 32768 bytes, and a `Write` one copy into the memory object. Resolving a path costs one lookup in a tree map for each component, and a lookup that falls back to case folding scans the directory. `GetAttributes` of a directory counts its subdirectories by scanning its entries, and so does each directory entry that a `ReadDirectory` returns, with or without `attributes`. A change scans every watch. Nothing is cached.

## Security considerations

- The service directory decides who may connect, with the permission `system.filesystems.mount`. `GetRoot` then gives any rights that are asked for, without a subject: whoever may connect holds the whole tree.
- A node without an extended access list is open to every connection that has the right, and the mode bits are never checked. [Access control](access.md) describes the check and the broker question.
- `Restrict` accepts any user, app, process and `admin` value from a connection that has no subject. tmpfs trusts such a connection to bind the right subject.
- A path cannot leave the directory it starts from, and a link that would leave it comes back as a redirect that the client follows.
- A client with `WRITE` can make nodes, names, links and watches without bound, and only the memory of files has a budget to charge.
- A bad message closes only the connection that sent it, and a watcher that is slow loses events and nothing else.

## Considerations

**A lock that waits has a task of its own.** The code comment gives the reason: a waiting lock does not hold up the connection's other calls, `Unlock` included, and it ends with the connection.

**The tree is separate from the service.** The tree module has no knowledge of connections and is built for the host, as the module comment of the package says: only `memfs` is built for the host.

**A directory is listed by cookies.** The code comment says that listing follows the cookies, so that a listing stays in order while entries come and go.

**`Sync` does nothing and `CloneRange` is refused.** The code comments say that nothing is ever more durable than memory, and that memory cannot share data between files.
