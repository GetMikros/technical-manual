---
title: MIDL and the wire format
description: MIDL describes the protocols that programs speak over channels, and the compiler midlc turns them into Rust and C. This page explains the language, the message format, policy files and how calls fail.
---

## Overview

MIDL is the interface definition language of Mikros. A library is a directory of `.midl` files under `midl/`, and each file that defines a protocol with methods has a `.policy` file beside it that declares who may call them. The compiler `midlc` checks the files and generates Rust bindings, C headers and a JSON description. A protocol is spoken over a [kernel channel](../../kernel/channel/index.md): each message is a 16-byte header and a body, and the kernel moves only its bytes and handles.

`mikros-rt` compiles every library into `mikros_rt::interfaces` when it is built, and `cargo xtask sysroot` writes the C headers into the sysroot. The layout of a message, the checks that a receiver makes and the matching of replies are in the code that `midlc` generates and in the module `__midl` that it generates with it. The access policy is only a declaration: nothing generated reads it.

The [reference](reference.md) has the layouts, the limits, the status values, every library and protocol, and the errors of `midlc`.

## Model

### Libraries and files

A library `mikros.fs.btrfs` is the directory `midl/mikros.fs.btrfs/`. A library can have several `.midl` files, and a file declares one library. A library name is parts joined by dots, each of lowercase letters, digits and `_` that does not start with a digit, because the lexer reads a part that starts with a digit as an integer. A file has these parts in this order:

1. The `///` documentation of the library and an optional `@available(...)`.
2. `library <name>;`
3. Zero or more `using <library>;`, which name the libraries whose declarations the file may use.
4. The declarations.

`//` comments are dropped, and `///` comments are the documentation of the declaration, member or method that follows. A name is looked up in the file's own library when it has one part. When it has more, its library part is a full library name that the file uses, or the last identifier of exactly one of them, as in `base.Status` for `mikros.base.Status`. Two libraries with the same last identifier in one file make the short form an error, and libraries that use each other in a cycle are an error.

Beside each `.midl` file that has a protocol with a method other than an event, a `.policy` file of the same name lists the access of every method, as described in [Access policy](#access-policy).

```text
library mikros.acpi;
using mikros.base;

type PciRoute = struct {
    gsi u32;
    level bool;
    active_low bool;
};

protocol Acpi {
    @1 GetPciRoute(segment u16, bus u8, device u8,
                   pin u8) -> (route PciRoute) error base.Status;
    @2 PowerOff() -> () error base.Status;
    @3 Restart() -> () error base.Status;
    @4 -> OnPowerButton();
};
```

### Declarations

| Declaration | Form | Meaning |
|---|---|---|
| Constant | `const N u32 = 4;` | An integer, `true` or `false`, or a string no longer than its type. An integer constant can be a bound. |
| Alias | `alias Duration = i64;` | Another name for a type. `midlc` expands it where it is used. |
| Structure | `type S = struct { a u8; };` | Members in order, laid out as the [reference](reference.md#structures) says. |
| Enumeration | `type E = enum : u32 { A = 1; };` | One integer value for each member. |
| Bit set | `type B = bits : u32 { A = 0x1; };` | The underlying type is unsigned. A member can be written as names joined by `\|`. |
| Union | `type U = union { 1: a u32; };` | One member out of several, chosen by its ordinal. |
| Table | `type T = table { 1: a u32; };` | Members that are all optional, each with an ordinal. |
| Protocol | `protocol P { ... };` | The methods of one channel. |

An enumeration, a bit set and a union are `flexible` unless the declaration says `strict`: `type E = strict enum : u8 { ... };`. A table takes no modifier and is always flexible, and a structure takes none. A flexible enumeration keeps a value that its declaration does not list, a flexible bit set keeps the bits that it does not declare, and a flexible union keeps a member it does not know. A strict one makes the message invalid. Every declaration under `midl/` that can take the modifier is flexible, and only `ServiceState` says so. Members of enumerations and bit sets are written with values from constants and from earlier members, as in `Z = X | Y`. Names are unique inside their declaration, and a member that does not fit the underlying integer type is an error.

`@available(added=1, deprecated=2, removed=3)` can precede a library, a declaration, a member or a method. `midlc --version N` keeps what exists at version `N`, from `added` up to but not including `removed`, and keeps everything without the option. `deprecated` is only checked to lie between the two. No file under `midl/` uses `@available`.

### Types

| Written | Meaning | Optional with `?` |
|---|---|---|
| `i8` `i16` `i32` `i64` `u8` `u16` `u32` `u64` `f32` `f64` `bool` | A number or a truth value. | No |
| `string<N>` | UTF-8 text of at most `N` bytes. `N` is a number or the name of an integer constant, and is required. | Yes |
| `vector<T, N>` | At most `N` elements of type `T`. | Yes |
| `array<T, N>` | Exactly `N` elements of type `T`. | No |
| `handle`, `handle<Type>`, `handle<Type, RIGHT \| RIGHT>` | A kernel handle, of the object type and with at least the rights named. `Type` is one of the [object types](../../kernel/objects/reference.md#object-types) and a right is one of the [rights](../../kernel/objects/reference.md#rights). | Yes |
| `client_end<P>`, `server_end<P>` | A channel endpoint that speaks protocol `P`, as the client or the server. | Yes |
| A structure | A structure of this or a used library. | Yes |
| A union | A union of this or a used library. | Yes |
| An enumeration, a bit set or a table | By name. | No |

Only a string, a vector, a handle, an endpoint, a structure and a union can be optional. An enumeration, a bit set, a table, an array and a number cannot, and a union or table member cannot be optional. A structure cannot contain itself, directly or in an array, without an optional member. A type can contain itself through an optional member, a vector or a union, but a method that carries it is an error, because its largest message has no bound. So is a method whose largest message can exceed 65536 bytes or 64 handles.

### Protocols and methods

A method has an ordinal `@N` that is unique in its protocol, from 1 to 2^31 - 1, and a name that is unique too. It has one of three forms.

| Form | Written | Meaning |
|---|---|---|
| Two-way | `@1 Name(a u32) -> (b u32) error base.Status;` | The client sends a request and the server sends one reply. The `error` clause is optional. Its type is an enumeration or `i32`. |
| One-way | `@2 Name(a u32);` | The client sends a request and nothing comes back. |
| Event | `@3 -> Name(a u32);` | The server sends a message to the client. |

A method is `flexible` unless `strict` comes before or after the ordinal, as in `strict @2 Name();`. Writing both is an error. The arguments and results of a method are laid out like the members of a structure. A reply with an `error` clause carries either the results or the error value. Most methods use `mikros.base.Status` as the error type. `mikros.fs` has its own `Error`, which `mikros.fs.btrfs` uses too, and `mikros.settings` uses `SettingsError`.

### Names in the bindings

| Item | Rust | C |
|---|---|---|
| A library | Nested modules by the parts of its name, `mikros::fs::btrfs`, below `mikros_rt::interfaces`. A part that is a Rust keyword is written `r#part`. | A prefix, the name with underscores for dots, `mikros_fs_btrfs`, and the header `<mikros/midl/mikros.fs.btrfs.h>`. |
| A declaration `Name` | `Name` in the module of its library. | `<prefix>_Name`. |
| An enumeration member `NOT_FOUND` | The variant `NotFound`. A flexible enumeration also has `Unknown(raw)`, or `UnknownValue(raw)` when a member is named `UNKNOWN`. | `<prefix>_Name_NOT_FOUND`. |
| A bit set member `READ` | The constant `Name::READ` on a tuple structure `Name(pub u32)`. | `<prefix>_Name_READ`. |
| A union | An enumeration with the variants of its members, and `Unknown(ordinal)` when it is flexible. | A structure with the `ordinal` of the member that is set and an anonymous union of the members, and `<prefix>_Name_<member>` for each ordinal. |
| A table | A structure of `Option` fields that implements `Default`. | A structure with `has_<member>` and the member for each member. |
| A protocol `P` | The marker `P`, `PClient`, `PServer`, `PAsyncClient`, `PAsyncServer`, the enumeration `PRequest`, and `PEvent` when it has events. | The functions of the client, named below. |
| A method `M` of `P` | `PMRequest`, with `PMResponse` and `PMResponder` for a two-way method, or `PMEvent` for an event. The client method is `m` in snake case, and the server sends an event with `send_m`. | `P_M_ORDINAL`, `P_M_Request` and `P_M_Response` when they have fields, the call `P_M` and, for a two-way method, `P_M_reply`, and for the events of a protocol `P_Event`, `P_DecodeEvent` and `P_ReadEvent`. |
| A field | Its name. `r#` goes before a Rust keyword, and `_` after `self`, `super`, `Self` and `crate`. | Its name, with `_` after a name in a fixed list: the keywords of C and C++, `assert`, `errno`, `stderr`, `stdin` and `stdout`. A union member named `ordinal` is `ordinal_`. |
| An argument of a method | As a field, and `_` after a name that is `deadline` or starts with `__`. | The same, and `_` after `channel`, `deadline`, `arena`, `response` and `error`, and after a name that starts with `midl_`. |

The Rust client method of a two-way method takes the arguments and a `deadline`, an absolute time as for `channel_call`, and returns `Result<PMResponse, Error>`, or `Result<Result<PMResponse, E>, Error>` when the method has an `error` clause of type `E`. The method of the asynchronous client is `async` and takes no deadline. A one-way method has no response and no deadline: the client method, of both clients, takes the arguments and returns `Result<(), Error>`, once the message is written. The value of an enumeration is `into_raw` and `from_raw`, and a flexible one keeps a value that it does not declare as `Unknown(raw)`. A Rust structure, union or table that carries no handle, directly or through another type, implements `Clone`, and one that can carry a handle does not, because only one owner may hold a handle. The markers, clients, servers, request and event enumerations and responders do not implement `Clone`.

The C bindings have only the client side of a protocol. The call of a two-way method is `P_M(channel, arguments, response, error, deadline, arena)`, where `response` is a pointer to `P_M_Response` when the method has results, `error` is a pointer to the error type when it has an `error` clause, and both are left out otherwise. The call of a one-way method is `P_M(channel, arguments, arena)`. A C enumeration is the integer type with a constant for each member, and has no variant for an undeclared value.

## Behavior

### A call and its reply

```mermaid
sequenceDiagram
    participant C as PClient
    participant K as Kernel channel
    participant S as PServer
    C->>C: encode header and body, txid 0
    C->>K: channel_call
    K->>K: replace the first 4 bytes with a call ID
    K->>S: the request
    S->>S: next, decode and check the request
    S->>K: Responder::reply, the request's txid
    K-->>C: the reply completes the call
    C->>C: decode and check the reply
    Note over C,S: in Rust an invalid message closes the channel of the side that read it
```

A synchronous client writes `0` as the transaction ID. `channel_call` replaces the first four bytes of the request with a call ID, as [Calls and replies](../../kernel/channel/index.md#calls-and-replies) describes, and wakes the caller when a message with that ID arrives. A server copies the transaction ID of the request into its reply, with the ordinal of the method, and the flags `0`. A message that matches no outstanding call is an ordinary message, so events and requests reach the other side through `channel_read`.

An asynchronous client does not use `channel_call`. It chooses a transaction ID from 1 to `0x7FFFFFFF`, with bit 31 clear, that no outstanding call uses, and writes the request with `channel_write`. Many calls can be outstanding on one channel. Whichever task reads the channel hands a reply to its call by the transaction ID, and keeps an event for `next_event`. A reply that no call waits for, or a message shorter than four bytes, is a protocol error. A call that is dropped before its reply arrives is marked abandoned, and its reply is discarded with its handles closed.

| Message | Transaction ID | Flags |
|---|---|---|
| A request of a two-way method from a synchronous client | `0` written by the client, replaced by the kernel with an ID that has bit 31 set | `FLEXIBLE` for a flexible method |
| A request of a two-way method from an asynchronous client | Chosen by the client, from 1 to `0x7FFFFFFF` | `FLEXIBLE` for a flexible method |
| A request of a one-way method | `0` | `FLEXIBLE` for a flexible method |
| A reply | The ID of the request | `0` |
| The reply to a method the server does not declare | The ID of the request, with its ordinal | `UNKNOWN_METHOD` |
| An event | `0` | `FLEXIBLE` for a flexible event |

A server checks every request that it decodes. A two-way request with transaction ID `0`, a one-way request with another ID, a request with `UNKNOWN_METHOD` set, and a request whose `FLEXIBLE` flag differs from the strictness of the method, in either direction, are invalid. A client checks an event in the same way: it must have transaction ID `0`, no `UNKNOWN_METHOD`, and the strictness of its method.

### Unknown methods

A server that reads a request whose ordinal its protocol does not declare acts by the `FLEXIBLE` flag of the request.

| Request | What the generated server does |
|---|---|
| `FLEXIBLE` set, transaction ID not 0 | Discards the request and its handles, without reading its body, and writes a reply of 16 bytes with the request's transaction ID and ordinal and the flag `UNKNOWN_METHOD`. The client gets `Error::UnknownMethod`, in C `MIKROS_MIDL_UNKNOWN_METHOD`, and the channel stays open. |
| `FLEXIBLE` set, transaction ID 0 | Discards the request and its handles, and sends nothing. |
| `FLEXIBLE` clear | A protocol error: the server closes the channel, as for any invalid message. |

The server does not know whether the method is two-way, so it decides by the transaction ID. A client discards an event of an unknown ordinal that has `FLEXIBLE` set, and an unknown event without it is a protocol error. In C, `P_DecodeEvent` returns `MIKROS_MIDL_UNKNOWN_METHOD` for such a flexible event and `P_ReadEvent` reads on. Every method in `midl/` is flexible, so a request to an undeclared ordinal gets the reply above.

### Invalid messages

```mermaid
flowchart TD
    A["A request is read"] --> B{"Header valid? Length at least 16"}
    B -- "no" --> X["Invalid: Rust closes the channel and the handles, C closes the handles"]
    B -- "yes" --> C{"Ordinal declared?"}
    C -- "no, FLEXIBLE set" --> U["Discard, and reply UNKNOWN_METHOD when the transaction ID is not 0"]
    C -- "no, not flexible" --> X
    C -- "yes" --> D{"Transaction ID and flags fit the method?"}
    D -- "no" --> X
    D -- "yes" --> E{"Body decodes and ends exactly at the end of the message?"}
    E -- "no" --> X
    E -- "yes" --> F["The request is handed on"]
```

The decoder checks, and a failure of any check is `Error::Invalid` in Rust and `MIKROS_MIDL_INVALID` in C.

- The header has version 1, a zero reserved word and only the two defined flags.
- Every out-of-line object is in the message, in the order that the encoder wrote it, padded to 8 bytes with zeros. The padding inside a structure is zero.
- A `bool` is 0 or 1. A presence marker is 0 or all ones. An absent string or vector has length 0, and a value that is not optional is present.
- A string or vector has at most its bound of elements and a string is UTF-8.
- A strict enumeration holds a declared value, a strict bit set only declared bits, and a strict union a declared ordinal. An absent union and an absent table member have no bytes and no handles, and the last envelope of a table is present.
- An envelope holds exactly the bytes and handles that its header says.
- Every handle marker has a handle behind it, in order, and a handle that was declared with an object type has that type and at least the declared rights. The decoder replaces a handle that has declared rights by one with exactly those rights.
- The message has no byte and no handle left over.

A client checks a reply in the same way. Its ordinal must be the method's, it must not have `FLEXIBLE`, and with `UNKNOWN_METHOD` it must have no body. In Rust, an `Invalid` result closes the channel that read the message, closes every handle of the message, and makes every later call on the client or server return `Error::Closed`. The C functions close the handles of the message but not the channel.

## Access policy

A `.policy` file has one entry for each method that is not an event, and an entry says that the method is `public`, needs a named `permission:`, or is `data-dependent:` on a function of the server. The [reference](reference.md#policy-files) has the grammar of the three forms and the problems that the check reports.

`cargo xtask check` reads every `.midl` file and its `.policy` file. It fails when a file with such a method has no `.policy` file, when an entry is malformed or names no method of the file, and when a method has two entries or none. A method without an entry therefore does not pass the check. The check is syntactic: a permission is three dot-separated parts of lowercase letters, digits and `_`, and a function is a path of letters, digits, `_` and `:`. The tool does not look up what a permission or a function is.

Nothing at run time reads the files. `midlc` does not read them, the generated servers do not check an access, and the runtime does not know the caller. A server enforces the access of its methods in its own code, if at all. The diagnostic service `diagsvc`, which is built and installed in the diagnostic build only, asks the permission broker whether the client holds `system.diagnostics.read` on each `Snapshot` and replies `ACCESS_DENIED` when the answer is not `Allowed`. The ACPI driver asks the broker whether the client holds `admin.power.control` when the connection starts, asks again with a reason at the first `PowerOff` or `Restart` when it did not, and replies `ACCESS_DENIED` when the answer is still not `Allowed`. The service manager checks the permission that is recorded for a protocol or instance when a client calls `Directory.Connect`, before it hands the connection to the provider, as [the directory of the service manager](../servicemgr/directory.md) describes. The client's identity reaches a service as the `ClientIdentity` argument of `Provider.Connect`.

Some files add a comment that says who is meant to be on the other end of the channel. `driver.policy` names the device manager and the drivers it starts, and `block.policy` the drivers and servers that the device manager connects to a disk driver. Every entry of those two files is `public`.

## Implementation

### `midlc`

`midlc` is the crate `tools/midlc`, a library and a command. The stages run in this order, and each stage is a module.

| Stage | Module | What it does |
|---|---|---|
| Lexing | `lexer` | Splits the text into identifiers, integers (decimal or `0x`, with `_` allowed), strings with the escapes `\n`, `\"` and `\\`, punctuation and `->`. `///` lines become documentation tokens. |
| Parsing | `parser`, `ast` | Builds the syntax tree of each file. `parse` returns the first error, `parse_all` goes on after the `;` that ends a failed declaration. |
| Checking | `check` | Collects the libraries, resolves names and aliases, checks types, values and ordinals, drops what `--version` excludes, and builds the model. Then it rejects a structure that contains itself, and a message that can be larger than a channel carries. The last two run only when nothing else failed. |
| Layout | `layout` | Computes the size and alignment of each type, the offset of each member, and the largest message of each method. |
| Output | `rust`, `c`, `json` | Writes the bindings or the description from the checked model. |

`analysis` is an interface for editors: the errors of every file, the declarations with their places and the names that refer to them. The command does not use it. `midlc::compile` returns the first error, and the libraries come out in an order in which each follows those it uses.

The options of the command are `--version N`, which keeps what `@available` says exists at version `N`, `--json FILE`, `--rust FILE` with `--kernel PATH`, and `--c DIR`, and the rest of the arguments are the files. The [reference](reference.md#midlc) has them as a card. The JSON description has `"version": 1` and every library with its declarations, types and layouts: `json::describe` returns it as a value, and `main` writes it.

### Where the bindings are made

`user/runtime/mikros-rt/build.rs` compiles every `.midl` file under `midl/` together, without a version, and writes `interfaces.rs` with the kernel module `crate::midl`. `mikros_rt::interfaces` includes it, and `mikros_rt::midl` is the kernel module that the generated code calls. The `.policy` files are not read. A definition that does not compile stops the build of `mikros-rt` with the error of `midlc`.

`cargo xtask sysroot` runs the C generator over the same files and writes the headers into `include/mikros/midl/` of the sysroot, and removes the headers of libraries that are gone. `tools/midl-tests` builds the Rust bindings of a test library against a mock kernel, builds the C bindings of the same library against the same mock, and compares the bytes of the two. The fuzz targets in `tools/fuzz` decode the requests of every protocol through the generated bindings. The test program `midl-c` in `user/tests` includes the headers of 20 of the 22 libraries, all but `mikros.desktop` and `mikros.settings`, and calls the directory and the clock service through the C bindings. `headers.cpp` beside it includes the same headers and compiles them as C++.

### The runtime module

The generated Rust has one module `__midl` that every library uses. Its `kernel` item is the module that `--kernel` names. It provides the calls that the runtime needs: `handle_close`, `handle_info`, `handle_replace`, `channel_create`, `channel_write`, `channel_read`, `channel_call`, `wait_readable`, a `Reactor` and `readable`.

| Item | What it is |
|---|---|
| `Encoder` | Builds a message: header, the inline body, then out-of-line objects appended and padded to 8 bytes. It owns the handles that it takes, and closes them when it is dropped. |
| `Decoder` | Reads and checks a message as above. It owns the handles that it has not handed out, and closes them when it is dropped. |
| `Channel` | A channel handle of a client or a server. It closes the handle on `Invalid`, and every later use returns `Error::Closed`. |
| `AsyncChannel` | A channel with many calls outstanding, as described above. |
| `Outstanding` | The two-way requests of a connection that have no reply. `OUTSTANDING_MAX` is 64. |
| `ClientEnd<P>`, `ServerEnd<P>` | A channel handle that is typed with the protocol. `endpoints::<P>()` makes a channel and returns both. |

`Error` has six values: `Invalid` for a received message that is not valid, `TooLong` for a value to send that does not fit its type, `UnknownMember` for an unknown member of a flexible union to send, `UnknownMethod` for the reply to a method the server does not implement, `Closed` for a channel that the peer or a protocol error closed, and `Status(code)` for a failed system call, as `Status(TIMED_OUT)`.

The server side of a protocol reads with `next(deadline)`, which waits, or `try_next`, which does not. The asynchronous server reads with `next`, which stops reading while 64 requests of the connection wait for their reply, so that the queue of the channel fills. `Responder::reply` writes the reply. `server()` gives the `PServer` through which the server sends events.

`mikros_rt::midl` reads a message, and the reply of a call, into a kept buffer of 65536 bytes and 64 handles, and copies the message out to a vector of its size. It keeps eight such buffers, for the threads that call at the same time. The first is in the program's image, and each of the others is allocated when it is first used. When any buffer is given back, the buffers after the first that have been unused for `IDLE_TICKS`, 3,000,000,000 ticks, are freed. On x86-64 a tick is one count of the timestamp counter, which is a second only where the counter runs at 3 GHz, and on other architectures it is a third of a nanosecond of the monotonic clock. A call that finds all eight in use allocates a buffer of its own, and a read that finds them in use asks the kernel for the size of the message first.

### Using the bindings

A client makes a channel with `endpoints`, passes the server end through a connection, and calls through the client. A method with an `error` clause returns two results, the outer for the transport and the inner for the method. This is from `diagsvc`, the service of the diagnostic build, which connects to the permission broker through the directory:

```rust
let broker = executor.block_on(async {
    let (client, server) = endpoints::<Broker>().ok()?;
    let connected = directory
        .connect(BROKER.into(), None, server.into_handle())
        .await;
    matches!(connected, Ok(Ok(_))).then(|| BrokerAsyncClient::new(client, reactor.clone()))
});
```

A server loops on `next`, matches the request and replies through the responder. The result of a method with an `error` clause is a `Result` of the response and the error value. This is the loop of `diagsvc` for `Overview`, in the same service:

```rust
let server = OverviewAsyncServer::new(end, reactor);

while let Ok(request) = server.next().await {
    let s = server.server();
    let _ = match request {
        OverviewRequest::Snapshot(_, responder) => {
            let result = match service.may_read(&client).await {
                true => {
                    (service.snapshot().await).map(|text| OverviewSnapshotResponse { text })
                }
                false => Err(Status::AccessDenied),
            };

            responder.reply(s, result)
        }
    };
}
```

The loop ends at the first error of `next`, and the channel closes when `server` is dropped.

### The C bindings

The C bindings have the client side of each protocol only: no server, no asynchronous client and no function that sends an event. `runtime.h` and one header for each library are written into a directory `mikros/midl` of the include path. A header of a library includes `<mikros/midl/runtime.h>` and the header of each other library whose types it names, each as `<mikros/midl/<library>.h>`, and `runtime.h` includes `<mikros/syscalls.h>` and standard C headers only. The C header of a library has the types, the functions that call each method, and for each protocol with events the functions that decode them. Every call takes an arena, a block of memory that holds the request, the reply and the decoded values. The functions return a `mikros_midl_status_t`: `MIKROS_MIDL_OK` (0), `MIKROS_MIDL_ERROR` (1, the method returned its error, which is stored in the `error` argument), or a negative value of the bindings or the kernel. The negative values of the bindings are listed in the [reference](reference.md#errors-of-the-bindings). The C and Rust bindings differ in what a failed one-way send does with its handles. The Rust runtime closes every handle after any failed write. The C function `mikros_midl_send` closes them only when the kernel returns `INVALID_ARGS` or `ACCESS_DENIED`, and the kernel leaves them in the caller's handle table after a failed write, so a C caller keeps handles that were sent with `SHOULD_WAIT`, `PEER_CLOSED` or another status, and closes them itself.

## Invariants

- A message that a generated decoder reads as a whole is at least 16 bytes long, and its length is a multiple of 8. A flexible request or event with an undeclared ordinal is discarded after its header is checked, without a check of its length or its body.
- A decoded value never exceeds the bounds of its type, and a strict type never holds a value its declaration does not list.
- A handle that a decoder hands out has the object type that its declaration names, and exactly the rights that it names when it names rights.
- A reply has the transaction ID of its request and the flags `0`. An event and a one-way request have transaction ID `0`.
- An invalid message ends the connection in Rust: the channel is closed and stays closed.
- A method of `midl/` has an ordinal that is unique in its protocol, and its largest message fits 65536 bytes and 64 handles.

Deliberately absent: a C server, an asynchronous client in C, a deadline on an asynchronous client call, a check of the access policy in generated code or at run time, a choice of version when a program runs (the version in the header is always 1), and a protocol name in a message.

## Failure modes

| Failure | Cause | Effect | Recovery |
|---|---|---|---|
| A received message is invalid | The peer sent bytes that fail a check above | `Error::Invalid` in Rust, and the channel and the handles of the message are closed. `MIKROS_MIDL_INVALID` in C, and the handles of the message are closed. | Make a new channel, as through `Directory.Connect`. |
| Unknown method | A request names an ordinal that the server does not declare | A flexible request is discarded or answered with `UNKNOWN_METHOD`, and the client gets `Error::UnknownMethod` in Rust and `MIKROS_MIDL_UNKNOWN_METHOD` in C. | Call another method, or do without the new one. |
| A value does not fit | A string or vector longer than its bound, or an unknown member of a flexible union, in a value to send | `Error::TooLong` or `Error::UnknownMember` in Rust, `MIKROS_MIDL_TOO_LONG` or `MIKROS_MIDL_UNKNOWN_MEMBER` in C. Nothing is sent, and the handles in the value are closed. | Send a value within bounds. |
| The peer closed | The other end of the channel is gone | `Error::Closed` | Close the end and make a new connection. |
| A system call failed | The kernel refused a write, read or call | Rust: `Error::Status(code)`, such as `SHOULD_WAIT` for a full queue or `TIMED_OUT` for a call, or `Error::Closed` for `PEER_CLOSED`, and no handle that the message carried stays with the caller. C: the kernel status, or `MIKROS_MIDL_CLOSED`. A call of a two-way method consumes its handles whatever the status, and the send of a one-way method closes them only after `INVALID_ARGS` and `ACCESS_DENIED`, so after any other status they stay in the caller's handle table. | As the [channel](../../kernel/channel/reference.md) page says for the call. |
| No memory for a call | Rust: `channel_call` can neither take a kept buffer nor allocate one for the reply. C: the arena has no room for the request or the reply | Rust: `Error::Status(-4)`, which is `NO_MEMORY`, and the handles of the request are closed. C: `MIKROS_MIDL_NO_ROOM`, and the handles are closed. | Free memory, or give the C call a larger arena. |
| A responder is dropped | A handler never replies | The client waits. The request stays counted, and the asynchronous server stops reading the channel when 64 are counted. | Reply to every two-way request, with an error if need be. |
| An asynchronous call is dropped | The task that called is canceled | The call is marked abandoned. Its reply is discarded when it arrives. | None is needed. |
| A reply has no call | An asynchronous client reads a message whose transaction ID is not outstanding, or one shorter than 4 bytes | The channel is closed. The call whose read found the message fails with `Error::Invalid`, and the other calls that wait, and every later call, with `Error::Closed`. | Make a new connection. |
| A definition does not compile | `midlc` rejects a `.midl` file | The build of `mikros-rt` stops with the error and its place. | Fix the definition. |
| A `.policy` entry is wrong or missing | A method has no entry, or an entry is malformed | `cargo xtask check` fails and names the file. | Add or fix the entry. |

## Performance

A call from a synchronous client is one `channel_call`, which writes the request, waits and returns the reply. A call from an asynchronous client is one `channel_write`, and reads of the channel until the reply is found. The Rust encoder builds a message in one growing buffer. The C encoder takes a block of 65536 bytes from the arena when it starts, and a C call takes `MIKROS_MIDL_CALL_ROOM` bytes of the arena besides what it decodes, so a C call returns `MIKROS_MIDL_NO_ROOM` when its arena is smaller than that. The decoder copies strings and vectors out of the message, byte vectors with one copy. The reply of a synchronous call is read into a kept buffer and copied out. Every message is at most 65536 bytes and 64 handles, and the kernel queue of a channel holds the limits listed in [Types](../../kernel/channel/reference.md#types).

## Security considerations

- The decoder trusts nothing in a message. It checks every length against the declared bound and against the message before it allocates, so a count in a message cannot make a receiver allocate more than the message holds. On the first violation the Rust runtime closes the channel and the handles of the message, and the C runtime closes the handles and leaves the channel to its caller.
- A received handle is checked against its declared object type and rights, and reduced to the declared rights. A handle without declared rights keeps the rights it was sent with. The kernel requires `TRANSFER` on every handle that a message carries, as the [channel](../../kernel/channel/index.md#messages-and-handles-in-transit) page says.
- The protocol of a `ClientEnd<P>` or `ServerEnd<P>` is checked by the Rust compiler only. A received endpoint is checked to be a `Channel` object and nothing more, and a channel carries no protocol name, so a peer can send the requests of another protocol. A request with an ordinal that this protocol declares, the flags of that method and a body that decodes is taken as the method of this protocol.
- A generated server does not know who calls. A service learns the identity of a caller from the `ClientIdentity` that the service manager passes with `Provider.Connect`. The `.policy` files do not restrict anyone, so a method declared `permission:` is as open as its server's own code makes it.

## Considerations

**Replies are read into kept buffers.** The comments of `mikros_rt::midl` say that asking the kernel for the size of a message first costs a system call more for each message, and that mapping and faulting in 64 KiB for each call costs more than the call. A call therefore reads into a buffer of the largest size, and copies the message out.

**A dropped responder stays counted.** The comment on `Outstanding` says that a request whose responder is dropped without a reply stays outstanding because its client still waits for it.
