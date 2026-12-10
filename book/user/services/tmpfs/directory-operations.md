---
title: tmpfs directory operations
description: How tmpfs resolves paths, creates, lists, removes, renames and links nodes, and how links and sockets work, with the card of each operation on names.
---

## Overview

A directory of tmpfs holds names that lead to nodes: files, directories, symbolic links and sockets. A node can have several names, and the tree knows each name's directory. This page describes how a path is resolved, how a case-insensitive connection finds a name, how a node is made and goes, and the cards of the operations on names: `Open`, `ReadDirectory`, `Unlink`, `GetToken`, `Rename`, `Link`, `Exchange`, `CreateSymlink`, `ReadLink`, `BindSocket` and `ConnectSocket`.

The tree is the module `memfs`, which has no knowledge of connections, rights or watches: the connection code of `service::node` checks rights and access lists, asks the tree, and then tells the watchers, as [Watchers](watchers.md) describes. [The tmpfs reference](reference.md) has the limits and the error values. [File operations](file-operations.md) is about the content of files.

## Model

Every node has a number, its inode, from a counter that starts at 2 and never goes back, so a number is not reused. The root is 1. A node has a mode, an owner, an access list and, for a directory, a default list, four times, and the list of its names, each a pair of a directory and a name. A directory has one name, except the root, which has none, because `Link` refuses directories and `Rename` moves the one name. The link count of a directory is 2 plus its subdirectories.

A directory keeps its entries under a cookie that it hands out when the entry is added, and lists them in the order of their cookies. A moved or exchanged entry gets a new cookie. A name is at most 255 bytes and is not empty, `.` or `..`, and holds neither `/` nor NUL.

### Resolving a path

`Open` and `SetBudget` resolve a path from a directory. The whole path is checked first, component by component, and the first fault decides: an empty path, a path that starts with `/`, or an empty component, which is also what a second `/` at the end makes, give `INVALID`, a `..` gives `ACCESS_DENIED`, and a component of more than 255 bytes gives `NAME_TOO_LONG`. One final `/` is dropped and means that a directory is wanted. Then the components are followed in order, and `.` is skipped.

- A component is looked up by its exact name in the directory reached. A missing last component is reported with its parent so that `Open` can create it; a missing component before the last gives `NOT_FOUND`, and a component that is not a directory but is followed by another gives `NOT_DIRECTORY`.
- A symbolic link is followed, also as the last component, unless `NO_FOLLOW` is set and it is last. More than 40 links give `LOOP`. A link whose target is relative and never climbs above the directory that the walk started from is replaced by its components, which are walked next, with `..` stepping back to the directory above. Any other link, with an absolute target or one that climbs above the start, ends the walk with a redirect: the target joined with the components that remain, separated by `/`.
- On a case-insensitive lookup a name that no entry has exactly is looked up under simple case folding of Unicode 16.0.0, and the first entry in listing order that equals it is the one found. A last component found only that way gives `EXISTS` when `CREATE` is set.

### Case-insensitive connections

`Open` with `CASE_INSENSITIVE` resolves its path as above and serves the new connection as case-insensitive. The flag of one call decides for that call: a case-insensitive connection that opens a node without the flag resolves the path exactly and gives the new connection exact names. `Clone` and `Restrict` keep the setting. On a case-insensitive connection `Unlink`, `Rename`, `Link`, `Exchange` and `ConnectSocket` find the name as above and use the entry's own name, and `CreateSymlink`, `BindSocket` and `Link` refuse a new name that equals an existing one under folding with `EXISTS`.

### Making and removing nodes

A new node gets the owner of the connection's subject, or 0 without one, times of now, and the mode and lists that [Access control](access.md#default-lists) describes. A node is removed from the tree when it has no name and no connection holds it: `Unlink` takes away the last name and drops the node at once if no connection holds it, and the end of the last connection drops a node that has no name. A node with names and no connection stays.

```mermaid
stateDiagram-v2
    [*] --> Named: Open with CREATE, CreateSymlink, BindSocket
    Named --> Named: Link, Rename, Unlink of another name
    Named --> Unnamed: Unlink of the last name, or a Rename that replaces it
    Unnamed --> Unnamed: a connection still holds it
    Unnamed --> [*]: the last connection ends, or none held it
```

## Operations

### `Open`

```text
Open(path: string<4096>, flags: OpenFlags, mode: u32, rights: Rights, node: server_end<Node>) -> (type: NodeType, redirect: string<4096>?) error Error
```

Ordinal 20.

| Field | Value |
|---|---|
| Parameters | `path` is at most 4096 bytes. `mode` is the mode of a node that the call makes, its bits `0o7777`. `rights` is the rights of the new connection. The flags are as the type lists. |
| Access | The connection must hold every bit of `rights`. Making a node needs `WRITE` on the connection and in the access list of the directory that will hold it, and `TRUNCATE` needs `WRITE` on the connection and in the file's list. Nothing else is checked: the lists of the opened node and of the directories on the way are not consulted, and each call on the new connection checks the node. Policy file: `data-dependent:mikros_acl::permits`. |
| Effects | A task serves `node` with `rights`, the connection's subject, `APPEND` from the flags and case folding from `CASE_INSENSITIVE`. `type` is the node's type. When the walk ends in a redirect, `type` is `SYMLINK`, `redirect` has the path, and no connection is made: `node` is closed. With `CREATE` and a missing last component a file is made, or with `DIRECTORY` a directory, and watchers of the parent get `CREATED`. With `TRUNCATE` a file gets the size 0 and its watchers get `MODIFIED`, and its times stay. `TRUNCATE` on anything but a file is ignored. |

| Error | Returned when | State after |
|---|---|---|
| `ACCESS_DENIED` | `rights` has a bit that the connection lacks. | Nothing changed. |
| `NOT_DIRECTORY` | The connection is not to a directory. | Nothing changed. |
| `INVALID`, `ACCESS_DENIED`, `NAME_TOO_LONG`, `NOT_FOUND`, `NOT_DIRECTORY`, `LOOP`, `EXISTS` | The resolution fails, as [Resolving a path](#resolving-a-path) says. | Nothing changed. |
| `NOT_FOUND` | The last component is missing and `CREATE` is not set. | Nothing changed. |
| `ACCESS_DENIED`, `INVALID` | The component is missing, `CREATE` is set, and the connection or the list of the directory lacks `WRITE`, or the name holds NUL. | Nothing changed. |
| `EXISTS` | The node exists and `CREATE` and `EXCLUSIVE` are set. | Nothing changed. |
| `NOT_DIRECTORY` | `DIRECTORY` is set or the path ends in `/`, and the node is not a directory. This is checked after the node is made. | A node that the call made stays, with its `CREATED` event: `CREATE` with a final `/` and no `DIRECTORY` makes a file and then fails. |
| `INVALID` | The node is a socket. | Nothing changed. |
| `ACCESS_DENIED`, `BUSY`, `IO` | `TRUNCATE` on a file: the connection or the list lacks `WRITE`, the file is run from a memory object that is in use, or the paged object cannot be resized. | A node that the call made stays. |

### `ReadDirectory`

```text
ReadDirectory(cookie: u64, attributes: bool) -> (entries: vector<DirEntry, 64>, next: u64) error Error
```

Ordinal 21.

| Field | Value |
|---|---|
| Parameters | `cookie` is 0 at first and then the `next` of the last reply. |
| Access | `READ` on the connection, and the node's access list. Policy file: `data-dependent:mikros_acl::permits`. |
| Effects | None. `entries` has up to 64 entries whose cookies are at least `cookie`, in cookie order, each with its name, type and inode, and its attributes when `attributes` is true. `next` is the cookie after the last entry returned, or `cookie` when none is. The entries `.` and `..` do not exist. A reply with no entries ends the listing. An entry that is added while a listing runs shows if it comes after the position, and one that is removed no longer shows. A `Rename` or `Exchange` gives the entry a new cookie at the end, so an entry that was listed under its old name can be listed again under its new one later in the same listing. |

| Error | Returned when | State after |
|---|---|---|
| `ACCESS_DENIED` | The connection lacks `READ`, or the access list refuses the subject. | Nothing changed. |
| `NOT_DIRECTORY` | The node is not a directory. | Nothing changed. |

### `Unlink`

```text
Unlink(name: string<255>, directory: bool) -> () error Error
```

Ordinal 22.

| Field | Value |
|---|---|
| Parameters | `directory` says that the entry must be an empty directory; false says that it must be anything else. |
| Access | `WRITE` on the connection, and the access list of this directory. Policy file: `data-dependent:mikros_acl::permits`. |
| Effects | The entry goes, and the directory's `modified` and `changed` times and the node's `changed` time become now. Watchers of the directory get `REMOVED` with the entry's name. When it was the node's last name, its watchers get `SELF_REMOVED` and the node is dropped unless a connection holds it. |

| Error | Returned when | State after |
|---|---|---|
| `ACCESS_DENIED` | The connection lacks `WRITE`, or the list refuses the subject. | Nothing changed. |
| `NOT_DIRECTORY` | The connection is not to a directory, or `directory` is true and the entry is not a directory. | Nothing changed. |
| `NOT_FOUND` | No entry has the name. | Nothing changed. |
| `IS_DIRECTORY` | `directory` is false and the entry is a directory. | Nothing changed. |
| `NOT_EMPTY` | `directory` is true and the directory has entries. | Nothing changed. |

### `GetToken`

```text
GetToken() -> (token: Token) error Error
```

Ordinal 23.

| Field | Value |
|---|---|
| Access | `WRITE` on the connection. The access list is not consulted. Policy file: `public`. |
| Effects | A new event object is made. The reply carries a handle to it with `DUPLICATE`, `TRANSFER` and `INSPECT`. The server keeps the object for good and records its kernel object ID as the name of this directory. `Rename`, `Link` and `Exchange` take such a handle as their target. A token stays valid while its directory exists in the tree. |

| Error | Returned when | State after |
|---|---|---|
| `ACCESS_DENIED` | The connection lacks `WRITE`. | Nothing changed. |
| `NOT_DIRECTORY` | The node is not a directory. | Nothing changed. |
| `IO` | The kernel cannot make the event, inspect it or duplicate its handle. | Nothing changed. |

### `Rename`

```text
Rename(name: string<255>, target: Token, new_name: string<255>) -> () error Error
```

Ordinal 24.

| Field | Value |
|---|---|
| Parameters | `target` names the directory that receives the entry. `name` is the entry of this directory and `new_name` its name there. |
| Access | `WRITE` on the connection, and the access list of this directory and then that of the target. Policy file: `data-dependent:mikros_acl::permits`. |
| Effects | The entry moves to `new_name` in the target. An entry of that name is replaced: a file by a non-directory, an empty directory by a directory. The two directories' times and the node's `changed` time become now. On a case-insensitive connection an entry that equals `new_name` under folding without being it is replaced and the moved entry takes `new_name`, and the moved entry itself only changes its case. Watchers get `MOVED_FROM` and `MOVED_TO` with one cookie, `SELF_MOVED` for the node, and `SELF_REMOVED` for a replaced node whose last name went. |

| Error | Returned when | State after |
|---|---|---|
| `ACCESS_DENIED` | The connection lacks `WRITE`, or the list of this directory or of the target refuses the subject. | Nothing changed. |
| `CROSS_DEVICE` | `target` is not a token of this server, or its directory is gone. | Nothing changed. |
| `NOT_DIRECTORY`, `NOT_FOUND` | The connection is not to a directory, or no entry has `name`. | Nothing changed. |
| `INVALID` | `new_name` is empty, `.`, `..`, or holds `/` or NUL. | Nothing changed. |
| `INVALID` | A directory would move into itself or below itself. | Nothing changed. |
| `IS_DIRECTORY`, `NOT_DIRECTORY`, `NOT_EMPTY` | The entry is not a directory and the target is, or it is and the target is not, or the target directory has entries. | Nothing changed. |

When `name` and `new_name` are two names of one node, nothing moves, and the events are sent all the same.

### `Link`

```text
Link(name: string<255>, target: Token, new_name: string<255>) -> () error Error
```

Ordinal 25.

| Field | Value |
|---|---|
| Access | As `Rename`. Policy file: `data-dependent:mikros_acl::permits`. |
| Effects | The node of `name` gets the further name `new_name` in the target's directory. The target directory's times and the node's `changed` time become now. Watchers of the target directory get `CREATED`, and those of the node and of every directory that names it get `ATTRIBUTES`. |

| Error | Returned when | State after |
|---|---|---|
| `ACCESS_DENIED`, `CROSS_DEVICE`, `NOT_DIRECTORY`, `NOT_FOUND` | As `Rename`. | Nothing changed. |
| `EXISTS` | The target holds `new_name`, or on a case-insensitive connection an entry that equals it under folding. | Nothing changed. |
| `INVALID` | `new_name` is empty, `.`, `..`, or holds `/` or NUL. | Nothing changed. |
| `IS_DIRECTORY` | The entry is a directory. | Nothing changed. |

### `Exchange`

```text
Exchange(name: string<255>, target: Token, other_name: string<255>) -> () error Error
```

Ordinal 40.

| Field | Value |
|---|---|
| Access | As `Rename`. Policy file: `data-dependent:mikros_acl::permits`. |
| Effects | Each of the two entries leads to the node that the other led to, and the node's name and directory are updated. Both directories' times and both nodes' `changed` times become now. For each node watchers get `MOVED_FROM` at its old directory and `MOVED_TO` at its new one with a cookie of its own, and `SELF_MOVED`. When both names lead to one node nothing moves, and the events are sent all the same. |

| Error | Returned when | State after |
|---|---|---|
| `ACCESS_DENIED`, `CROSS_DEVICE`, `NOT_DIRECTORY` | As `Rename`. | Nothing changed. |
| `NOT_FOUND` | No entry of this directory has `name`, or none of the target has `other_name`. | Nothing changed. |
| `INVALID` | A directory would go into itself or below itself. | Nothing changed. |

### `CreateSymlink`

```text
CreateSymlink(name: string<255>, target: string<4096>) -> () error Error
```

Ordinal 26.

| Field | Value |
|---|---|
| Parameters | `target` is kept as given, and is not looked at when the link is made. |
| Access | `WRITE` on the connection, and the access list of this directory. Policy file: `data-dependent:mikros_acl::permits`. |
| Effects | A link of mode `0o777`, changed by a default list of the directory, is added. Its size is the length of `target`. Watchers get `CREATED`. |

| Error | Returned when | State after |
|---|---|---|
| `ACCESS_DENIED` | The connection lacks `WRITE`, or the list refuses the subject. | Nothing changed. |
| `INVALID` | `target` is empty, or `name` is empty, `.`, `..`, or holds `/` or NUL. | Nothing changed. |
| `EXISTS` | The directory holds `name`, or on a case-insensitive connection an entry that equals it under folding. | Nothing changed. |
| `NOT_DIRECTORY` | The node is not a directory. | Nothing changed. |

### `ReadLink`

```text
ReadLink() -> (target: string<4096>) error Error
```

Ordinal 18. Needs `READ` on the connection and in the node's access list, else `ACCESS_DENIED`, and gives `INVALID` for a node that is not a link. The reply is the target as it was given. A connection to a link comes from `Open` with `NO_FOLLOW`. Policy file: `data-dependent:mikros_acl::permits`.

### `BindSocket`

```text
BindSocket(name: string<255>, mode: u32, listener: client_end<SocketListener>) -> () error Error
```

Ordinal 31.

| Field | Value |
|---|---|
| Parameters | `mode` has its bits `0o7777` stored. `listener` is the endpoint that connections are sent to. |
| Access | As `CreateSymlink`. Policy file: `data-dependent:mikros_acl::permits`. |
| Effects | A socket node holding `listener` is added. Watchers get `CREATED`. The node stays when the listener closes. |

| Error | Returned when | State after |
|---|---|---|
| `ACCESS_DENIED`, `EXISTS`, `NOT_DIRECTORY` | As `CreateSymlink`. | Nothing changed. `listener` is closed. |
| `INVALID` | `name` is empty, `.`, `..`, or holds `/` or NUL. | Nothing changed. `listener` is closed. |

### `ConnectSocket`

```text
ConnectSocket(name: string<255>, type: SocketType, connection: handle<Channel>) -> () error Error
```

Ordinal 32.

| Field | Value |
|---|---|
| Parameters | `connection` is the channel that goes to the listener, and `type` is passed on. |
| Access | `WRITE` on the connection. The access list is not consulted. Policy file: `data-dependent:mikros_acl::permits`. |
| Effects | tmpfs sends `SocketListener.Accept` (ordinal 1, no reply) with `connection` and `type` to the listener of the socket node. It keeps no connection. |

| Error | Returned when | State after |
|---|---|---|
| `ACCESS_DENIED` | The connection lacks `WRITE`. | Nothing changed. |
| `NOT_DIRECTORY`, `NOT_FOUND` | The connection is not to a directory, or no entry has `name`. | Nothing changed. |
| `INVALID` | The entry is not a socket. | Nothing changed. |
| `REFUSED` | The listener's channel is closed. | `connection` is closed. |
| `WOULD_BLOCK` | The listener's channel cannot take the message for another reason, for example a full queue. | `connection` is closed. |

## Failure modes

| Failure | Cause | Effect | Recovery |
|---|---|---|---|
| Nodes that are never dropped | A client makes entries in a directory that was unlinked while a connection to it was open | The directory node goes when its last connection ends, and the entries that it held stay in the tree with no way to reach them, with their memory. | None. A restart of tmpfs loses every file. |
| Tokens that are never freed | Each `GetToken` keeps an event object and a record | The handle table and the record table of tmpfs grow with every call. | None. |
| A socket has no listener | The listener closed | `ConnectSocket` gives `REFUSED`. The node stays. | `Unlink` the node and bind a new one. |

## Security considerations

- A path cannot climb out of the directory it starts from: `..` is refused in a path, and a link whose target would climb above the start is not followed but comes back as a redirect that the client resolves itself.
- `Rename`, `Link` and `Exchange` need `WRITE` on both directories for the connection and for the subject, and the token only names the directory: holding a token gives no right.
- `Open` does not look at the access list of the node it opens, so a subject that the list refuses still gets a connection, and the calls on it that check the list fail with `ACCESS_DENIED`.
