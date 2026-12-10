---
title: tmpfs watchers
description: How a client watches a tmpfs node for changes, which call sends which event to which watchers, and what happens when a watcher is slow or closed.
---

## Overview

A watch asks tmpfs to send a client the events of changes to one node and to the entries below it. The client gives an endpoint of the protocol `Watcher`, a mask of the kinds of change it wants, and a cookie that comes back with each message. tmpfs is the client of that endpoint: it sends `OnEvents` and never reads a reply. This page describes the watch records, the events that each call sends, the overflow rule and the cards of `Watch`, `Unwatch` and `OnEvents`.

The watches are kept in one list that every change scans. [File operations](file-operations.md) and [Directory operations](directory-operations.md) say which of their calls change something, and [The tmpfs reference](reference.md) has the types. Nothing else sends events: tmpfs has no other way to learn that a file changed.

## Model

A watch holds the owner number of the connection that made it, the node, the mask, the cookie, the endpoint, and a flag that says that events were lost. Several watches can have the same cookie, and a connection can watch the same node many times. A watch is not tied to a name: it follows the node when it is renamed or linked, and it stays when the node is unlinked. A watch ends in three ways: `Unwatch` with its cookie, the end of the connection that made it, and a send that finds the endpoint closed.

An event has a kind, a name and a move cookie. The name is the entry's name for an event that reaches a directory, and empty for an event about the node itself. The move cookie is a number that is not 0 and the same in the `MOVED_FROM` and `MOVED_TO` of one move, taken from a counter that wraps and skips 0, and it is 0 for every other event. The mask selects kinds as the table says. It does not filter `OVERFLOW`, but that event goes out only just before events that the mask selects.

| Mask bit | Kinds it selects |
|---|---|
| `CREATED` | `CREATED` |
| `REMOVED` | `REMOVED` |
| `MODIFIED` | `MODIFIED` |
| `ATTRIBUTES` | `ATTRIBUTES` |
| `MOVED` | `MOVED_FROM`, `MOVED_TO` |
| `SELF` | `SELF_REMOVED`, `SELF_MOVED` |

### Which call sends what

A call that changes the contents or attributes of a node sends the event to the watchers of the node, with an empty name, and to the watchers of every directory that names the node, with the node's name there. The other calls name their recipients in the table.

| Call | Watchers of | Event |
|---|---|---|
| `Write`, `Append`, `WriteNext`, `Truncate`, `Open` with `TRUNCATE` on a file | The node, and each directory that names it | `MODIFIED` |
| `SetAttributes`, `SetOwner`, `SetAcl` | The node, and each directory that names it | `ATTRIBUTES` |
| `Open` that makes a node, `CreateSymlink`, `BindSocket` | The directory that holds the new entry | `CREATED` with its name |
| `Link` | The target directory | `CREATED` with the new name |
| `Link`, after that | The node, and each directory that names it, the new name included | `ATTRIBUTES` |
| `Unlink` | The directory | `REMOVED` with the name of the entry |
| `Unlink` of the last name of a node | The node | `SELF_REMOVED` |
| `Rename` | This directory, and the target directory | `MOVED_FROM` with the old name, and `MOVED_TO` with the new name, one cookie |
| `Rename`, after that | The moved node | `SELF_MOVED` |
| `Rename` over a node whose last name goes | The replaced node | `SELF_REMOVED` |
| `Exchange` | For each of the two nodes: its old directory, its new directory, and the node | `MOVED_FROM`, `MOVED_TO` with a cookie of its own, `SELF_MOVED` |

A rename within one directory sends `MOVED_FROM` and `MOVED_TO` in one message to a watch that selects both. A rename between two directories sends one message to each directory, and an exchange sends each of its events in a message of its own. A `Rename` that replaces an entry sends no `REMOVED` for it. Reads, listings, locks and `GetAttributes` send nothing. A `Write` of no bytes sends `MODIFIED` all the same.

## Operations

### `Watch`

```text
Watch(mask: WatchMask, cookie: u64, watcher: client_end<Watcher>) -> () error Error
```

Ordinal 29.

| Field | Value |
|---|---|
| Parameters | `mask` selects the kinds, with no check of its bits, so a mask of 0 receives nothing. `cookie` comes back with every message and need not be unique. `watcher` is the endpoint of events. |
| Access | `READ` on the connection. The access list is not consulted, so a subject that the list refuses can watch. Policy file: `data-dependent:mikros_acl::permits`. |
| Effects | A watch of the connection's node is added. Nothing counts or limits the watches. |

| Error | Returned when | State after |
|---|---|---|
| `ACCESS_DENIED` | The connection lacks `READ`. | Nothing changed. `watcher` is closed. |

### `Unwatch`

```text
Unwatch(cookie: u64) -> () error Error
```

Ordinal 30.

| Field | Value |
|---|---|
| Access | None. Policy file: `public`. |
| Effects | Every watch that this connection made with `cookie` ends, and its endpoint is closed. A watch of another connection with the same cookie stays. |

| Error | Returned when | State after |
|---|---|---|
| `NOT_FOUND` | The connection has no watch with `cookie`. | Nothing changed. |

### `Watcher.OnEvents`

```text
OnEvents(cookie: u64, events: vector<WatchEvent, 64>)
```

Ordinal 1, sent by tmpfs, with no reply. `cookie` is the watch's. Each `WatchEvent` has a `kind`, a `move_cookie` (`u32`) and a `name` of at most 255 bytes. A message holds one event, or two for a move inside one directory, or one `OVERFLOW` with an empty name.

## Behavior

The events of one change go to each watch of the node in one message, cut to the kinds that its mask selects, and nothing is sent when none is left. Sending never waits: the endpoint's queue takes the message or the send fails.

```mermaid
flowchart TD
    A["A change names a node and its events"] --> B{"For each watch of the node: does the mask select an event?"}
    B -- "none" --> Z["Nothing sent"]
    B -- "some" --> C{"Did an earlier send fail?"}
    C -- "yes" --> D["Send OVERFLOW alone"]
    D -- "the endpoint is closed" --> X["The watch ends"]
    D -- "it fails otherwise" --> L["The events are lost, the flag stays"]
    D -- "it succeeds" --> E["Send the selected events"]
    C -- "no" --> E
    E -- "the endpoint is closed" --> X
    E -- "it fails otherwise" --> F["The events are lost, the flag is set"]
    E -- "it succeeds" --> G["Delivered"]
```

A send fails with a status other than a closed peer when the queue of the endpoint is full or the kernel cannot queue the message, as [the channel](../../../kernel/channel/index.md#endpoints-and-queues) describes for queues. A watch that is told `OVERFLOW` has lost every event since its last message, and gets nothing about what they were. A message in which the send of `OVERFLOW` worked and the send of the events failed leaves the flag set again.

## Failure modes

| Failure | Cause | Effect | Recovery |
|---|---|---|---|
| Events are lost | The watcher's queue is full, or the kernel cannot queue a message | The watch is flagged, and the next event that its mask selects is preceded by `OVERFLOW`. | The client reads its queue, then lists the directory again. |
| A watch outlives its client | The watcher endpoint closed | The watch stays in the list until an event that its mask selects reaches it, and then ends. | Close the connection or `Unwatch`. |
| The list grows | A client sets many watches | Every change scans the whole list, so the cost of a change grows with the number of watches. Nothing refuses a watch. | None. |

## Security considerations

- A watch needs only the `READ` right of the connection, so a subject that an access list refuses can still learn which entries of a node are made, removed and moved, with their names, and that a file is written.
- A watcher cannot slow tmpfs down: a send that does not fit is dropped and flagged, and no call waits for a watcher.
