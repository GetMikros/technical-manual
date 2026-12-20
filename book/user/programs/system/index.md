---
title: Tools that administer the system
description: The programs accounts, permissions, sudo, pkg, power, services, volumes and devices. This page gives their options, the services they call, their output, messages and exit status.
---

## Overview

These programs show and change the state that the services of the system keep: the users, the permission decisions, the packages, the services, the volumes and the devices, and they raise the authority of a command or power the machine off. Each connects to a service by the name of its protocol through the directory of its process, with the [command library](../../lib/commands/index.md#reaching-services-command), and calls its methods. They do not decide who may do what: the service answers `AccessDenied`, which `accounts`, `permissions`, `sudo`, `services`, `power` and `volumes` write as `not authorized` (`pkg` and `devices` write the status or the error as it is), and some services ask the user for the authorization themselves. Their options come from the [argument library](../../lib/commands/cli/index.md), and what all programs share is on the [programs page](../index.md).

## Model

### Lowercase status names

A refusal that the program does not know a word for is written as the name of the service's status in lowercase with underscores (`access_denied`, `bad_state`), which `accounts`, `permissions`, `services` and `volumes` do; `sudo`, `pkg` and `power` write the status as the name that the language gives it (`AccessDenied`, `BadState`), and `devices` writes the error as it is. A failure of the call itself is `NAME failed: ERROR` or the name of the thing and the error.

### Listing

The listing tools write a table, with a header and columns aligned, or with `--json` one line with an array of objects. The pages of the services that they call describe what the states mean.

## The tools

### accounts

`accounts` lists the users, or adds, deletes or changes one, through `mikros.session.Accounts`. Changing another user needs an administrator's authorization, which the service asks for.

| Option | Value | Meaning |
|---|---|---|
| `--json` |  | write the users as a JSON array of objects |

**Subcommands.** Each makes one call after the connection, the program stopping at the first error; a subcommand that names a user (and `password` and `login` without a name, which use the caller's user ID as the name if the caller is not in the list) first lists all the users, with `GetLoginMode` for each, to find its ID.

| Subcommand | Behavior |
|---|---|
| none | `ListUsers` page by page until an empty page, `GetLoginMode` for each user, and the table `ID  NAME  KIND  LOGIN  FULL NAME` (the ID right-aligned) or with `--json` `[{"id":N,"name":S,"full_name":S,"kind":S,"login":S}]`, `kind` being `admin` or `standard` and `login` `console`, `desktop` or `-` when it could not be read |
| `add` | Reads the password twice from the terminal and then calls `CreateUser` with the name, the full name (the name when none is given), the kind and the password; the name has to start with a letter `a` to `z` and have at most 31 more of `a` to `z`, `0` to `9` and `-` (`invalid user name NAME`); nothing is checked locally for a name in use |
| `delete` | Finds the user in the list (`NAME: no such user`) and calls `DeleteUser` with `--delete-home` or not; there is no confirmation and no check against deleting oneself |
| `password` | Needs a terminal. Without a name it is the caller's own, found by the user ID; for one's own password it asks `current password: ` and for another user's sends an empty current password; then `new password: ` and `new password again: `; `SetPassword` |
| `kind` | `SetKind` to `standard` or `admin` |
| `full-name` | `SetFullName`; an empty text is `the full name is empty` |
| `login` | `SetLoginMode` to `console` or `desktop`; with no name the caller's user ID is used as the name |

The operands and options of `add` and `delete`:

| Operand | Kind | Form | Meaning |
|---|---|---|---|
| `name` | `string` | required | the new user's name |

| Option | Value | Meaning |
|---|---|---|
| `--admin` |  | make an administrator |
| `--full-name` | `string` | the full name, the name when none is given |

| Operand | Kind | Form | Meaning |
|---|---|---|---|
| `name` | `user` | required | the user's name |

| Option | Value | Meaning |
|---|---|---|
| `--delete-home` |  | delete the home folder too |

The passwords are read from the terminal with echo off and a `*` for each character; Backspace erases one and Enter ends. A password has to be equal both times (`the passwords differ`) and not empty (`the password is empty`); end of input gives `no password was given`, and a standard input that is not a terminal `standard input is not a terminal`. The prompts come before the call, so that a user who may not change the password is told so only after typing it. `--json` goes with the list only (`--json cannot go with SUBCOMMAND`).

**Messages.** The service's statuses are `NAME: no such user` (not found), `NAME: already exists`, `NAME: the last administrator` (bad state), `not authorized`, which for the caller's own password is `wrong password`, and otherwise the status in lowercase. A failure of the call itself is `the accounts service failed: ERROR`, `ListUsers failed: ERROR` or `GetLoginMode failed: ERROR`; a refused connection is `cannot connect to mikros.session.Accounts: AccessDenied`. **Exit status.** 0; 1 for any failure; 2 for invalid arguments (an unknown kind or login mode is `unknown kind X` or `unknown login mode X`).

### permissions

`permissions` lists the permission decisions of a user, or allows or denies a permission to an app, through `mikros.permissions.Broker`. Listing or denying for another user, and allowing, need an administrator's authorization, which the broker decides.

| Operand | Kind | Form | Meaning |
|---|---|---|---|
| `user` | `user` | optional | the user whose decisions to list, yours when none is named |

| Option | Value | Meaning |
|---|---|---|
| `--json` |  | write the grants as a JSON array of objects |

| Operand | Kind | Form | Meaning |
|---|---|---|---|
| `app-id` | `app` | required | the app |
| `permission` | `permission` | required | the permission |
| `user` | `user` | optional | the user, yours when none is named |

**Behavior.** The user is the caller, or the one named, whose ID is found by paging `ListUsers` of `mikros.session.Accounts` (`NAME: no such user`); then the broker is connected. A list is `ListGrants(user)`; decisions other than allowed and denied are left out. It is written as a table `APP ID  PERMISSION  DECISION`, sorted by app ID and permission, the decision in green or red, or with `--json` `[{"user":N,"app_id":S,"permission":S,"decision":"allowed"|"denied"}]`. `allow` and `deny` call `SetGrant` with the user, the app ID, the permission and the decision, with no local check and no output.

**Messages.** `PERMISSION: no such permission` (not found), `PERMISSION: a system or admin permission` (invalid arguments), `not authorized`, otherwise the status in lowercase; `ListGrants failed: ERROR`, `SetGrant failed: ERROR`, `ListUsers failed: ERROR` and, for a named user, `cannot connect to mikros.session.Accounts: ERROR`; `cannot connect to mikros.permissions.Broker: AccessDenied`. **Exit status.** 0; 1 for any failure, at the first; 2 for invalid arguments.

### sudo

`sudo` runs a command as an authorized administrator: the session manager asks for the administrator's password, and the command and every process it starts may then perform administrative actions.

| Operand | Kind | Form | Meaning |
|---|---|---|---|
| `command` | `command` | required | the command to run as an authorized administrator |
| `arguments` | `string` | all the rest | the command's arguments |

**Behavior.** The options end at the first operand, which with the rest is the command. The reason that is given to the session manager is the command line, its words joined by single spaces, cut at 256 bytes on a character boundary. `sudo` connects to `mikros.session.Elevation` and calls `Elevate(reason)`, which does the asking, and then replaces itself with the command, looking a name with no slash up on the path as the standard library does, and with no check that the command exists before the elevation. Nothing is written on success.

**Messages** (begin `sudo: `): `cannot reach the service directory`, `cannot reach the session manager` (for any failure to connect, a refusal included), `not authorized`, `Elevate failed: STATUS`, `Elevate failed: ERROR`, `cannot run COMMAND: ERROR`. **Exit status.** 1 for any failure; 2 for invalid arguments (`missing operand <command>`); on success the status is the command's.

### pkg

`pkg` installs, removes, lists and shows `.mika` packages through `mikros.packages.Installer`, and makes packages from folders.



The [package format](../../lib/packages/mika/index.md) and the [install service](../../services/pkgsvc/index.md) describe what a package is and what an install does. On the build machine only `pack` runs, and it needs `--sysroot` (`pack needs --sysroot on the build machine`; any other subcommand is `only pack runs on the build machine`; both status 2); on Mikros `pack` also runs before any connection.

**install.**

| Operand | Kind | Form | Meaning |
|---|---|---|---|
| `file` | `file` | all the rest | the package files |

| Option | Value | Meaning |
|---|---|---|
| `--dependency` |  | mark the packages as installed only for others |
| `--dev` |  | keep the headers of libraries, for building against them |

For each file `pkg` calls `Inspect` on a connection to the file and parses its manifest (`FILE: KEY WHY` for a manifest that does not read). The packages are put in order, those that another needs first (`ID needs itself through other packages` for a cycle, found among the files given only, naming the first package that could not be placed, before any prompt, status 1). Then for each package in that order: the list of installed packages is read again; when the same ID is installed the warnings are written (`warning: ID INSTALLED is installed; this file cannot be checked to come from the same developer`, and `warning: VERSION is older than the installed INSTALLED`); the package is described (below); and the question `install? [y/N] ` is asked on standard input, and any answer other than `y` is no (`ID is not installed`, and the next package). For each component of the package the program writes `component PATH of ID` and its description, and a component that is not optional is `installed with it` while an optional one is asked as `install PATH? [y/N] `. For each command of the package whose name `/system/commands/NAME` is already there and does not belong to it, the program writes `another installed package has the command NAME` and asks `give NAME to ID? [y/N] `. Then `Install` is called once for the package, with its file, the components chosen, the flags `--dependency` and `--dev`, and the commands; `installed ID` follows on success. The answer is trimmed; the prompts and the other output go to standard output, and standard input is read with no check that it is a terminal. A failed install ends the run with `ID: STATUS`: the packages installed before stay.

The description of a package is `NAME (ID) VERSION`, the description indented, `  kind: app|library|driver|package`, `  installed: globally, for every user` or `locally, for this user`, `  program:`, `  command: NAME (PATH)`, `  service: ID.NAME, which runs when installed for every user` (written for every service, local packages too), `  component: PATH (optional)`, `  driver:` with its `  matches:` and `  needs: DMA, I/O ports, the bus` or `nothing beyond its devices`, and `  needs: ID`. The driver lines are written by `install` only, as `  matches: no device` when no device matches; `info FILE` leaves them out.

**The other subcommands.**

| Operand | Kind | Form | Meaning |
|---|---|---|---|
| `id` | `app` | required | the ID of the installed package |

| Option | Value | Meaning |
|---|---|---|
| `--keep-data` |  | keep the users' data of a removed app |

| Option | Value | Meaning |
|---|---|---|
| `--json` |  | write the list as a JSON array of objects |

| Operand | Kind | Form | Meaning |
|---|---|---|---|
| `folder` | `folder` | required | the folder to pack |

| Option | Value | Meaning |
|---|---|---|
| `-o` | `file` | write the package to this file |
| `--sysroot` | `folder` | find needed libraries in this sysroot, on the build machine |

| Subcommand | Behavior |
|---|---|
| `add ID COMPONENT` | `AddComponent`; writes `installed COMPONENT` |
| `remove ID` | Reads the list; `ID is not installed`; `Remove` with the place of the package and `--keep-data`; no prompt and no output |
| `list` | Pages `List` by ID, and writes the table `ID  VERSION  KIND  WHERE` (`global` or `local`), or with `--json` `[{"id":S,"version":S,"kind":S,"where":S}]` |
| `info TARGET` | An existing file is inspected and described; otherwise the installed package of that ID is written as `NAME (ID) VERSION`, `  kind: K`, `  where: global\|local` and `  component of: OWNER` when it has one; `TARGET is neither a package file nor installed` |
| `pack FOLDER` | Makes `ID-VERSION.mika` in the current folder, or the file of `-o`, from the folder, which has a `manifest.yaml` with a kind and a version; the checksum is filled in; a pkg-config file `pkgconfig/ID.pc` is made for each library package that an ELF library name `ID:PATH` in the folder names, and each such package found is added to the manifest's `needs` as `>=VERSION`; the manifest must have a kind and a version (`manifest.yaml: kind is missing`, `version is missing`); it writes the file's name on standard output, and a warning `pkg: warning: the library package ID is needed but cannot be found` when a library package is not in the one folder that is looked in, the libraries of the sysroot with `--sysroot` and `/libraries` otherwise |

**Exit status.** 0 when the run ends normally, also when every package was declined; 1 for any failure; 2 for invalid arguments, including a missing subcommand. **Messages** also include `FILE: cannot be opened again`, `listing the packages: STATUS`, and `cannot connect to mikros.packages.Installer: AccessDenied`.

### power

`power` powers the machine off or restarts it, once an administrator has allowed it.

**Behavior.** The subcommand is `off` or `restart` (`off or restart is missing`). `power` connects to `mikros.service.Control` with a connection that does not fail for a refusal, and calls `Shutdown` with the kind. It asks nothing itself: the authorization is asked by the service manager. Nothing is written on success. **Messages** (begin `power: `): `cannot reach the service directory`, `cannot connect to mikros.service.Control: ERROR` (for a failure to connect other than a refusal), `not authorized` (for a refusal at the connection or at the call), `Shutdown failed: STATUS`, `Shutdown failed: ERROR`. **Exit status.** 0 when the call returns; 1 for any failure; 2 for invalid arguments.

### services

`services` lists the services with their state, process ID, restarts and whether they are enabled, or, once an administrator has allowed it, starts, stops, restarts, enables or disables one.

| Option | Value | Meaning |
|---|---|---|
| `--json` |  | write the services as a JSON array of objects |

**Behavior.** The list, with `ENABLED` written as `yes` or `no`, is `Services.List` of `mikros.service.Services`, paged by the last name until the page says there is no more, and written as the table `NAME  STATE  PID  RESTARTS  ENABLED` (`-` for a process ID of 0; the state in green for running, yellow for restarting and red for failed), or with `--json` `[{"name":S,"state":S,"on_demand":B,"pid":N,"restarts":N,"exit_status":N,"enabled":B}]` with the state in lowercase with underscores. A change connects to `mikros.service.ServiceControl` with a connection that does not fail for a refusal and calls one method with the name: `start`, `stop`, `restart`, `enable` or `disable`. The subcommands `enable` and `disable` take:

| Operand | Kind | Form | Meaning |
|---|---|---|---|
| `name` | `service` | required | the service |

| Option | Value | Meaning |
|---|---|---|
| `--now` |  | also start the service |

| Operand | Kind | Form | Meaning |
|---|---|---|---|
| `name` | `service` | required | the service |

| Option | Value | Meaning |
|---|---|---|
| `--now` |  | also stop the service |

`enable --now` calls `start` after `enable`, and `disable --now` calls `stop` after `disable`; a `bad_state` of that second call is ignored, any other failure of it is reported while the enable or disable stays, and a failure of the transport on it is written as `peer_closed`. When a call fails, the services are listed again to give the state that goes in the message.

**Messages** (begin `services: `): `NAME: no such service`, `NAME: in the boot image` (not supported), `NAME: STATE` for a call that the state does not allow (such as `termsvc: running`), `NAME: bad_state` when the state is not known, `NAME: STATUS` in lowercase, `NAME: ERROR`, `not authorized`, `List failed: ERROR`. **Exit status.** 0; 1 for any failure, at the first; 2 for invalid arguments.

### volumes

`volumes` lists the volumes with their names, IDs, file systems and states, or ejects one by its name or ID, or mounts one by its ID, through `device.volumes`.

| Option | Value | Meaning |
|---|---|---|
| `--json` |  | write the volumes as a JSON array of objects |

**Behavior.** The list reads each entry of `/volumes`, asks its file system for its identifier, then pages `Volumes.List`; a volume has a name and a type only when it is mounted. The table is `NAME  ID  TYPE  STATE  REMOVABLE`, with `-` for what is missing and the states `mounted`, `hidden` and `ejected`; with `--json` `[{"name":S|null,"id":S,"type":S|null,"state":S,"removable":B}]`. `eject VOLUME` takes a name that is an entry of `/volumes` and finds its identifier (`VOLUME: no such volume` when the entry cannot be asked), and otherwise sends the text as the ID, calling `Eject`; `mount ID` calls `Mount` with the ID as given. **Messages** (begin `volumes: `): `NAME: no such volume`, `NAME: already ejected`, `NAME: already mounted`, `not authorized`, the status in lowercase, `NAME: ERROR`, `List failed: ERROR`, `--json does not go with SUBCOMMAND`. **Exit status.** 0; 1 for any failure; 2 for invalid arguments.

### devices

`devices` lists the devices of the device manager, of every class or of one, each as `CLASS/NAME` and its description.

| Operand | Kind | Form | Meaning |
|---|---|---|---|
| `class` | `[acpi filesystem gpu hid input rtc storage subvolumes]` | optional | the class of the devices to list |

| Option | Value | Meaning |
|---|---|---|
| `--json` |  | write the devices as a JSON array of objects |

**Behavior.** The class is at most 32 bytes (`a class has at most 32 bytes`, status 2); the classes that completion offers are `acpi`, `filesystem`, `gpu`, `hid`, `input`, `rtc`, `storage` and `subvolumes`, but an operand is not checked against them, and an unknown class lists nothing. `Devices.List(class, after)` of `mikros.driver.Devices` is called page by page, `after` being the last `class/name`, until the page says there is no more or is empty. The text is one line for each device, with no header, and nothing when there is none; with `--json` `[{"class":S,"name":S,"description":S}]` on one line. **Messages** (begin `devices: `): `cannot list the devices: ERROR`, `cannot connect to mikros.driver.Devices: ERROR` (`no service directory` when the directory cannot be reached), `cannot write the list: ERROR`. **Exit status.** 0; 1 for any failure; 2 for invalid arguments.
