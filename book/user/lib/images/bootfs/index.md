---
title: The boot file system library
description: The bootfs library builds a read-only tree of nodes from the boot image or a ustar archive, resolves paths in it and serves it as a file system of the protocol Node.
---

## Overview

The boot image holds the programs that start before any file system exists. `mikros-bootfs` turns it into a tree of nodes, resolves paths in the tree, and, on Mikros, serves the tree with the protocol `mikros.fs.Node`, so that a program that lives in the boot image can be opened, read and mapped like a file anywhere else. The tree is built from either of two inputs: the image of [the boot image library](../index.md#the-boot-image-bootimage), whose modules become files under `system`, or a ustar archive, which the tests use. Everything in the tree is read-only.

The tree and its resolution build on the host. The server is only for Mikros and uses `mikros-rt` and the [access lists](../index.md#access-lists-acl). The process manager serves the boot file system with it, and the test init does.

## Model

### The tree

Node 0 is the root, and the inode of a node is its index plus 1. A node is a directory (a map from names, sorted, to nodes), a file (an offset and a size in the image) or a symbolic link (its target bytes), with a mode, an owner, a modification time in seconds and a link count. A name is at most `NAME_MAX` = 255 bytes.

### Building the tree

From modules: each module's path is placed under `system`, so that the module `bin/shell` is the file `system/bin/shell`. The missing directories are made. A module whose parent is not a directory, or whose name is already there, is skipped. A file has the mode `0o555`, owner 0 and time 0; after all modules every directory, the root included, has the mode `0o555`. The path of a module is split at `/` without dropping empty or `.` parts.

From an archive: the members are read in order, and a member with no path components names the root, whose attributes it sets. A directory member that exists only sets the attributes of the directory. A file or symbolic link is a new node; a hard link names an existing node that is not a directory, found without following links, and shares it. Missing parents are made as directories with the mode `0o755`, owner 0 and time 0. A member is skipped when something that is not a directory is in the way of its parent, and so is a hard link whose target is missing, and a member of a type that the library does not read; a member skipped for its parent is recorded with the directory type flag, whatever its type. A member with no path components that is not a directory is ignored. A name that is replaced loses a link on the old node and the new one has one. The skipped members are kept with their type flags, and the server logs each as a warning. A boot image whose index is invalid gives an empty root and logs nothing; the tree is made from the image when it starts with the magic `MIKROSBM`, and from an archive otherwise.

### The ustar reader

A block is 512 bytes. A header has the name (100 bytes), the mode, the user, the size and the time in octal, the type, the link name (100 bytes) and a prefix (155 bytes) that goes before the name. Numbers skip leading spaces and take octal digits to the first other byte; no digits, or an overflow, is a failure, which for the mode, the user and the time gives 0 and for the size ends the read. The types are `0`, NUL and `7` for a file, `1` a hard link, `2` a symbolic link, `5` a directory, and anything else is skipped. The mode keeps its bits to `0o7777`, and the user is cut to 32 bits. A hard link, a symbolic link and a directory have no data, whatever their size says. The data is padded to a block. The read ends at an all-zero block, at a header that does not fit the image, at a size that cannot be read, and at data that does not fit the image. The library does not check the `ustar` magic or the checksum of a header, and does not read the long-name records of GNU and pax, which are skipped.

## Behavior

### Resolving a path

`resolve(dir, path, no_follow)` walks a relative path from a directory node, in this order:

1. An empty path, or one that starts with `/`, is `Invalid`.
2. The path is split at `/`, and one empty last part is dropped. Each part is checked: an empty one is `Invalid`, `..` is `AccessDenied`, and one over 255 bytes is `NameTooLong`. A `.` is allowed.
3. The walk takes each part: a `.` stays; a name that is not in the current directory is `NotFound`; a current node that is not a directory is `NotDirectory`.
4. A symbolic link as the last part, with `no_follow`, is the result. Otherwise the link is followed, at most `LINKS_MAX` = 40 times (`Loop` beyond). A target that stays inside the directory where the resolution started (it is relative, non-empty, and its `..` never rise above that directory, counted from the depth the walk has reached) is walked as part of the path; any other target is returned as a redirect, the target and the rest of the path.
5. At the end the node is the result.

`..` is never taken from a path: it only occurs in the targets of links. `read_directory(dir, cookie, count)` lists the entries in name order from the position that the cookie names, and returns the next cookie.

## The server

The server serves `mikros.fs.Node` on the executor, one connection for each node with its rights. It maps the boot image into the process read-only and starts a pager thread, which answers the page requests of the memory objects that it gives out. A pager thread has a stack of 64 KiB.

| Item | Value |
|---|---|
| The size of a read | At most 32768 bytes |
| The entries of a directory read | At most 64 |
| The block size reported | 512 |
| The file system type reported | `bootfs`, with a total of the image's length, nothing free, read only |

| Method | Behavior |
|---|---|
| `GetAttributes` | The kind, the size (a symbolic link's target length), the allocated size rounded to 512, the inode, the links, and the four times, each the node's time in nanoseconds |
| `Read`, `ReadNext`, `Seek` | `Read` needs `READ`; a directory is `IsDirectory`, a link `Invalid`; the count is cut to 32768 and the offset to the size. `ReadNext` reads at the cursor and advances it. `Seek` needs no right and is for files only (`Invalid` otherwise, for an unknown origin and for a negative result); a position past the end is allowed. |
| `Open` | Needs the rights asked; the connection must be a directory (`NotDirectory`). The path is resolved with `NO_FOLLOW` when the flags say so; a redirect is answered as a link with the target. A missing name with `CREATE` is `AccessDenied` without `WRITE` and `ReadOnly` with it. `CREATE` with `EXCLUSIVE` on a node that exists is `Exists`. `DIRECTORY` on a node that is not a directory is `NotDirectory`. `TRUNCATE` is refused as a write. |
| `ReadDirectory`, `ReadLink` | Need `READ`. A directory read gives up to 64 entries, with attributes when asked, and `NotDirectory` for a node that is not a directory. A link read gives the target, `Invalid` for a node that is not a link. |
| `GetMemoryObject` | Needs `READ` or `EXECUTE`. A directory is `IsDirectory` and a link `Invalid`. The flag `EXECUTE` needs the connection's `EXECUTE` right; `WRITE` needs the `WRITE` right, and without `PRIVATE` it is refused as a write. A `PRIVATE` object is a copy of the file's bytes in whole pages. Any other object is paged from the image, read-only, with the rights asked. A failure is `Io`. |
| `GetAcl` | The entries of the mode of the node (`of_mode`); for the default list, an empty list for a directory and `NotDirectory` for a file |
| `Clone` | A connection to the same node with the rights asked, which `Clone` requires (`AccessDenied` otherwise); the `bound` flag is kept |
| `Restrict` | A connection to the same node with the same rights and `bound` set; `BadState` when the connection is already bound |
| `Access` | The connection's rights, with no list checked |
| `Sync` | An empty success |
| `QueryFilesystem` | The attributes of the file system |
| `SetOwner`, `SetAcl` | `AccessDenied` without `WRITE`, `NotSupported` with it |
| `Lock`, `Unlock`, `Watch`, `Unwatch`, `GetRevocableMemoryObject` | `NotSupported` |
| `Exchange`, `SetAttributes`, `Write`, `Append`, `Truncate`, `WriteNext`, `CloneRange`, `Unlink`, `GetToken`, `Rename`, `Link`, `CreateSymlink`, `BindSocket`, `ConnectSocket` | `ReadOnly` for a connection with `WRITE`, `AccessDenied` for one without |

The server also answers its caller, the process manager, with `executable(path)`: `NotFound` when the path does not resolve, and `AccessDenied` when the node is not a file or has no execute bit in its mode (`0o111`); otherwise the file's bytes, a paged object with `READ` and `EXECUTE`, whether the file lies in `system`, and its offset. `private_range` makes a private copy of a range of a file, in whole pages with zeros after the file's end, for a writable segment of a program.

The server's own interface, for the process manager and the tests, has `serve_root` (the root node with rights), `serve_directory(path)`, `subtree(path)` (every node below a directory, each directory before its content, with no link followed), `exists`, `file`, `lies_in(path, dir)` and `same_file`, besides `executable` and `private_range`.

The pager thread reads a packet of the pager type 3 with the operation 1 (read): the node, the offset and the length are in the packet. It copies the bytes of the file, cut at the file's size, into a new object and supplies the pages. A node that it does not know is ignored, and a failure to supply is logged and answered with a failed operation.

## Invariants

- The tree is never changed after it is built.
- A path that resolves never leaves the directory it started from: `..` is refused, and a link target that would go above that directory is returned as a redirect.
- At most 40 links are followed for one path.
- A connection's rights bound what it can ask: an `Open`, `Clone` or `GetMemoryObject` with a right that the connection lacks is `AccessDenied`.

## Failure modes

| Failure | Cause | Effect | Recovery |
|---|---|---|---|
| A module or member is skipped | Its parent is not a directory, its name is taken, or its type is unknown | It is not in the tree and the server logs a warning | Build the image again |
| A path is refused | It is empty or absolute, has an empty part, `..` or a part over 255 bytes | `Invalid`, `AccessDenied` or `NameTooLong` | Give a valid path |
| A link loop | More than 40 links | `Loop` | None |
| A write is tried | Any method that changes a node | `ReadOnly` or `AccessDenied` | None: the tree is read-only |
| A page cannot be supplied | The pager fails | The operation is failed and logged | None |

## Security considerations

The tree is read-only for every connection. The process manager runs a program of the tree only when its mode has an execute bit (`executable`); `GetMemoryObject` checks only the connection's right. A path cannot name `..`. The mode of a node does not otherwise decide who may read it: the connection's rights do.
