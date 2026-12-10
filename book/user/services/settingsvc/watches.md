---
title: Settings service watches
description: How the settings service tracks watches and tells watchers of changes with OnChanged events, the origins and order of events, the first events of a watch, lost events and their resending.
---

## Overview

A connection on `Preferences` or `Admin` opens watches on key prefixes. The service sends each watcher an `OnChanged` event when the value of a key under its prefix changes, when a transient value ends, when a default changes, and when a schema is registered or removed. The state is the `State` of the `service` module of the `settingsvc` package, which keeps the connections, the lost events and the catalog announcements, and the `Watches` of the `watch` module of `mikros-prefs`, which keeps who watches what. [Settings service values](values.md) describes how a change is made, [Settings service schemas](schemas.md) how a schema changes, and [Settings service catalog](catalog.md) the other event, `OnCatalogChanged`. The reference has the cards of [`Preferences.Watch`](reference.md#preferenceswatch) and of `OnChanged`.

## Model

### Connections and watches

| Item | Holds |
|---|---|
| Connection | A number, counted from 1 over the connections of `Preferences` and `Admin`, the weak reference to its server, the identity (user and app ID) and, for transient calls, its rate. Only `Preferences` and `Admin` connections are kept. |
| Watch | A number, counted from 1 over the whole service, the connection, the user of the connection, the full prefix, and what is cut off the front of the keys it reports. |
| Event | A watch, at most 32 entries and an origin. |
| Notice | What the engine says changed: a user or none, a full key, the new value and its source. |

A `Preferences` watch has the prefix `APP/` and the prefix that the client gave, and cuts `APP/` off the keys it reports, so the client sees the keys it names. An `Admin` watch has the prefix as given and reports full keys. The full prefix is at most 256 bytes: `INVALID_VALUE` beyond it. A connection has at most 64 watches: `NO_RESOURCES` beyond it. A watch number is global, and `Unwatch` closes a watch only on the connection that opened it. When a connection ends, its watches go, with its transient values and its lost events.

### Origins

| Origin | Meaning |
|---|---|
| `INITIAL` | Entries that the service sends because a watch was opened or its events were lost. |
| `SELF` | The change was made by a call on the same connection as the watch. |
| `OTHER` | Any other change: another connection, a hold that ran out, a connection that closed with transient values, a registration or a removal of a schema. |

## Behavior

### Opening a watch

`Watch` replies with the number first, and then sends the entries that exist under the prefix, in the order of the keys, in events of at most 32 with the origin `INITIAL`. No event is sent when there is none, and none when the reply could not be sent. For a `Preferences` watch they are the entries that `GetAll` gives for the prefix. For an `Admin` watch they are every key that the schema applying to the administrator's user declares under the prefix, from every owner, sorted by key, with no value for a key that its owner keeps or whose reading a permission protects.

### A change

```mermaid
flowchart TD
    A["A change succeeded: notices"] --> B["For each watch in the order of its number: the notices whose user is none or the watch's user, and whose key starts with its prefix"]
    B --> C{"Any?"}
    C -- "no" --> Z["No event"]
    C -- "yes" --> D["Events of at most 32 entries, origin SELF when the call came on the watch's connection, else OTHER"]
    D --> E{"Watch already lost?"}
    E -- "yes" --> Z2["Dropped"]
    E -- "no" --> F["Queue it on the connection"]
    F -- "queued, or the channel is closed" --> G["Done"]
    F -- "refused for another reason" --> H["The watch is lost"]
```

The notices of a call are made by comparing, for each key that was named, its value and source before and after. A key whose value and source are the same afterwards has no notice. The events are queued before the reply of the call that made them. The calls of one connection are served in order, so a watcher sees the events of its own calls before their replies. A notice with no user is a change of a value that every user sees, which only an administrator's `Set` or `Reset` of a key of scope system makes.

The entries of an `Admin` event carry no value for a key whose reading a permission protects. In the first events of a watch an entry also has no value for a key that its owner keeps, and the source of an entry without a value is `DEFAULT`.

### Changes of defaults

`SetDefault` and `ResetDefault` make no notices. The service takes each key they changed, finds each watch that covers it, and sends that watch the entry of the key for the watch's own user, with its value and source as they are then. A watcher is told of each key even when its value is the same as before, for example because the user has a value of its own. The origin is `SELF` for the watch of the connection that made the call, else `OTHER`. A key that no schema declares for a watcher's user is skipped.

### Changes of schemas

After a `RegisterSchema` or `UnregisterSchema` that succeeded, the service finds the connections whose user the change reaches: for a call about one user, that user, and for a call about every user, each user that has no schema of its own for the owner. For each watch of those connections it sends the entries of the keys of that owner under the watch's prefix, as for a new watch, with the origin `OTHER`. A `Preferences` connection gets them only when its app is the owner, and an `Admin` connection for any owner. A watch that is lost is left to its resend. The keys that a removal made disappear are not reported: the entries are those that the owner has after the change.

### Lost events

A send that fails for a reason other than a closed channel marks the watch as lost: its later events are dropped, until the maintenance task, which runs at least once a second, sends the watch every entry under its prefix again, with the origin `INITIAL`, as a new watch gets them. A send of that kind that fails again marks the watch lost again. A closed channel is not a loss, since its connection ends. Only a close of the connection removes a lost mark: after `Unwatch` the mark stays and is tried each tick without effect.

```mermaid
flowchart TD
    A["Tick"] --> B["For each lost watch"]
    B --> C{"Does the watch still exist?"}
    C -- "no" --> D["Nothing; the mark stays until its connection closes"]
    C -- "yes" --> E["Clear the mark, send the whole prefix, origin INITIAL"]
    E -- "refused again" --> F["Mark it lost again"]
    E -- "sent" --> G["Done"]
```

## Invariants

- A watcher sees the events of one watch in the order in which the changes were made, except for the entries that a resend repeats.
- An `Admin` watcher never receives the value of a key whose reading is protected.
- The origin `SELF` is only given to a watch whose connection made the call.
- No event has more than 32 entries.

Deliberately absent: an acknowledgement of an event, a queue of events beyond the channel, and an event for a key that disappeared when its schema was removed.

## Failure modes

| Failure | Cause | Effect | Recovery |
|---|---|---|---|
| An event is lost | The channel refuses it, or an entry does not fit its type | The watch is marked lost and gets nothing until the next tick, which then sends the whole prefix. | Automatic. |
| Too many watches | 64 on a connection | `Watch` returns `NO_RESOURCES`. | `Unwatch`. |
| A prefix is too long | The full prefix is over 256 bytes | `Watch` returns `INVALID_VALUE`. | A shorter prefix. |
| A shared app ID watches | `system.cli`, or no app ID | `Watch` returns `NOT_ALLOWED`. | None. |
| A connection ends | The client closed it or ended | Its watches, its lost marks and its transient values go, and the others are told of the values that went back. | None. |

## Security considerations

- A `Preferences` watch reports only the keys of the app ID of its connection, with that app's prefix in front: a client cannot name another owner.
- An `Admin` watch reports the keys of any owner but never the value of a key that an owner keeps or that a permission protects. Whether it is allowed to connect is decided when the connection is made.
- Events of one user's changes go to the watches of that user only. A change of a system value goes to the watches of every user.
