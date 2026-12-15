#![cfg_attr(target_arch = "wasm32", no_std)]

#[cfg(any(test, target_arch = "wasm32"))]
extern crate alloc;

#[cfg(target_arch = "wasm32")]
mod guest;
#[cfg(any(test, target_arch = "wasm32"))]
mod logic;

#[cfg(target_arch = "wasm32")]
#[global_allocator]
static ALLOCATOR: dlmalloc::GlobalDlmalloc = dlmalloc::GlobalDlmalloc;

// LLVM lowers byte comparisons to libc's memcmp/bcmp on wasm32-wasip2.
// Link the target's static library; the component imports are checked separately.
#[cfg(target_arch = "wasm32")]
#[link(name = "c", kind = "static", modifiers = "-bundle")]
extern "C" {}

// wit-bindgen delegates this core export to libstd on wasm32-wasip2. Supply
// it here to keep the guest no_std and use the same heap as Rust's bindings.
#[cfg(target_arch = "wasm32")]
#[no_mangle]
unsafe extern "C" fn cabi_realloc(
    ptr: *mut u8,
    old_size: usize,
    align: usize,
    new_size: usize,
) -> *mut u8 {
    use alloc::alloc::{alloc, dealloc, realloc, Layout};

    let layout = |size| Layout::from_size_align(size, align).unwrap();
    // SAFETY: canonical ABI passes either old_size == 0 or a live allocation
    // with exactly this pointer/layout, owned by the guest allocator.
    let out = unsafe {
        match (old_size, new_size) {
            (0, 0) => return align as *mut u8,
            (0, size) => alloc(layout(size)),
            (size, 0) => {
                dealloc(ptr, layout(size));
                return align as *mut u8;
            }
            (old, new) => {
                let _ = layout(new);
                realloc(ptr, layout(old), new)
            }
        }
    };
    if out.is_null() {
        core::arch::wasm32::unreachable();
    }
    out
}

#[cfg(target_arch = "wasm32")]
#[panic_handler]
fn panic(_: &core::panic::PanicInfo<'_>) -> ! {
    core::arch::wasm32::unreachable()
}
