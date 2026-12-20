---
title: C runtime and toolchain ports
description: The ports musl and llvm. The musl source with its 16 patches that adapt it to Mikros, how it is built with the Mikros layer, and LLVM's C++ runtimes and libLLVM with their three patches.
---

## Overview

Two ports make the C and C++ runtime. `musl` is the C library of Mikros user space: its source is built with 16 patches, and the Mikros layer (`mikros-libc`) is linked with it. `llvm` builds the C++ runtimes `libunwind`, `libc++abi` and `libc++`, and LLVM's libraries as `libLLVM.dlib`. This page describes what each patch changes and how each port is built and installed. The page depends on [the C library](../runtime/libc/index.md), whose layer the musl patches call, and on [the ports chapter](index.md) for what xtask does with any port.

## musl

### The pin and the build of musl

The port is musl 1.2.5, and the port directory has musl's `COPYRIGHT` file, which names musl's MIT license and the licenses of some parts. xtask builds it in `target/musl` with `configure --target=x86_64 --prefix=/ --includedir=/include --libdir=/lib --enable-shared`, compiled by clang with the sysroot's configuration and linked with the soname `libc.dlib`. It makes `libc.a`, `libc.so`, `crti.o` and `crtn.o`, and installs musl's headers into the sysroot.

The Mikros layer is built as a static and as a shared variant of the crate `mikros-libc`. The shared variant is linked into one object in which only the `mikros_` and `__mikros_` functions stay global, and goes into `libc.dlib`; the static variant is added to `libc.slib` as its archive, with all its symbols. The sysroot then has `libraries/libc.slib` (musl and the layer, linked into every static program), `libraries/libc.dlib` (musl, the layer and the ABI note, the shared C library), `libraries/ld-mikros.dlib` (a copy of `libc.dlib`, which is the dynamic linker), the start files `crt1.o`, `crti.o` and `crtn.o`, and the headers of the layer. The ABI note is assembled from the layer's `abi-note.S` and linked into `crti.o` and the shared library. The system image carries `ld-mikros.dlib` in every edition. xtask checks that a library links `libc.dlib` by its soname. The patch `0014` and xtask's soname have to agree, and nothing checks that.

### The musl patches

The patches are applied in the order of their numbers. Where a patch calls a function of the layer, the function is described with [the C library](../runtime/libc/index.md).

**0001, the system call layer.** Every system call of musl goes to one function, `__mikros_syscall`, with the Linux number and up to six arguments, and the result is a value or a negated error number. The inline `syscall` instruction of `arch/x86_64/syscall_arch.h` is gone; the cancellable variant (`syscall_cp.s`) shifts its arguments and jumps to the same function. The patch also removes the vDSO symbols, so that `clock_gettime` and `getcpu` use no vDSO, and deletes the assembly files for `vfork`, the signal return, `clone`, `__set_thread_area` and `__unmapself`; musl's generic C versions of `vfork`, `__restore_rt` and `__set_thread_area` take their place, and patch 0004 adds jumps for `clone` and `__unmapself`.

**0002, the dynamic linker's entry.** The entry `_dlstart` of `ldso/dlstart.c` is written by hand. It saves the bootstrap channel, which arrives in `RDI`, in `__mikros_bootstrap`, aligns the stack and builds an empty vector: no arguments, no environment, and the auxiliary entries `AT_BASE` (the address of `__ehdr_start`) and `AT_PAGESZ` (4096). `__dls3` then calls `__mikros_dynamic_start` with the bootstrap channel, which receives the startup transfer and returns the real vector of arguments, environment and auxiliary entries, and walks that vector. `LD_LIBRARY_PATH` is ignored when `__mikros_system_process` says that the process is a system process, besides the case that musl already ignores. The jump to the program's entry is inline assembly that aligns the stack and clears `RDI`.

**0003, the library search.** The linker takes its search from the layer. `DT_RPATH` is ignored, and `DT_RUNPATH` entries are expanded by `__mikros_runpath`, which keeps only the `$ORIGIN` entries that stay within the program's package. A bare name is searched in `LD_LIBRARY_PATH` (when allowed), in the run paths of the objects that need it, in the `libraries` folder of the program's package and in `/system/libraries`; the folders come from `__mikros_library_path`. A name of the form `ID:PATH` is the file `ID/PATH.dlib`; it is searched in `LD_LIBRARY_PATH` (when allowed), in the run paths, in the package's `libraries` folder and in `/libraries`; `__mikros_library_file` makes the file name. A name that does not parse is `ENOENT`. musl's own `/etc/ld-musl-x86_64.path` and its default path are no longer read.

**0004, threads.** The guard page of a thread's stack is unmapped by `pthread_create`, and the thread's map base and size start after it. `__clone` is a jump to `__mikros_clone`, and `__unmapself` a jump to `__mikros_unmapself`. The layer's clone creates a thread and answers `-ENOSYS` unless the flags include `CLONE_VM`, `CLONE_THREAD` and `CLONE_SETTLS`.

**0005, the first thread's identity.** After the dynamic linker has the vector, it sets the main thread's `tid` with the system call `set_tid_address`. The layer gives it the number that it stored at the start, which is the kernel object ID of the first thread, so the main thread's `tid` is that ID and not a Linux process number.

**0006, starting processes.** `posix_spawn` is a call of `__mikros_spawn` with the path, the file actions, the attributes, the arguments and the environment; the clone, the child and the exec code of musl are deleted. The layer asks the process manager's launcher to start the child with a copy of the descriptor table on which the file actions were applied, the caller's working folder and the caller's user. `posix_spawnp` is rewritten: a name with a `/` goes to `posix_spawn`; otherwise each folder of `PATH` (`/system/bin` when `PATH` is unset) is tried, a name that is longer than `NAME_MAX` is `ENAMETOOLONG`, an empty name `ENOENT`, `ENOENT` and `ENOTDIR` go to the next folder, a folder of `PATH_MAX` bytes or more is skipped, and when no folder succeeds the result is `EACCES` if one gave it, and `ENOENT` otherwise. The layer refuses every attribute flag other than `POSIX_SPAWN_RESETIDS`, `POSIX_SPAWN_SETSIGDEF`, `POSIX_SPAWN_USEVFORK` and `POSIX_SPAWN_SETSIGMASK` (so `POSIX_SPAWN_SETSID` and `POSIX_SPAWN_SETPGROUP` among them), and a `POSIX_SPAWN_SETSIGMASK` with a mask that is not empty, with `ENOSYS`.

**0007, the ABI check.** The dynamic linker, when it maps an image, looks in each `PT_NOTE` segment, until one holds the note of owner `Mikros`, and type 1 whose descriptor has two words; the first is the lowest ABI level that the image needs. It refuses the image (`ENOEXEC`) when the note is missing, or when the level is higher than `mikros_abi_level` says. The layer's level is 0, and the note that the toolchain links has 0, so every image that is built here is accepted. The linker reads at most 256 bytes of notes.

**0008, `nice`.** `nice(0)` returns the result of `getpriority`, which is 0 because the layer answers the system call with 20, as Linux's does for priority 0; other increments go through musl's own code to `setpriority`. The layer answers `setpriority` with `EPERM`, so every other increment fails.

**0009, `ttyname_r`.** The search of `/proc/self/fd` and the comparison of the device and the inode are replaced by: when the descriptor is not a terminal the function returns `errno`, and otherwise it returns what `__ptsname_r` gives. `__ptsname_r` is musl's own function: it asks the descriptor for its terminal number with the request `TIOCGPTN`, which the layer serves, and writes the name `/dev/pts/N`.

**0010, users and groups.** `getpwnam`, `getpwuid`, `getgrnam` and `getgrgid` no longer read `/etc/passwd`, `/etc/group` or ask `nscd`; they call `__mikros_user` and `__mikros_group`. The layer takes the users from the account service. The record of a user has the name, the ID as `uid` and `gid`, the password `x`, the full name as `gecos`, the shell `/system/bin/msh`, and the home `/users/NAME` (`/` for user 0, who is named `system`). There is one group for each user, with the user's ID, and the group `admin` (ID 1) with the administrators as members. An unknown name or ID gives a null result and a return of 0; the group lookup retries with a buffer that doubles when the members do not fit.

**0011, `realpath` and volumes.** Before it returns, `realpath` passes its result through `__mikros_volume_path`, which rewrites a path under `/volumes/NAME` to `/volumes/ID`, the file system's ID that the volume's server gives. Other paths are unchanged, and so is a volume path whose volume gives no ID or the same name as its ID. When the result does not fit, the call fails as for a path that is too long.

**0012, the birth time.** In `struct stat` of x86-64 the three spare words become a `struct timespec` called `st_birthtim` and one spare word, so the size of the structure is the same. The layer fills it with the time that the node was created. The Rust standard library port reads the same two words as `st_birthtime` and `st_birthtime_nsec`.

**0013, the time zone.** When `TZ` is not set, musl reads the file `/system/share/zoneinfo/NAME`, where the name comes from the time service through `__mikros_timezone`, instead of `/etc/localtime`. The name is asked again at every `tzset`. A name that the layer refuses (empty, absolute, with a `.` or `..` part, or too long for the buffer) or a file that cannot be read gives UTC.

**0014, the soname.** The dynamic linker treats the name `libc.dlib` as itself, so that it is never loaded twice, and the pattern `libc.*` is no longer among the reserved names, so other names that begin with `libc.` are searched like any library. The soname itself is given by xtask.

**0015, the thread stack size.** The default stack size of a thread is 8 MiB, up from 128 KiB. `pthread_attr_setstacksize` rounds the size up to whole pages and gives `EINVAL` when the rounding overflows.

**0016, processors and affinity.** `sysconf` answers `_SC_NPROCESSORS_CONF` and `_SC_NPROCESSORS_ONLN` with the system's number of processors, from `__mikros_cpu_count`. `sched_getaffinity`, `sched_setaffinity` and the `pthread_` forms call `__mikros_sched_affinity` and `__mikros_thread_affinity`; a process ID of 0 is the calling thread, the process's own ID is its first thread, and another ID is `ESRCH`. `pthread_join` calls `__mikros_thread_joined`, which closes the handle of the ended thread.

## llvm

### The pin and the build of LLVM

The port is LLVM 23.1.4, the release that the toolchain of xtask pins; xtask refuses to build the port when the two pins differ. Both are made from the same archive, which the toolchain fetches. The toolchain (clang, lld and the tools) is built by xtask with patches of its own and is not part of the port. The port unpacks only the parts of the source that it builds, without their tests, in `target/sources/llvm`, and builds for the x86 target only.

The port makes two things. The C++ runtimes `libunwind`, `libc++abi` and `libc++` are built as shared and static libraries, with the headers, and installed in the sysroot, from where programs link them; the shared runtimes link `libunwind.dlib` and do not contain it, so that the programs share one unwinder. LLVM's libraries are built as one shared library, `libLLVM.dlib`, with its headers and CMake package, which Mesa's lavapipe uses. In the system image the desktop edition alone installs `libLLVM.dlib`; the three runtimes are in every edition.

### The LLVM patches

**0001, `libc++` locale.** On Mikros, `libc++` takes the locale functions from the Linux support header, because the C library has them.

**0002, LLVM on Mikros.** LLVM links no `libm` on Mikros, since the C library has the functions; it takes the byte order from `<endian.h>`; and it counts every file system as remote, since `statvfs` does not tell them apart.

**0003, thread-local destructors.** `libc++abi` defines `__cxa_thread_atexit` on Mikros as it does on Linux, so that thread-local objects with destructors link. The C library has no `__cxa_thread_atexit_impl`, and xtask tells the build so; the function uses its own list of destructors, which a thread-specific key runs.

## Invariants

- The C library is musl at the pinned version with the 16 patches, with the layer linked in; no musl file is changed any other way.
- The shared C library's soname is `libc.dlib`, and a library that xtask checks names it.
- The `llvm` port and the toolchain are one release.

## Failure modes

| Failure | Cause | Effect | Recovery |
|---|---|---|---|
| A patch does not apply | A musl or LLVM file differs from the patch | The build stops at that patch | Update the patch |
| An image is refused by the linker | Its ABI note is missing, or its lowest level is above the C library's | `ENOEXEC` at the load | Build the image with the toolchain |
| `nice` fails | An increment other than 0 | `EPERM` | None; there is no priority to change |
| The zone is wrong | The zone name is refused or its file is missing | The process uses UTC | Install the zone files |

## Security considerations

The patches change what the C library trusts. A user and a group come only from the account service and not from files, the library search takes the run paths of an object only when they stay within its package, and the linker ignores the environment's library path in a system process. The ABI note is a version check, not a signature: any image that carries a note with a low enough level loads.
