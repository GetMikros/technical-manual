# Mikros technical manual

[Introduction](index.md)

## Boot

- [Boot](boot/index.md)
- [Boot manager](boot/manager/index.md)
  - [Reference](boot/manager/reference.md)
- [Bootloader](boot/loader/index.md)
  - [Reference](boot/loader/reference.md)
- [Boot handoff](boot/handoff/index.md)
  - [Reference](boot/handoff/reference.md)

## Kernel

- [Kernel start-up](kernel/startup/index.md)
  - [Reference](kernel/startup/reference.md)
- [Physical memory](kernel/physical/index.md)
  - [Reference](kernel/physical/reference.md)
- [Objects and handles](kernel/objects/index.md)
  - [Reference](kernel/objects/reference.md)
- [Processes and threads](kernel/processes/index.md)
  - [Reference](kernel/processes/reference.md)
  - [Scheduler](kernel/processes/scheduler.md)
  - [Signals and exceptions](kernel/processes/signals.md)
- [Address spaces](kernel/address-spaces/index.md)
  - [Reference](kernel/address-spaces/reference.md)
- [Memory objects](kernel/memory-objects/index.md)
  - [Reference](kernel/memory-objects/reference.md)
  - [Pager](kernel/memory-objects/pager.md)
- [Waiting](kernel/waiting/index.md)
  - [Reference](kernel/waiting/reference.md)
  - [Events, timers and timelines](kernel/waiting/timers.md)
  - [Streams](kernel/waiting/streams.md)
- [Devices](kernel/devices/index.md)
  - [Reference](kernel/devices/reference.md)
  - [IOMMUs and DMA isolation](kernel/devices/iommu.md)
- [Interrupts, time and processors](kernel/processors/index.md)
  - [Reference](kernel/processors/reference.md)
  - [Entering the kernel](kernel/processors/entry.md)
  - [Starting the processors](kernel/processors/smp.md)
  - [Time and the timer](kernel/processors/time.md)
  - [Locks and preemption](kernel/processors/locks.md)
- [Diagnostics](kernel/diagnostics/index.md)
  - [Reference](kernel/diagnostics/reference.md)
  - [Random numbers and firmware variables](kernel/diagnostics/services.md)
- [Syscall interface](kernel/syscalls/index.md)
  - [Reference](kernel/syscalls/reference.md)
- [Channel](kernel/channel/index.md)
  - [Reference](kernel/channel/reference.md)

## User space

- [User space](user/index.md)
- [Program start and the runtime](user/runtime/index.md)
  - [Reference](user/runtime/reference.md)
- [MIDL and the wire format](user/midl/index.md)
  - [Reference](user/midl/reference.md)
- [Manifests](user/manifests/index.md)
  - [Reference](user/manifests/reference.md)
- [Init](user/init/index.md)
  - [Reference](user/init/reference.md)
- [Process manager](user/processmgr/index.md)
  - [Reference](user/processmgr/reference.md)
  - [Launching and ending processes](user/processmgr/launcher.md)
  - [Namespaces of a process](user/processmgr/namespaces.md)
  - [Permissions in the process manager](user/processmgr/permissions.md)

---

[Roadmap](roadmap/index.md)
[Manuals](manuals.md)
