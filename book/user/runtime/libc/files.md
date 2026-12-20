---
title: Files and paths in the C library
description: How the C library turns paths into connections to file servers through the namespace, and what open, read, write, stat, directory listing and the changes to files do there, with their errors.
---

## Overview

A path in a C program names a node of a file server that the process has an entry for. The layer of the [C library](index.md) resolves a path against the entries of the process's [namespace](../../processmgr/namespaces.md), opens a connection to the node with the protocol `mikros.fs.Node`, and keeps the connection in a [descriptor](descriptors.md). The calls that read, write, list, stat and change nodes then become calls on that connection. This page covers `fs` (paths and `open`), `files` (changes, times, file system status), `stat`, `dir` and `io`.

It depends on the namespace that the process manager gave the process, and on the file servers that answer for each entry, such as [tmpfs](../../services/tmpfs/index.md) and the [FAT](../../drivers/filesystems/index.md) and [btrfs](../../drivers/filesystems/btrfs/index.md) drivers. Errors of the file servers become error numbers by a table in the [reference](reference.md#errors-of-the-file-servers).

## Model

### The namespace

The layer keeps the process's entries as a list of paths with a connection each. A path is normalized against `/` when installed: `.` and empty parts are dropped, `..` removes the part before it and never goes above `/`, and an empty result is `/`. An entry whose path cannot be normalized is left out without an error. The working folder starts as the one the transfer names, or `/`.

A path is matched to the entry with the longest path that is a prefix of it at a part boundary. The rest of the path is relative to the entry, and the device of the node is the entry's index plus 1. A path that no entry covers but that lies above some entry, for example `/` when the entries are `/system` and `/tmp`, is a folder above the entries: the layer makes it. Its listing is the names of the next parts of the entries below it, sorted and without duplicates, and the listing of `/` leaves out `tmp`. A folder above the entries is read-only: opening it for writing, changing it or reading its file system status gives `EROFS`.

### Paths

| Rule | Value |
|---|---|
| The longest path | 4095 bytes and the end `NUL`; a path of 4096 bytes or more gives `ENAMETOOLONG` |
| A null pointer | `EFAULT` |
| An empty path | `ENOENT` |
| A relative path | Joined to the working folder, or to the directory descriptor of an `*at` call (`AT_FDCWD` is -100) |
| A directory descriptor of another kind than a directory or a folder | `ENOTDIR`; a closed one gives `EBADF` |

### Rights and flags of an open

The rights of an open are `WRITE` for `O_WRONLY`, `READ`, `WRITE` and `EXECUTE` for `O_RDWR`, and `READ` and `EXECUTE` otherwise. The flags `O_CREAT`, `O_EXCL`, `O_TRUNC`, `O_DIRECTORY`, `O_APPEND` and `O_NOFOLLOW` become the file server's flags `CREATE`, `EXCLUSIVE`, `TRUNCATE`, `DIRECTORY`, `APPEND` and `NO_FOLLOW`. `O_NONBLOCK` is kept on the description and not passed on. `O_CLOEXEC` sets the descriptor's close-on-exec flag.

## Behavior

### Opening

```mermaid
flowchart TD
    A["open(path, flags, mode)"] --> B["make the path absolute and normalize it"]
    B --> C{"An entry covers it?"}
    C -- "no, and it is above entries" --> F["a folder above the entries: listing from the entries"]
    C -- "no, a write is asked and the path lies in or is a folder above the entries" --> E1["EROFS"]
    C -- "no" --> E2["ENOENT"]
    C -- "yes" --> D["open the node on the entry's connection with the rights and flags"]
    D -- "AccessDenied for EXECUTE, rights not named" --> D2["open again without EXECUTE"]
    D -- "redirect (a link)" --> D3["rebase on the entry and try again, at most 40 times"]
    D3 -- "40 redirects" --> E3["ELOOP"]
    D -- "the file server's error" --> E4["the error of the table"]
    D --> G["a directory gets a directory description, O_DIRECTORY on any other gives ENOTDIR"]
```

`connect` tries at most 41 times: the first open and up to 40 redirects. The entry's own path (the root of the entry) is opened by cloning the entry's connection; with `O_CREAT` and `O_EXCL` it gives `EEXIST`. A failure of the transport to the file server gives `EIO`.

### Reading and writing

| Call | Behavior |
|---|---|
| `read` | A file reads the next at most 32768 bytes at the file server's cursor. A stream waits for data and reads 0 at the close of the peer. A memory descriptor reads from its offset. A terminal reads from the terminal. A directory or folder gives `EISDIR`; an epoll descriptor `EINVAL`; a timer descriptor reads an expiry count; a channel or handle `EINVAL`. |
| `write` | A file writes at most 32768 bytes of the buffer at the cursor, or at the end with `O_APPEND`. A stream waits for room and sends `SIGPIPE` and gives `EPIPE` when the peer is closed. A directory or folder gives `EISDIR`; epoll, timer, channel and handle `EINVAL`. |
| `pread`, `pwrite` | A negative offset gives `EINVAL`. Files and memory descriptors take the offset; directories and folders give `EISDIR`; the others `ESPIPE`. |
| `lseek` | `SEEK_SET`, `SEEK_CUR` and `SEEK_END`; a closed descriptor gives `EBADF`, then any other whence `EINVAL`, before the kind is looked at. A file asks its file server, a memory descriptor sets its offset, and the others give `ESPIPE`. A directory or folder takes only `SEEK_SET` with a non-negative offset, which sets the position of its listing, and `SEEK_CUR` with 0; any other combination gives `EINVAL`. |
| `readv`, `writev` | At most 1024 vectors, else `EINVAL`. Empty vectors are skipped; a short transfer ends the call; an error after a transfer returns the count so far. |

A file server's error becomes an error number by the table of the reference, and a transport failure `EIO`.

### Listing

`getdents64` fills the buffer with records of `d_ino` (8 bytes), `d_off` (8, the position of the listing), `d_reclen` (2, the length of the record rounded up to a multiple of 8), `d_type` (1) and the name with its `NUL`, zero-filled to the length. The types are `DT_REG` (8), `DT_DIR` (4), `DT_LNK` (10), `DT_SOCK` (12) and `DT_UNKNOWN` (0). A directory is read in batches by cookie; a folder above the entries holds its whole listing, with the inode set to the index plus 1. A buffer too small for the first record gives `EINVAL`; when it holds some records the call returns them; a read error with nothing filled returns the error; the end returns 0. A seek back to the start on a directory reads the listing again; on a folder it resets the position in the kept listing. A descriptor that is not a directory gives `ENOTDIR`.

### Status

`stat`, `lstat`, `fstat`, `newfstatat` and `statx` fill the 144-byte status of x86-64 Linux.

| Field | Value |
|---|---|
| `st_mode` | The type bits (`S_IFREG`, `S_IFDIR`, `S_IFLNK`, `S_IFSOCK`; 0 for another type) and the mode bits of the node, masked to `0o7777` |
| `st_uid`, `st_gid` | Both are the owner of the node |
| `st_blksize` | 4096 |
| `st_blocks` | The allocated size divided by 512, rounded up |
| Times | Access, modification and change, split into seconds and nanoseconds; the creation time in the first two of the three unused words after them |
| `st_dev` | The device of the namespace entry; 0 for a node that was inherited at the start |
| `st_nlink`, `st_ino` | From the node |

A folder above the entries has the mode `S_IFDIR | 0o555`, two links and owner 0. A stream is `S_IFIFO | 0o600` and a terminal `S_IFCHR | 0o620`, each with one link. A memory descriptor is `S_IFREG | 0o600` with its size. An epoll, timer, channel or handle descriptor has the mode `0o600` with no type bits and one link. Flags other than `AT_SYMLINK_NOFOLLOW`, `AT_NO_AUTOMOUNT` (accepted and ignored) and `AT_EMPTY_PATH` give `EINVAL`; `AT_EMPTY_PATH` with an empty path describes the descriptor. `statx` ignores the mask it is given and always returns `STATX_BASIC_STATS` and `STATX_BTIME`, with the creation time filled; the attribute words are 0, the synchronization flags are dropped, and the device numbers are split into major and minor.

### Changing nodes

`mkdir`, `unlink`, `rmdir`, `rename`, `link` and `symlink` work on the parent folder, opened with `READ` and `WRITE`; a path in a folder above the entries, and `/` itself, gives `EROFS`, and a parent that is not a directory gives `ENOTDIR`. The calls on the node itself open it with the right they need: `chmod` and `utimensat` with `WRITE`, `truncate` for writing, `chown` with no right, and `fsync` and `statfs` through their descriptor or path.

| Call | Behavior |
|---|---|
| `mkdir`, `mkdirat` | Creates the directory with `CREATE`, `EXCLUSIVE` and `DIRECTORY` and the mode masked with the umask and `0o7777`. An `EROFS` of the parent becomes `EEXIST` when the path exists; a file server's `ReadOnly` stays `EROFS`. |
| `unlinkat`, `unlink`, `rmdir` | The only flag is `AT_REMOVEDIR`; another gives `EINVAL`. |
| `renameat`, `renameat2` | A flag other than 0 gives `EINVAL`. |
| `linkat`, `link`, `symlinkat`, `symlink` | The target of a symbolic link must be UTF-8. Flags other than `AT_SYMLINK_FOLLOW` and `AT_EMPTY_PATH` give `EINVAL`; those two, and so any flag at all, give `ENOTSUP`. |
| `fchmodat`, `chmod`, `fchmod` | Sets the mode bits only. The only flag is `AT_SYMLINK_NOFOLLOW`; another gives `EINVAL`. |
| `chown`, `fchown`, `lchown`, `fchownat` | Succeeds only when the user and the group are unchanged (-1 keeps one); any change gives `EPERM`. The flags are `AT_SYMLINK_NOFOLLOW` and `AT_EMPTY_PATH`. |
| `truncate`, `ftruncate` | A negative size gives `EINVAL`. A file is truncated on its file server, a memory descriptor is resized with its seals checked; a directory or folder gives `EISDIR`; any other descriptor `EINVAL`. |
| `utimensat` | The flag `AT_SYMLINK_NOFOLLOW` only. A null array, `UTIME_NOW` (`0x3fffffff`) and an unset time mean now; `UTIME_OMIT` (`0x3ffffffe`) leaves one unchanged; a nanosecond field outside 0 to 999999999 gives `EINVAL`. When both are `UTIME_OMIT` the call succeeds without opening the path. |
| `fsync`, `fdatasync` | Syncs the file's node. |
| `umask` | Swaps the process's creation mask (masked with `0o777`) and returns the old one. The default is `0o022`. |

### File system status

`statfs` and `fstatfs` ask the file server for the file system's size and fill the status of x86-64 Linux: the type is the magic of the file system (btrfs `0x9123683e`, tmpfs `0x01021994`, FAT `0x4d44`, exFAT `0x2011bab0`, else 0), the block size is the file server's, at least 1, the block counts are the sizes divided by it, the file counts and the identifier are 0, the longest name is 255, and the flags are `ST_VALID` (0x20) with `ST_RDONLY` (1) for a read-only file system. `statfs` of a folder above the entries gives `EROFS`.

### Other calls

| Call | Behavior |
|---|---|
| `getcwd` | `EFAULT` for a null buffer, `ERANGE` when the size is under the path's length plus 1; returns the length including the `NUL`. |
| `chdir`, `fchdir` | The target must be a directory or folder (`ENOTDIR`). |
| `readlink`, `readlinkat` | A size of 0 or more than `i64::MAX` gives `EINVAL`, as does a folder above the entries. Opens the link without following it and copies at most the size, without a `NUL`. |
| `access`, `faccessat`, `faccessat2` | The mode bits are `R` 4, `W` 2, `X` 1, others give `EINVAL`; the flags `AT_SYMLINK_NOFOLLOW` (0x100) and `AT_EACCESS` (0x200, ignored). A folder above the entries gives `EROFS` for `W`, otherwise success. Other paths are opened with the rights asked. |
| `__mikros_volume_path(path, len, cap)` | For a path in `/volumes/<name>`, writes the path with the volume's file system identifier in the place of the name when it is different and not empty; returns the length, or the largest `usize` when it does not fit `cap`. |

## Invariants

- A path never leaves its namespace: normalization stops `..` at `/`, and a node is reached only through an entry.
- A folder above the entries is read-only and made by the layer, not by a file server.
- An open follows at most 40 redirects.
- A file's cursor is kept by its file server; the layer keeps no cursor for a file.

## Failure modes

| Failure | Cause | Effect | Recovery |
|---|---|---|---|
| A path is not found | No entry covers it, or the file server has no such node | `ENOENT`; `EROFS` when no entry covers it, a write was asked and the path lies in or is a folder above the entries | Check the namespace of the process |
| A file server is gone | The transport to the connection fails | `EIO` | Reopen after the server restarts |
| A link loop | More than 40 redirects | `ELOOP` | Fix the links |
| An execute right is refused | The server answers `AccessDenied` for `EXECUTE` | When the rights were not named, the open is tried again without it | None |
| A change is attempted above the entries | The parent is a folder the layer made | `EROFS` | Use a path inside an entry |

## Security considerations

A path is only a name inside the namespace of the process; no call can reach a node that has no entry, and an entry's rights bound what an open can ask. The creation of a node uses the creation mask of the process. The layer does not change owners: `chown` and `fchown` succeed only when nothing changes.
