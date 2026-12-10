---
title: tmpfs file operations
description: How a tmpfs connection reads, writes, truncates, seeks in, maps and locks a file, with the card of each operation and the locks that connections hold.
---

## Overview

A connection to a file reads and writes the bytes of the file, keeps an offset for the calls that take none, hands out the file's memory as a memory object, and holds byte-range locks. The bytes live in the memory object of the file, which [Memory and budgets](memory.md) describes; this page describes what each call does to the file and to the connection. The same calls on a connection to a directory or a link fail as the cards say.

A request is answered before the next one of the same connection is read, except a `Lock` that waits, which is answered later from a task of its own. [The tmpfs reference](reference.md) lists the limits, the rights and the error values. [Directory operations](directory-operations.md) has the operations on names, and [Watchers](watchers.md) says which calls send events.

## Model

A connection holds its node, its rights, its subject, an offset, the `APPEND` setting, a lock owner number and a flag that tells that the connection ended. The offset starts at 0 and is shared by `ReadNext`, `WriteNext` and `Seek` of that connection alone: a `Clone` or an `Open` makes a connection with its own offset. `Read`, `Write`, `Append` and `Truncate` take their position from the arguments and leave the offset alone.

A call needs its right on the connection and then, where its card says so, the node's access list for the subject, as [Access control](access.md#the-access-list-check) describes. A call on a node that is not a file fails in this order: the right is checked first, then the kind of the node gives `IS_DIRECTORY` for a directory and `INVALID` for a link. A connection to a socket node cannot exist, because `Open` refuses one.

### Locks

A lock belongs to the owner number of the connection that took it: a number from a counter, never used again. It covers the bytes `start` up to, and not including, `start + length`, and `length` 0 covers everything from `start` on. Locks are advisory: `Read`, `Write` and the other calls ignore them. Two locks conflict when their owners differ, their ranges overlap and at least one is exclusive. A new lock of an owner replaces the owner's own locks on the range it covers, and cuts those that overlap it, so a shared lock of a part of an exclusive lock turns that part shared, and a lock that covers two of the owner's locks replaces both. There is no deadlock check.

```mermaid
flowchart TD
    A["Lock arrives"] --> B{"Another owner holds a conflicting lock?"}
    B -- "no" --> C["Own locks on the range are cut, the lock is added, reply OK"]
    B -- "yes, wait is false" --> D["Reply WOULD_BLOCK"]
    B -- "yes, wait is true" --> E["A task waits and the connection serves other calls"]
    E --> F{"A lock of the file goes, or the connection ends"}
    F -- "a lock goes" --> B
    F -- "the connection ended" --> G["Reply IO, which no one reads"]
```

`Unlock` and the end of a connection wake every task that waits for a lock of the file. The end of a connection releases all of its locks on the node, over the whole range, and then the waiting tasks of that connection end with `IO`. A waiting `Lock` counts as outstanding until it is answered, so a connection with 64 of them is not read until one is answered, and its `Unlock` and the close of its channel wait too.

## Operations

### `Read`

```text
Read(offset: u64, count: u32) -> (data: vector<u8, 32768>) error Error
```

Ordinal 10.

| Field | Value |
|---|---|
| Parameters | `count` is cut to 32768. `data` has the bytes from `offset` up to the smaller of `offset + count` and the size; it is empty when `offset` is at or past the size, and for a file that has no memory yet. |
| Access | `READ` on the connection, and the node's access list. Policy file: `data-dependent:mikros_acl::permits`. |
| Effects | None. The `accessed` time does not change. The bytes are read out of the memory object into a buffer of the reply. |

| Error | Returned when | State after |
|---|---|---|
| `ACCESS_DENIED` | The connection lacks `READ`, or the access list refuses the subject. | Nothing changed. |
| `IS_DIRECTORY`, `INVALID` | The node is a directory, or a link. | Nothing changed. |
| `IO` | The kernel cannot read the memory object. | Nothing changed. |

### `ReadNext`

```text
ReadNext(count: u32) -> (data: vector<u8, 32768>) error Error
```

Ordinal 27. As `Read` at the connection's offset, which then grows by the number of bytes returned. The errors and the access are those of `Read`, and the offset stays after an error.

### `Write`

```text
Write(offset: u64, data: vector<u8, 32768>) -> (written: u32) error Error
```

Ordinal 11.

| Field | Value |
|---|---|
| Parameters | `offset` plus the length of `data` may be at most `i64::MAX`. |
| Access | `WRITE` on the connection, and the node's access list. Policy file: `data-dependent:mikros_acl::permits`. |
| Effects | The file's memory object grows to hold the end, if it must, and gets `data`. A gap between the old end and `offset` reads as zero. The size becomes the larger of the old size and the end. The `modified` and `changed` times become now, and watchers get `MODIFIED`. The first write makes the memory object and charges it, as [Memory and budgets](memory.md#budgets) says. `written` is the length of `data`. A write of no bytes changes no data and still sets the times and sends the event. |

| Error | Returned when | State after |
|---|---|---|
| `ACCESS_DENIED` | The connection lacks `WRITE`, or the access list refuses the subject. | Nothing changed. |
| `IS_DIRECTORY`, `INVALID` | The node is a directory, or a link. | Nothing changed. |
| `TOO_BIG` | The end is above `i64::MAX`. | Nothing changed. |
| `BUSY` | The file is run from a memory object that is in use, as [Memory and budgets](memory.md#running-a-file) describes. A write of no bytes passes. | Nothing changed. |
| `NO_SPACE` | The kernel refuses to make the memory object or to make it larger, for example when the end is above the largest memory object. | The size is unchanged. |
| `IO` | The kernel cannot write the memory object, for example because the budget cannot pay for a page, or the paged object cannot be resized. | The size is unchanged. The chunks that were written before the failure stay in the memory object, and those below the old size are visible. |

### `Append`

```text
Append(data: vector<u8, 32768>) -> (offset: u64) error Error
```

Ordinal 12. As `Write` at the size the file has when the call is handled, and `offset` is where the data went. The offset of the connection does not move. The errors are those of `Write`, with `TOO_BIG` when the size plus the length of `data` is above `i64::MAX`.

### `WriteNext`

```text
WriteNext(data: vector<u8, 32768>) -> (written: u32) error Error
```

Ordinal 28. As `Write` at the connection's offset, or at the end of the file when the connection was opened with `APPEND`. The offset then becomes the place where the data started plus its length. The offset stays after an error, and the errors are those of `Write`.

### `Truncate`

```text
Truncate(size: u64) -> () error Error
```

Ordinal 13.

| Field | Value |
|---|---|
| Parameters | `size` may be at most `i64::MAX`. |
| Access | `WRITE` on the connection, and the node's access list. Policy file: `data-dependent:mikros_acl::permits`. |
| Effects | A larger size makes the memory object cover it, and the new bytes read as zero. A smaller size first trims the paged object that clients map, then the memory object, and sets the rest of the last page to zero, so that a later growth reads zero. The size becomes `size`. The `modified` and `changed` times become now and watchers get `MODIFIED`, also when the size does not change. |

| Error | Returned when | State after |
|---|---|---|
| `ACCESS_DENIED`, `IS_DIRECTORY`, `INVALID`, `BUSY` | As `Write`. | Nothing changed. |
| `TOO_BIG` | `size` is above `i64::MAX`. | Nothing changed. |
| `NO_SPACE` | The kernel refuses to make the memory object or to make it larger. | The size is unchanged. |
| `IO` | The paged object cannot be resized, or the kernel refuses to shrink the memory object. | The size is unchanged. After a failed shrink the paged object has its old size again. |

### `Seek`

```text
Seek(offset: i64, origin: SeekOrigin) -> (position: u64) error Error
```

Ordinal 19.

| Field | Value |
|---|---|
| Parameters | The new offset is the base plus `offset`: 0 for `START`, the connection's offset for `CURRENT` and the file's size for `END`. A position past the end is allowed. |
| Access | None. Policy file: `public`. |
| Effects | The connection's offset becomes `position`. |

| Error | Returned when | State after |
|---|---|---|
| `INVALID` | The node is not a file, `origin` is not one of the three values, or the new offset is below 0 or above `u64::MAX`. | The offset is unchanged. |

### `GetMemoryObject`

```text
GetMemoryObject(flags: MemoryFlags) -> (memory: handle<MemoryObject>) error Error
```

Ordinal 14.

| Field | Value |
|---|---|
| Parameters | `flags` has `WRITE` for a handle that can write, `EXECUTE` for one to run from, and `PRIVATE` for a copy-on-write clone. Without `PRIVATE` the handle is for the file's paged object. |
| Access | The call needs `READ`, or else `EXECUTE`, on the connection and in the access list. `EXECUTE` in `flags` needs `EXECUTE` there, and `WRITE` in `flags` needs `WRITE`, with or without `PRIVATE`. Policy file: `data-dependent:mikros_acl::permits`. |
| Effects | The handle has `DUPLICATE`, `TRANSFER`, `MAP` and `INSPECT`, `READ` when the connection and the list allow `READ` whether or not it was asked for, and `WRITE` and `EXECUTE` when `flags` has them. A file that has no memory object gets one first, which covers the file's size and at least one page. The paged object and its rules are in [Memory and budgets](memory.md#paged-objects). With `PRIVATE` the handle is a clone of the memory object as it is, its changes stay in the clone, and the clone is not counted in the run rules. |

| Error | Returned when | State after |
|---|---|---|
| `ACCESS_DENIED` | The connection and the list allow neither `READ` nor `EXECUTE`, or lack the right that `flags` names. | Nothing changed. |
| `IS_DIRECTORY`, `INVALID` | The node is a directory, or a link. | Nothing changed. |
| `BUSY` | `WRITE` without `PRIVATE`, and a handle to run from is in use. Or `EXECUTE` without `PRIVATE`, and a handle with `WRITE` is in use. | Nothing changed. |
| `NO_SPACE` | The memory object, the paged object or the clone cannot be made. | The file is unchanged, and it keeps a memory object that was made. |
| `IO` | The server has no pager, a handle cannot be made, or the paged object cannot take the file's size. | As `NO_SPACE`. |

### `GetRevocableMemoryObject`

```text
GetRevocableMemoryObject(flags: MemoryFlags) -> (memory: handle<MemoryObject>, control: client_end<MemoryRevocation>) error Error
```

Ordinal 33. Always `NOT_SUPPORTED`, with no check of the rights. Policy file: `data-dependent:mikros_acl::permits`.

### `CloneRange`

```text
CloneRange(source: client_end<Node>, source_offset: u64, offset: u64, length: u64) -> () error Error
```

Ordinal 15. Always `NOT_SUPPORTED`, with no check of the rights, and `source` is closed. Policy file: `data-dependent:mikros_acl::permits`.

### `Lock`

```text
Lock(kind: LockKind, start: u64, length: u64, wait: bool) -> () error Error
```

Ordinal 16.

| Field | Value |
|---|---|
| Parameters | `length` 0 means to the end of the file and beyond. |
| Access | `READ` on the connection for `SHARED` and `WRITE` for `EXCLUSIVE`, and nothing else: the access list is not consulted. Policy file: `data-dependent:mikros_acl::permits`. |
| Blocks | With `wait` it waits until no other owner's lock conflicts. The connection's other calls, `Unlock` included, are served meanwhile. The wait ends with the connection. |
| Effects | The connection's owner holds the lock, as the Model describes. |

| Error | Returned when | State after |
|---|---|---|
| `IS_DIRECTORY`, `INVALID` | The node is a directory, or a link. Checked first. | Nothing changed. |
| `INVALID` | `kind` is neither value, or `start + length` overflows. | Nothing changed. |
| `ACCESS_DENIED` | The connection lacks the right for `kind`. | Nothing changed. |
| `WOULD_BLOCK` | A lock of another owner conflicts, and `wait` is false. | Nothing changed. |
| `IO` | The connection ended while the call waited. | The owner's locks are gone. |

### `Unlock`

```text
Unlock(start: u64, length: u64) -> () error Error
```

Ordinal 17.

| Field | Value |
|---|---|
| Access | None: no right is checked. Policy file: `data-dependent:mikros_acl::permits`. |
| Effects | The connection's locks on the range are cut away or removed, and every task that waits for a lock of the file wakes to try again. Nothing is returned when there was none. |

| Error | Returned when | State after |
|---|---|---|
| `IS_DIRECTORY`, `INVALID` | The node is a directory, or a link. | Nothing changed. |
| `INVALID` | `start + length` overflows. | Nothing changed. |

## Behavior

A write, a truncation and `Open` with `TRUNCATE` go through `File::write` and `File::truncate`, which first ask whether the file is run from a memory object that is in use. A write then makes the memory object cover the end and copies the bytes in, and a truncation resizes the memory object. A read takes the bytes out of the memory object into a new buffer, so a reply to `Read` costs one copy out of the object and the copy of the message. The calls of one connection are handled one at a time, in the order they arrive, except the waiting `Lock`.

## Failure modes

| Failure | Cause | Effect | Recovery |
|---|---|---|---|
| A write is refused for space | The budget cannot charge a page, or the memory object cannot grow | `IO` for a page that cannot be charged and `NO_SPACE` for a memory object that cannot be made or grown. The size is unchanged. | Remove or truncate files that the budget pays for. A new budget applies only to memory objects made after it. |
| A file is busy | A memory object to run from is in use, or one to write is in use when another is asked to run from | `BUSY` for the change or the handle | Wait until the clients let go of the object. |
| A lock waits for ever | The holder never unlocks and its connection stays open | The waiting call stays outstanding. At 64 of them the connection is not read. | The holder unlocks or closes its connection. |

## Security considerations

- A connection without a subject, which `GetRoot` gives, passes every access list. A connection with a subject of a user other than 0 and a node with an extended access list are checked per call, and a node without one is not checked at all, whatever its mode says.
- `Lock` and `Unlock` check only the connection's rights, so an access list does not stop a subject whose connection has `READ` from taking a shared lock, and one whose connection has `WRITE` from taking an exclusive lock that holds up other owners.
