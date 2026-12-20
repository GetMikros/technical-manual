---
title: Command line libraries
description: The libraries the command-line programs share. This page covers reaching services and file nodes from a command and the core of the checksum commands, and points to the argument library.
---

## Overview

Three libraries serve the programs of `user/bin`. [`mikros-cli`](cli/index.md) declares and parses a command, and is described on its own page. `mikros-command` is for Mikros only: it gives a command a client of the process's directory, the connections to the nodes behind files, and the names of the things that completion offers. `mikros-sums` is the body of `sha256sum` and `md5sum`: the output lines, the check of a list of sums and the exit status; the programs give it only the hash function. Of the 69 programs, 64 use `mikros-cli`, 62 use `mikros-command`, and 2 use `mikros-sums`; `mikros-command` is also used by the greeter app and by two test programs.

The page depends on the [services](../../services/index.md) that completion lists, [process manager namespaces](../../processmgr/namespaces.md) for the entries of a process, and the [file system protocol](../../services/tmpfs/reference.md) for the nodes.

## Reaching services: command

### The directory client

A `Directory` is a client of the process's connection to its directory, made by `Directory::new(handle)`, which duplicates the handle with the same rights so that the caller keeps its own, and gives nothing when the duplicate fails. `connect(name)` asks the directory for a service by protocol name, without a time limit, and returns the client end, or an error text `cannot connect to NAME: STATUS` (an access refusal reads `AccessDenied`). `connect_unless_denied(name)` returns nothing instead of an error when the directory answers `AccessDenied`, which is the case for a command that needs a permission that the user may not have; the programs `power`, `logs`, `services` and the greeter use it. Any other failure is the same error text.

### Names of system things

`list(kind, prefix)` is the lister that a command passes to `start`: it opens a `Directory` on the process's directory and returns the names of the things of the kind that start with the prefix, for `Service`, `User`, `App`, `Permission`, `Volume` and `Device`; any other kind gives none, `Command` among them. A thing that its service cannot reach has no names. The names come from one question to a service each, with one deadline of a second for all the pages and 250 ms for a page:

| Thing | Service and call | Names |
|---|---|---|
| Services | `mikros.service.Services`, `List` | The services' names, paged by the last name |
| Users | `mikros.session.Accounts`, `ListUsers` | The users' names, paged by the last ID |
| Apps | `mikros.packages.Installer`, `List` | The IDs of the installed packages of the kind `app`; libraries and drivers are skipped |
| Permissions | `mikros.permissions.Broker`, `ListPermissions` | The permission names, paged |
| Volumes | `device.volumes`, `List` | The volumes that are not hidden |
| Devices | `mikros.driver.Devices`, `List` | `class/name` of each device |

A page that fails or is empty ends the listing with the names found so far. `Directory::app_id(number)` asks `mikros.permissions.AppNumbers` for the app ID of an app number.

### Nodes behind files

| Function | Behavior |
|---|---|
| `node(file)` | A `NodeClient` for the node behind an open file |
| `open(path, follow)` | Opens the node for reading and writing, and for reading alone when that is refused; without `follow` it opens a link itself (`O_NOFOLLOW`) |
| `entries()` | The namespace entries of the process, each with a duplicate of its root; an entry that cannot be duplicated is left out |
| `sync(node)`, `access(node)`, `filesystem(node)` | The node's `Sync`, its rights, and the file system's information |
| `rwx(rights)` | Three characters, `r`, `w` and `x` or `-` |
| `acl(node, default)` | The access list of a node, or the default list of a folder |
| `extended(list)` | True when the list has a `User`, `App` or `Mask` entry |
| `clone_range(target, source, source_offset, offset, length)` | Asks the file system to share the range of the source with the target |

An error of the file system is returned as it is, and a failure of the transport is an `Io` error. The programs `cp`, `ls`, `df`, `mv`, `stat`, `sync`, `tail` and `tar` use the nodes.

## The checksum core: sums

### The lines

A checksum line has the hash and the name of the file. The name is written with `\` before `\`, line feed and carriage return as `\\`, `\n` and `\r`, and the line then starts with a `\`; with `-z` the name is written as it is and the line ends with a NUL instead of a line feed. Three forms:

| Form | Line |
|---|---|
| Text, the default | `HASH  NAME` (two spaces) |
| Binary, `-b` | `HASH *NAME` |
| Tagged, `--tag` | `ALGORITHM (NAME) = HASH`, where the algorithm is `SHA256` or `MD5`; `-b` has no effect |

On a terminal the name is coloured by the type of the entry and the hash as a number. With `--json` the output is one array, `[{"path":"…","hash":"…"},…]` and a line feed, with `[]` for no operands that succeeded; JSON has no colour.

### Hashing

Each operand is a file, or standard input for `-` and when there are no operands. A file that cannot be read gives the line `NAME: ERROR` on standard error, makes the exit status 1, and the next operand is still done.

### Checking a list

With `-c` each operand is a list of sums, or `-` for standard input. The list is split at line feeds; one carriage return before a line feed is removed, and a line that starts with `#` is skipped and not counted. A line is a sum when, after leading spaces and tabs, it has a hash and a name in the tagged form (`ALGORITHM (NAME) = HASH`, where the name runs to the last `) = `) or in the text or binary form (the hash of the algorithm's number of hex digits, a space, a space or `*`, and a name); the hash may be in capitals. A line that starts with `\` has an escaped name, and an escape that is not `\\`, `\n` or `\r`, or a `\` at the end, makes the line improper. A name of `-` in a list reads standard input.

For each sum the file is read and its hash compared: the result is `NAME: OK`, `NAME: FAILED` or `NAME: FAILED open or read`, written unless `--status` is given, and, for `OK`, unless `--quiet` is given. With `--warn` each improper line says `LIST: N: improperly formatted ALGORITHM checksum line` with its number. At the end, unless `--status` is given, a warning is written to standard error for each of: improper lines, listed files that could not be read, and computed sums that did not match, each with its count.

The exit status is 1 when any listed file does not match or cannot be read, a list cannot be read or has no properly formatted line, `--strict` is given and a line is improper, or an output fails; improper lines alone do not fail. The complaints that a list has no sum and that a file could not be read are written even with `--status`.

### Refused combinations

These exit with 2 and a message: with `-c`, `-b`, `-t` or `--tag` (`-b, -t and --tag do not apply when checking sums`) and `--json`; without `-c`, `--quiet`, `--status`, `--strict` and `--warn` (`--quiet, --status, --strict and --warn apply only with -c`), and `--tag` with `-t`.

## Invariants

- A command's directory duplicate keeps the owner's handle open.
- A checksum line is a single line: names with a line feed or carriage return are escaped.
- A list that has no sum never succeeds.

## Failure modes

| Failure | Cause | Effect | Recovery |
|---|---|---|---|
| A service is refused | The user lacks the permission | `connect` gives an error; `connect_unless_denied` gives nothing | Run with the permission |
| A list has no sums | Every line is improper, blank or a comment | `SHOWN: no properly formatted checksum lines found` and exit 1 | Give a list of sums |
| A file of a list is unreadable | It is missing or not readable | `FAILED open or read`, exit 1 | Restore the file |
